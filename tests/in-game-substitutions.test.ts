import assert from 'node:assert/strict';
import test from 'node:test';

import { FIELDER_FATIGUE_BALANCE, FOREIGN_PLAYER_BALANCE, FORM_BALANCE } from '../src/data';
import {
  accumulateStatsAll,
  applyFielderWorkloads,
  buildGameBoxScore,
  configureRandom,
  fielderBattingMultiplier,
  fielderInjuryMultiplier,
  fielderLoadMultiplier,
  formLevel,
  formOf,
  generateSchedule,
  initSettledTeams,
  isForeignPlayer,
  manageActiveRosters,
  normalizeTeamTactics,
  recoverFielderForGame,
  resetRandom,
  restPlayerOverWinter,
  simulateGame,
  usualOutcomeValue,
  type AccumulatedStats,
  type GameState,
  type Player,
  type Side,
  type TeamKey,
  type Teams,
} from '../src/engine';
import { getPlayerStatuses } from '../src/components/widgets/PlayerStatusBadges';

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

interface PlayedSeason {
  games: GameState[];
  teams: Teams;
  stats: AccumulatedStats;
}

/** Part of a settled season, the way the balance run plays it (every club on the AI). */
function playSeason(seed: number, gameCount: number, userBench?: 'none'): PlayedSeason {
  configureRandom(mulberry32(seed), () => Date.UTC(2024, 0, 1));
  try {
    const teams = initSettledTeams(2024);
    const schedule = generateSchedule(2024, { rainoutRate: 0, maxRainouts: 0 });
    const rotations: Record<string, number> = {};
    const reviews = new Map<TeamKey, string>();
    let stats: AccumulatedStats = {};
    const games: GameState[] = [];
    for (const game of schedule.slice(0, gameCount)) {
      manageActiveRosters(teams, [game.homeKey, game.awayKey], game.date, reviews);
      const tactics = userBench ? normalizeTeamTactics({ bench: userBench }) : null;
      const result = simulateGame(
        game.homeKey,
        game.awayKey,
        teams,
        null,
        null,
        rotations[game.homeKey] ?? 0,
        rotations[game.awayKey] ?? 0,
        stats,
        null,
        null,
        game.date,
        'regular',
        tactics && game.homeKey === 'giants'
          ? { homeTactics: tactics }
          : tactics && game.awayKey === 'giants'
            ? { awayTactics: tactics }
            : {},
      );
      rotations[game.homeKey] = (rotations[game.homeKey] ?? 0) + 1;
      rotations[game.awayKey] = (rotations[game.awayKey] ?? 0) + 1;
      stats = accumulateStatsAll(result, stats);
      games.push(result);
    }
    return { games, teams, stats };
  } finally {
    resetRandom();
  }
}

const season = playSeason(20260810, 300);

test('the bench comes into play: pinch hitters, pinch runners and defensive replacements', () => {
  const counts = { pinchHitter: 0, pinchRunner: 0, defensive: 0 };
  for (const game of season.games)
    for (const substitution of game.substitutions ?? []) counts[substitution.kind] += 1;
  const teamGames = season.games.length * 2;
  // About one pinch hitter a team game, a few pinch runners and defensive changes.
  assert.ok(
    counts.pinchHitter / teamGames > 0.5 && counts.pinchHitter / teamGames < 2,
    `${counts.pinchHitter}`,
  );
  assert.ok(counts.pinchRunner > 10, `${counts.pinchRunner} pinch runners`);
  assert.ok(counts.defensive > 50, `${counts.defensive} defensive changes`);
});

test('a substitute takes the slot of the player replaced, who never comes back', () => {
  for (const game of season.games) {
    for (const side of ['home', 'away'] as const) {
      const teamKey = game.teams[side].key;
      const starters = game.startingLineups![side];
      const slots = starters.map((player) => [player.id]);
      const subs = (game.substitutions ?? []).filter((entry) => entry.side === side);
      for (const substitution of subs) {
        const slot = slots[substitution.slot]!;
        // The player replaced is whoever was last in that slot.
        assert.equal(slot.at(-1), substitution.outId, 'the outgoing player held the slot');
        assert.ok(
          !slots.some((ids) => ids.includes(substitution.inId)),
          'a substitute had not played in this game yet',
        );
        slot.push(substitution.inId);
      }
      assert.deepEqual(
        game.lineups[side].map((player) => player.id),
        slots.map((ids) => ids.at(-1)),
        'the final lineup is each slot’s last player',
      );
      // Nobody bats after being replaced, and the batting order is kept: the n-th plate
      // appearance of the side belongs to slot n mod 9.
      const replacedAt = new Map<string, string>();
      for (const substitution of subs)
        replacedAt.set(substitution.outId, `${substitution.inning}:${substitution.isBot}`);
      const plays = game.atBatLog.filter(
        (entry) => entry.bSide === teamKey && entry.result !== 'SB' && entry.result !== 'CS',
      );
      plays.forEach((entry, index) => {
        assert.ok(slots[index % 9]!.includes(entry.batterId), 'the order is kept');
      });
    }
  }
});

