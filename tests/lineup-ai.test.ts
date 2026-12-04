import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  generateSchedule,
  initTeams,
  probableStarter,
  recommendedLineup,
  repairLineup,
  resetRandom,
  seasonExpectation,
  simulateGame,
  strategicBestLineup,
  bestLineup,
  type Player,
  type Teams,
} from '../src/engine';
import { advanceOneYear, applySkip, initialState, type RuntimeState } from '../src/state/runtime';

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

const withPlayer = (teams: Teams, player: Player): Teams => ({
  ...teams,
  giants: {
    ...teams.giants,
    fielders: teams.giants.fielders.map((candidate) =>
      candidate.id === player.id ? player : candidate,
    ),
  },
});

test('the AI buttons use the same strategy AI the CPU clubs play with', () => {
  configureRandom(mulberry32(1), () => 1_700_000_000_000);
  try {
    const team = assignAllActiveRosters(initTeams()).giants;
    assert.deepEqual(
      recommendedLineup(team).map((player) => player.id),
      strategicBestLineup(team).lineup.map((player) => player.id),
    );
  } finally {
    resetRandom();
  }
});

test('a position nobody on hand has played is filled out of position, not by a second DH', () => {
  configureRandom(mulberry32(20261204), () => 1_700_000_000_000);
  try {
    const team = initTeams().giants;
    // Nobody left has ever played first base.
    const withoutFirst = {
      ...team,
      fielders: team.fielders
        .filter((player) => player.pos !== '一塁手')
        .map((player) => ({
          ...player,
          positions: player.positions?.filter((entry) => entry.pos !== '一塁手'),
        })),
    };
    for (const lineup of [strategicBestLineup(withoutFirst).lineup, bestLineup(withoutFirst)]) {
      assert.equal(lineup.length, 9);
      assert.equal(lineup.filter((player) => player._isDH).length, 1, 'one DH');
      const positions = lineup
        .filter((player) => !player._isDH)
        .map((player) => player._assignedPos);
      assert.equal(new Set(positions).size, 8);
      assert.ok(positions.includes('一塁手'));
    }
  } finally {
    resetRandom();
  }
});

test('a hurt or sent-down starter is replaced one for one, keeping the batting order', () => {
  configureRandom(mulberry32(2), () => 1_700_000_000_000);
  try {
    let teams = assignAllActiveRosters(initTeams());
    const saved = recommendedLineup(teams.giants);
    const hurt = saved[3]!;
    const farmed = saved[6]!;
    teams = withPlayer(teams, {
      ...teams.giants.fielders.find((p) => p.id === hurt.id)!,
      injuryDays: 10,
    });
    teams = withPlayer(teams, {
      ...teams.giants.fielders.find((p) => p.id === farmed.id)!,
      activeRoster: false,
    });
    const { lineup, substitutions } = repairLineup(teams.giants, saved);
    assert.equal(lineup.length, 9);
    // Everyone else keeps his place in the order.
    for (const index of [0, 1, 2, 4, 5, 7, 8]) assert.equal(lineup[index]!.id, saved[index]!.id);
    assert.notEqual(lineup[3]!.id, hurt.id);
    assert.notEqual(lineup[6]!.id, farmed.id);
    assert.equal(lineup[3]!._assignedPos ?? 'DH', saved[3]!._assignedPos ?? 'DH');
    assert.deepEqual(
      substitutions.map((entry) => [entry.outId, entry.reason]),
      [
        [hurt.id, 'injury'],
        [farmed.id, 'farm'],
      ],
    );
    assert.equal(new Set(lineup.map((player) => player.id)).size, 9);
  } finally {
    resetRandom();
  }
});

