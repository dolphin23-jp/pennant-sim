import assert from 'node:assert/strict';
import test from 'node:test';

import {
  advanceLineupPlan,
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  generateSchedule,
  initTeams,
  lineupFromPlan,
  planForSavedLineup,
  recommendedLineup,
  resetRandom,
  resolveLineupPlan,
  type Player,
  type Teams,
} from '../src/engine';
import { applySkip, initialState, type RuntimeState } from '../src/state/runtime';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const withFielder = (teams: Teams, id: string, change: Partial<Player>): Teams => ({
  ...teams,
  giants: {
    ...teams.giants,
    fielders: teams.giants.fielders.map((candidate) =>
      candidate.id === id ? { ...candidate, ...change } : candidate,
    ),
  },
});

const slotOf = (player: Player) => (player._isDH ? 'DH' : (player._assignedPos ?? player.pos));

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

test('a hurt starter stays in the plan while a stand-in plays, and takes the slot back when fit', () =>
  withSeed(11, () => {
    let teams = assignAllActiveRosters(initTeams());
    const plan = recommendedLineup(teams.giants);
    const starter = plan[2]!;
    teams = withFielder(teams, starter.id, { injuryDays: 6 });

    const hurt = advanceLineupPlan(teams.giants, plan, []);
    assert.notEqual(hurt.lineup[2]!.id, starter.id, 'a stand-in plays');
    assert.equal(slotOf(hurt.lineup[2]!), slotOf(starter), 'at the same position');
    assert.equal(hurt.plan[2]!.id, starter.id, 'the plan keeps the starter');
    assert.deepEqual(
      hurt.holds.map((hold) => [hold.playerId, hold.order, hold.standInId]),
      [[starter.id, 3, hurt.lineup[2]!.id]],
    );
    assert.deepEqual(
      hurt.substitutions.map((sub) => [sub.outId, sub.reason]),
      [[starter.id, 'injury']],
    );
    for (const index of [0, 1, 3, 4, 5, 6, 7, 8])
      assert.equal(hurt.lineup[index]!.id, plan[index]!.id, 'everyone else keeps their place');

    // Still hurt the next game: the same replacement is not announced again.
    const still = advanceLineupPlan(teams.giants, hurt.plan, hurt.holds);
    assert.deepEqual(still.substitutions, []);
    assert.deepEqual(still.restorations, []);
    assert.equal(still.lineup[2]!.id, hurt.lineup[2]!.id);

    // Fit again: back in the third slot, at the same position, and the stand-in sits.
    const fit = withFielder(teams, starter.id, { injuryDays: 0 });
    const back = advanceLineupPlan(fit.giants, still.plan, still.holds);
    assert.equal(back.lineup[2]!.id, starter.id);
    assert.equal(slotOf(back.lineup[2]!), slotOf(starter));
    assert.deepEqual(back.holds, []);
    assert.deepEqual(
      back.restorations.map((entry) => [entry.playerId, entry.order, entry.standInId]),
      [[starter.id, 3, hurt.lineup[2]!.id]],
    );
    assert.ok(!back.lineup.some((player) => player.id === hurt.lineup[2]!.id));
  }));

test('a starter sent down or gone is replaced in the plan for good', () =>
  withSeed(12, () => {
    let teams = assignAllActiveRosters(initTeams());
    const plan = recommendedLineup(teams.giants);
    const farmed = plan[5]!;
    teams = withFielder(teams, farmed.id, { activeRoster: false });
    const step = lineupFromPlan(teams.giants, plan);
    assert.equal(step.plan[5]!.id, step.lineup[5]!.id);
    assert.notEqual(step.plan[5]!.id, farmed.id);
    assert.deepEqual(step.holds, []);
  }));

test('with automatic return off, the stand-in takes the slot in the plan', () =>
  withSeed(13, () => {
    let teams = assignAllActiveRosters(initTeams());
    const plan = recommendedLineup(teams.giants);
    const starter = plan[0]!;
    teams = withFielder(teams, starter.id, { injuryDays: 4 });
    const step = lineupFromPlan(teams.giants, plan, { restoreInjured: false });
    assert.deepEqual(step.holds, []);
    assert.equal(step.plan[0]!.id, step.lineup[0]!.id);
    const fit = withFielder(teams, starter.id, { injuryDays: 0 });
    const next = advanceLineupPlan(fit.giants, step.plan, step.holds, { restoreInjured: false });
    assert.notEqual(next.lineup[0]!.id, starter.id, 'no one is put back');
  }));

test('saving by hand keeps a hold while the stand-in stays at the position', () =>
  withSeed(14, () => {
    let teams = assignAllActiveRosters(initTeams());
    const plan = recommendedLineup(teams.giants);
    const starter = plan[1]!;
    teams = withFielder(teams, starter.id, { injuryDays: 8 });
    const step = lineupFromPlan(teams.giants, plan);
    const standIn = step.lineup[1]!;

    // Moved down the order, still at the position: the starter will return to slot 6.
    const reordered = [...step.lineup];
    const [moved] = reordered.splice(1, 1);
    reordered.splice(5, 0, moved!);
    const kept = planForSavedLineup(teams.giants, step.holds, reordered);
    assert.equal(kept[5]!.id, starter.id);
    assert.equal(slotOf(kept[5]!), slotOf(standIn));
    const resolved = resolveLineupPlan(teams.giants, kept, reordered);
    assert.deepEqual(
      resolved.holds.map((hold) => [hold.playerId, hold.order]),
      [[starter.id, 6]],
    );

    // Replaced by someone else: the user's choice stands.
    const usedIds = new Set(step.lineup.map((player) => player.id));
    const other = teams.giants.fielders.find(
      (player) =>
        !usedIds.has(player.id) &&
        player.id !== starter.id &&
        player.activeRoster !== false &&
        (player.injuryDays ?? 0) <= 0,
    )!;
    const swapped = [...step.lineup];
    swapped[1] = { ...other, _assignedPos: standIn._assignedPos, _isDH: standIn._isDH };
    const dropped = planForSavedLineup(teams.giants, step.holds, swapped);
    assert.equal(dropped[1]!.id, other.id);
    assert.deepEqual(resolveLineupPlan(teams.giants, dropped, swapped).holds, []);
  }));