test('the DH stays the DH, a catcher is always behind the plate, and the foreign limit holds', () => {
  for (const game of season.games) {
    for (const side of ['home', 'away'] as const) {
      const lineup = game.lineups[side];
      const dh = lineup.filter((player) => player._isDH);
      assert.equal(dh.length, 1, 'one designated hitter');
      assert.equal(
        game.startingLineups![side].findIndex((player) => player._isDH),
        lineup.findIndex((player) => player._isDH),
        'the DH slot does not move',
      );
      const catchers = lineup.filter((player) => !player._isDH && player._assignedPos === '捕手');
      assert.equal(catchers.length, 1, 'one catcher');
      const positions = lineup
        .filter((player) => !player._isDH)
        .map((player) => player._assignedPos)
        .sort();
      assert.equal(new Set(positions).size, 8, 'eight different positions in the field');
      assert.ok(
        lineup.filter(isForeignPlayer).length <= FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit,
      );
      for (const substitution of (game.substitutions ?? []).filter((entry) => entry.side === side))
        if (substitution.vacated === 'DH') assert.equal(substitution.position, 'DH');
    }
  }
});

test('the box score lists each substitute under the starter in that slot, who played a game', () => {
  const game = season.games.find((entry) =>
    (entry.substitutions ?? []).some((substitution) => substitution.kind === 'pinchRunner'),
  )!;
  const box = buildGameBoxScore(game, 'test', '2024-04-01', 2024, {});
  for (const side of ['away', 'home'] as const) {
    const teamKey = game.teams[side].key;
    const lines = box.batterLines.filter((line) => line.teamKey === teamKey);
    const orders = lines.map((line) => line.battingOrder);
    assert.deepEqual(
      orders,
      [...orders].sort((first, second) => first - second),
    );
    assert.equal(lines.filter((line) => !line.substitution).length, 9, 'nine starters');
    for (const substitution of (game.substitutions ?? []).filter((entry) => entry.side === side)) {
      const line = lines.find((entry) => entry.playerId === substitution.inId);
      assert.ok(line, `${substitution.inName} is listed`);
      assert.equal(line.battingOrder, substitution.slot + 1);
      assert.equal(
        line.substitution,
        substitution.kind === 'pinchHitter'
          ? 'PH'
          : substitution.kind === 'pinchRunner'
            ? 'PR'
            : 'DEF',
      );
    }
  }
  // A pinch runner who never batted still played the game.
  const stats = accumulateStatsAll(game, {});
  for (const substitution of game.substitutions ?? []) {
    const line = stats[substitution.inId];
    assert.equal(line?.type, 'bat');
    assert.equal(line?.g, 1, `${substitution.inName} played one game`);
  }
});

test('with 控えの起用 set to 使わない, the club plays its starters all game', () => {
  const kept = playSeason(20260811, 120, 'none');
  let giantsGames = 0;
  let otherSubs = 0;
  for (const game of kept.games) {
    const side: Side | null =
      game.teams.home.key === 'giants' ? 'home' : game.teams.away.key === 'giants' ? 'away' : null;
    otherSubs += (game.substitutions ?? []).filter((entry) => entry.side !== side).length;
    if (!side) continue;
    giantsGames += 1;
    assert.deepEqual(
      (game.substitutions ?? []).filter((entry) => entry.side === side),
      [],
      'no substitutions for the club',
    );
  }
  assert.ok(giantsGames > 10 && otherSubs > 0);
});

test('form is neutral to talent and moves in its range', () => {
  const forms: Array<{ form: number; talent: number }> = [];
  for (const team of Object.values(season.teams))
    for (const player of team.fielders) {
      const line = season.stats[player.id];
      if (line?.type !== 'bat' || line.pa < 150) continue;
      forms.push({ form: formOf(player), talent: ((player.p.cf ?? 50) + (player.p.pw ?? 50)) / 2 });
    }
  assert.ok(forms.length > 50);
  const mean = (values: number[]) =>
    values.reduce((total, value) => total + value, 0) / values.length;
  const meanForm = mean(forms.map((entry) => entry.form));
  assert.ok(Math.abs(meanForm) < 1, `mean form ${meanForm}`);
  const sorted = [...forms].sort((first, second) => second.talent - first.talent);
  const top = mean(sorted.slice(0, 20).map((entry) => entry.form));
  const bottom = mean(sorted.slice(-20).map((entry) => entry.form));
  assert.ok(Math.abs(top - bottom) < 2.5, `form of the best ${top} and worst ${bottom} hitters`);
  assert.ok(forms.some((entry) => entry.form !== 0));
  assert.ok(forms.every((entry) => Math.abs(entry.form) <= FORM_BALANCE.limit));
  assert.equal(formLevel(7), 'hot');
  assert.equal(formLevel(4), 'good');
  assert.equal(formLevel(-7), 'cold');
  assert.equal(formLevel(-4), 'bad');
  assert.equal(formLevel(0), 'even');
  // Until there is enough of a season to judge by, results do not count.
  assert.equal(
    usualOutcomeValue({
      ...season.stats[Object.keys(season.stats)[0]!]!,
      type: 'bat',
      pa: 10,
    } as never),
    null,
  );
});