function openingState(): RuntimeState {
  const teams = assignAllActiveRosters(initTeams());
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  return {
    ...initialState,
    worldId: 'lineup-test',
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

test('skipping a week plays the saved lineup, and the saved lineup stays playable', () => {
  configureRandom(mulberry32(3), () => Date.UTC(2026, 0, 1));
  try {
    const state = openingState();
    // The manager benches the AI's cleanup hitter for a bench player at the same spot.
    const lineup = [...state.lineup];
    const benched = lineup[3]!;
    const position = benched._assignedPos ?? benched.pos;
    const starterIds = new Set(lineup.map((player) => player.id));
    const bench = state.teams!.giants.fielders.find(
      (player) =>
        !starterIds.has(player.id) &&
        player.activeRoster !== false &&
        (player.injuryDays ?? 0) <= 0 &&
        (player.pos === position || player.positions?.some((entry) => entry.pos === position)),
    )!;
    lineup[3] = { ...bench, _assignedPos: benched._assignedPos, _isDH: benched._isDH };
    const after = applySkip({ ...state, lineup }, 'week');
    const pa = (id: string) => {
      const line = after.accumulated[id];
      return line?.type === 'bat' ? line.pa : 0;
    };
    assert.ok(pa(bench.id) > 0, 'the chosen player batted');
    // The benched starter stays out of the starting lineup unless a starter in the saved
    // order gets hurt during the week; then the one benched is the natural one-for-one
    // replacement, and only in those games. The player may still come off the bench late (a
    // pinch hitter or runner).
    const savedIds = new Set(lineup.map((player) => player.id));
    let gamesWithBenched = 0;
    for (const log of Object.values(after.recentPlayLogs)) {
      const batted = new Set(
        log.halves.flatMap((half) =>
          half.battingTeam === 'giants'
            ? half.events.flatMap((event) => ('play' in event ? [event.play.batterId] : []))
            : [],
        ),
      );
      if (!batted.has(benched.id)) continue;
      gamesWithBenched += 1;
      const cameOffBench = log.halves.some((half) =>
        half.events.some(
          (event) =>
            'decision' in event &&
            event.decision.teamKey === 'giants' &&
            ['pinchHitter', 'pinchRunner', 'defensiveSub'].includes(event.decision.type) &&
            event.decision.playerName === benched.name,
        ),
      );
      if (cameOffBench) continue;
      assert.ok(
        [...savedIds].some((id) => !batted.has(id)),
        'the benched starter only played in place of a missing starter',
      );
    }
    if (pa(benched.id) > 0) assert.ok(gamesWithBenched > 0, 'his plate appearances are logged');
    assert.equal(after.lineup.length, 9);
    assert.ok(
      after.lineup.every((player) => {
        const current = after.teams!.giants.fielders.find((p) => p.id === player.id);
        return current && (current.injuryDays ?? 0) <= 0 && current.activeRoster !== false;
      }),
    );
  } finally {
    resetRandom();
  }
});

test('a new season drops last year pitching plan', () => {
  configureRandom(mulberry32(4), () => Date.UTC(2026, 0, 1));
  try {
    const state = openingState();
    const starter = state.teams!.giants.pitchers.find((player) => player.role === '先発')!;
    const next = advanceOneYear({
      ...state,
      pitcherPlan: { rotationOrder: [starter.id], closerPriority: [] },
    });
    assert.deepEqual(next.pitcherPlan.rotationOrder, []);
    assert.equal(next.lineup.length, 9);
  } finally {
    resetRandom();
  }
});

test('skips keep play-by-play for the latest games, with the AI decisions in place', () => {
  configureRandom(mulberry32(5), () => Date.UTC(2026, 0, 1));
  try {
    const after = applySkip(openingState(), 'month');
    const logs = Object.values(after.recentPlayLogs);
    assert.equal(logs.length, 10, 'only the latest ten games are kept');
    const latestPlayed = after.season.schedule
      .filter((game) => game.played && (game.homeKey === 'giants' || game.awayKey === 'giants'))
      .sort((first, second) => second.date.localeCompare(first.date))[0]!;
    const log = after.recentPlayLogs[latestPlayed.id]!;
    assert.ok(log, 'the latest game has a play log');
    assert.ok(log.halves.length >= 17);
    assert.equal(log.halves[0]!.inning, 1);
    assert.equal(log.halves[0]!.isBot, false);
    const plays = log.halves.flatMap((half) => half.events.filter((event) => 'play' in event));
    assert.ok(plays.length >= 50);
    const runs = log.halves.reduce((total, half) => total + half.runs, 0);
    assert.equal(runs, (latestPlayed.hs ?? 0) + (latestPlayed.as ?? 0));
    assert.ok(
      logs.some((entry) =>
        entry.halves.some((half) =>
          half.events.some(
            (event) => 'decision' in event && event.decision.type === 'pitchingChange',
          ),
        ),
      ),
    );
  } finally {
    resetRandom();
  }
});

test('a skip finishes the whole day its last game fell on', () => {
  configureRandom(mulberry32(6), () => Date.UTC(2026, 0, 1));
  try {
    const after = applySkip(openingState(), 'week');
    const lastDate = after.season.schedule
      .filter((game) => game.played && (game.homeKey === 'giants' || game.awayKey === 'giants'))
      .map((game) => game.date)
      .sort()
      .at(-1)!;
    const leftBehind = after.season.schedule.filter(
      (game) => !game.played && game.date <= lastDate,
    );
    assert.deepEqual(leftBehind, []);
  } finally {
    resetRandom();
  }
});

test('the probable starter shown before a game is the one who starts it', () => {
  configureRandom(mulberry32(7), () => Date.UTC(2026, 0, 1));
  try {
    const teams = assignAllActiveRosters(initTeams());
    for (let turn = 0; turn < 6; turn += 1) {
      const expectedHome = probableStarter(teams.giants, turn, null, {}, '2026-04-01');
      const expectedAway = probableStarter(teams.tigers, turn + 2, null, {}, '2026-04-01');
      const result = simulateGame(
        'giants',
        'tigers',
        { ...teams },
        null,
        null,
        turn,
        turn + 2,
        {},
        null,
        null,
        '2026-04-01',
      );
      assert.equal(result.starterH.id, expectedHome.id);
      assert.equal(result.starterA.id, expectedAway.id);
    }
  } finally {
    resetRandom();
  }
});

test('a finished year leaves the owner evaluation and sets next year goal', () => {
  configureRandom(mulberry32(8), () => Date.UTC(2026, 0, 1));
  try {
    const state = openingState();
    const expectation = seasonExpectation(state.teams!, 'giants', 2026);
    const next = advanceOneYear({
      ...state,
      manager: { trust: 60, expectation, history: [] },
    });
    assert.equal(next.manager.history.length, 1);
    const season = next.manager.history[0]!;
    assert.equal(season.year, 2026);
    assert.ok(season.finalRank >= 1 && season.finalRank <= 6);
    assert.equal(next.manager.trust, season.trustAfter);
    assert.equal(next.manager.expectation?.year, 2027);
    assert.ok(next.notices.some((notice) => notice.id === 'manager:2026:giants'));
    assert.ok(next.notices.some((notice) => notice.id === 'manager:goal:2027:giants'));
  } finally {
    resetRandom();
  }
});

test('one game at a time leaves the league on the same whole-day boundary as a skip', () => {
  configureRandom(mulberry32(9), () => Date.UTC(2026, 0, 1));
  try {
    let state = openingState();
    for (let turn = 0; turn < 3; turn += 1) {
      state = applySkip(state, 'next');
      const lastDate = state.season.schedule
        .filter((game) => game.played && (game.homeKey === 'giants' || game.awayKey === 'giants'))
        .map((game) => game.date)
        .sort()
        .at(-1)!;
      assert.deepEqual(
        state.season.schedule.filter((game) => !game.played && game.date <= lastDate),
        [],
        'every game up to the day just played is done',
      );
      assert.deepEqual(
        state.season.schedule.filter((game) => game.played && game.date > lastDate),
        [],
        'nothing after that day is played early',
      );
    }
    const own = state.season.schedule.filter(
      (game) => game.played && (game.homeKey === 'giants' || game.awayKey === 'giants'),
    );
    assert.ok(own.length >= 3);
  } finally {
    resetRandom();
  }
});