test('a plan that no longer matches the lineup is set aside', () =>
  withSeed(15, () => {
    const teams = assignAllActiveRosters(initTeams());
    const plan = recommendedLineup(teams.giants);
    const lineup = [...plan];
    const unused = teams.giants.fielders.find(
      (player) => !plan.some((entry) => entry.id === player.id),
    )!;
    // A fit starter replaced in the lineup some other way: not a hold.
    lineup[4] = { ...unused, _assignedPos: plan[4]!._assignedPos, _isDH: plan[4]!._isDH };
    const resolved = resolveLineupPlan(teams.giants, plan, lineup);
    assert.deepEqual(
      resolved.plan.map((player) => player.id),
      lineup.map((player) => player.id),
    );
    assert.deepEqual(resolved.holds, []);
  }));

function openingState(): RuntimeState {
  const teams = assignAllActiveRosters(initTeams());
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  return {
    ...initialState,
    worldId: 'lineup-plan-test',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    lineup: recommendedLineup(teams.giants),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
  };
}

test('a week skipped puts a starter back in the lineup once fit, with one notice each way', () =>
  withSeed(16, () => {
    const opening = openingState();
    const starter = opening.lineup[3]!;
    const state: RuntimeState = {
      ...opening,
      teams: withFielder(opening.teams!, starter.id, { injuryDays: 2 }),
    };
    const after = applySkip(state, 'week');
    const fielder = after.teams!.giants.fielders.find((player) => player.id === starter.id)!;
    assert.equal(fielder.injuryDays ?? 0, 0, 'fit again by the end of the week');
    assert.equal(after.lineup[3]!.id, starter.id, 'back in the cleanup slot');
    assert.equal(slotOf(after.lineup[3]!), slotOf(starter));
    const repair = after.notices.find((notice) => notice.title === 'オーダーを自動で入れ替え');
    assert.ok(repair, 'the replacement was announced');
    assert.equal(repair.body.split(starter.name).length - 1, 1, 'once');
    const restore = after.notices.find(
      (notice) => notice.title === '故障から復帰した選手をオーダーに戻しました',
    );
    assert.ok(restore?.body.includes(starter.name), 'and the return');
    // The starter holds no slot any more. 7d: under the new batting constants this seed's
    // week also hurts another regular; a stand-in holds only for a player still injured.
    const holds = resolveLineupPlan(after.teams!.giants, after.lineupPlan, after.lineup).holds;
    assert.ok(!holds.some((hold) => hold.playerId === starter.id));
    for (const hold of holds) {
      const held = after.teams!.giants.fielders.find((player) => player.id === hold.playerId);
      assert.ok((held?.injuryDays ?? 0) > 0, `${hold.name} is held while fit`);
    }
  }));

test('a week skipped with automatic return off leaves the stand-in in the slot', () =>
  withSeed(16, () => {
    const opening = openingState();
    const starter = opening.lineup[3]!;
    const state: RuntimeState = {
      ...opening,
      lineupAutoRestore: false,
      teams: withFielder(opening.teams!, starter.id, { injuryDays: 2 }),
    };
    const after = applySkip(state, 'week');
    assert.notEqual(after.lineup[3]!.id, starter.id);
    assert.ok(
      !after.notices.some(
        (notice) => notice.title === '故障から復帰した選手をオーダーに戻しました',
      ),
    );
  }));

test("the user's second game of a doubleheader is left for the user to play", () =>
  withSeed(17, () => {
    const opening = openingState();
    const schedule = [...opening.season.schedule];
    const own = (game: (typeof schedule)[number]) =>
      game.homeKey === 'giants' || game.awayKey === 'giants';
    // Move the user's second game to the day of the first, right after it: a doubleheader.
    const firstIndex = schedule.findIndex(own);
    const first = schedule[firstIndex]!;
    const secondIndex = schedule.findIndex((game, index) => index > firstIndex && own(game));
    const second = { ...schedule[secondIndex]!, date: first.date, doubleHeaderGame: 2 as const };
    schedule.splice(secondIndex, 1);
    schedule.splice(firstIndex + 1, 0, second);
    schedule[firstIndex] = { ...first, doubleHeaderGame: 1 };
    const state: RuntimeState = { ...opening, season: { ...opening.season, schedule } };

    const after = applySkip(state, 'next');
    const played = (id: string) => after.season.schedule.find((game) => game.id === id)!.played;
    assert.equal(played(first.id), true);
    assert.equal(played(second.id), false, 'the second game is still to come');
    assert.ok(
      after.season.schedule
        .filter((game) => game.date === first.date && !own(game))
        .every((game) => game.played),
      "the other clubs' games that day are played",
    );

    const next = applySkip(after, 'next');
    assert.equal(
      next.season.schedule.find((game) => game.id === second.id)!.played,
      true,
      'the next game is the second game',
    );
    const nextOwn = next.season.schedule.filter(own);
    assert.equal(nextOwn.filter((game) => game.played).length, 2);
  }));