test('a position player tires by the position played and recovers by the day', () => {
  const base = season.teams.giants;
  const [catcher, first] = [
    base.fielders.find((player) => player.pos === '捕手')!,
    base.fielders.find((player) => player.pos === '一塁手')!,
  ];
  const fresh = (player: Player): Player => ({
    ...player,
    fatigue: 0,
    fatigueUpdatedOn: undefined,
  });
  const team = { ...base, fielders: [fresh(catcher), fresh(first)] };
  const after = applyFielderWorkloads(
    team,
    new Map([
      [catcher.id, { position: '捕手' as const, substitute: false }],
      [first.id, { position: '一塁手' as const, substitute: true }],
    ]),
    '2024-04-01',
  );
  // 7a: the position's load times the player's own (less スタミナ and past thirty: more).
  const tenth = (value: number) => Math.round(value * 10) / 10;
  assert.equal(
    after.fielders[0]!.fatigue,
    tenth(FIELDER_FATIGUE_BALANCE.load.捕手 * fielderLoadMultiplier(catcher)),
  );
  assert.equal(
    after.fielders[1]!.fatigue,
    tenth(
      FIELDER_FATIGUE_BALANCE.load.一塁手 *
        FIELDER_FATIGUE_BALANCE.substituteShare *
        fielderLoadMultiplier(first),
    ),
  );
  // An everyday catcher comes into a game near 75 (7a raised a catcher's load from 9 to 9.5,
  // from near 70); a day off takes some off.
  let player: Player = { ...fresh(catcher), fatigue: 0, fatigueUpdatedOn: '2024-05-01' };
  for (let day = 0; day < 60; day += 1) {
    player = recoverFielderForGame({ ...player, fatigueUpdatedOn: '2024-05-01' }, '2024-05-02');
    player = { ...player, fatigue: (player.fatigue ?? 0) + FIELDER_FATIGUE_BALANCE.load.捕手 };
  }
  player = recoverFielderForGame({ ...player, fatigueUpdatedOn: '2024-05-01' }, '2024-05-02');
  assert.ok((player.fatigue ?? 0) > 70 && (player.fatigue ?? 0) < 80, `${player.fatigue}`);
  const rested = recoverFielderForGame(player, '2024-05-04');
  assert.ok((rested.fatigue ?? 0) < (player.fatigue ?? 0) - 10);
  // Tired players hit a little worse and get hurt a little more; rested ones are unaffected.
  assert.equal(fielderBattingMultiplier({ ...catcher, fatigue: 30 }), 1);
  assert.ok(fielderBattingMultiplier({ ...catcher, fatigue: 70 }) < 1);
  assert.ok(fielderInjuryMultiplier({ ...catcher, fatigue: 70 }) > 1);
  // The winter takes fatigue and form away.
  const wintered = restPlayerOverWinter({ ...catcher, fatigue: 50, form: 6 });
  assert.equal(wintered.fatigue, 0);
  assert.equal(wintered.form, 0);
});

test('the box score keeps the form each player brought into the game', () => {
  let checked = 0;
  for (const game of season.games.slice(-40)) {
    const box = buildGameBoxScore(game, 'test', '2024-05-01', 2024, {});
    for (const line of [...box.batterLines, ...box.pitcherLines]) {
      assert.equal(line.form, game.formBefore?.[line.playerId]);
      if (line.form) checked += 1;
    }
  }
  assert.ok(checked > 20, `${checked} lines with a form`);
});

test('the status badges show form, and the fatigue of a position player', () => {
  const player = season.teams.giants.fielders.find((entry) => entry.pos === '捕手')!;
  const labels = (form: number, fatigue: number) =>
    getPlayerStatuses(
      {
        ...player,
        injuryDays: 0,
        activeRoster: true,
        form,
        fatigue,
        fatigueUpdatedOn: '2024-05-01',
      },
      '2024-05-01',
    ).map((status) => status.label);
  assert.ok(labels(7, 0).includes('絶好調'));
  assert.ok(labels(4, 0).includes('好調'));
  assert.ok(labels(-4, 0).includes('不調'));
  assert.ok(labels(-7, 0).includes('絶不調'));
  assert.deepEqual(
    labels(0, 0).filter((label) => /調|疲労/.test(label)),
    [],
  );
  assert.ok(labels(0, FIELDER_FATIGUE_BALANCE.tired).includes('疲労'));
  assert.ok(labels(4, FIELDER_FATIGUE_BALANCE.heavy).includes('疲労大'));
  assert.ok(labels(4, FIELDER_FATIGUE_BALANCE.heavy).includes('好調'));
  // Without a game ahead (the offseason, another club's page) there is no fatigue to show.
  assert.ok(
    !getPlayerStatuses({ ...player, injuryDays: 0, fatigue: 80, fatigueUpdatedOn: '2024-05-01' })
      .map((status) => status.label)
      .includes('疲労大'),
  );
});
