import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accumulateStatsAll,
  applyPitcherWorkloads,
  configureRandom,
  generateSchedule,
  initSettledTeams,
  initTeams,
  isPitcherSelectable,
  pitcherAvailability,
  prepareTeamPitchersForGame,
  projectedFatigue,
  recoverPitcherForGame,
  resetRandom,
  manageActiveRosters,
  simulateGame,
  type AccumulatedStats,
  type AtBatLogEntry,
  type PitcherStats,
  type TeamKey,
} from '../src/engine';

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

test('pitcher workload accumulates after appearances and recovers across calendar days', () => {
  const team = initTeams().giants;
  const reliever = team.pitchers.find((pitcher) => pitcher.role === 'リリーフ');
  assert.ok(reliever);
  const prepared = prepareTeamPitchersForGame(team, '2026-04-01');
  const entry: AtBatLogEntry = {
    inning: 7,
    isBot: false,
    batter: '打者',
    batterId: 'batter',
    bSide: 'tigers',
    pitcher: reliever.name,
    pitcherId: reliever.id,
    pSide: 'giants',
    result: 'K',
    pc: 16,
    rbi: 0,
    desc: '三振',
    snap: { home: 0, away: 0 },
  };
  const afterAppearance = applyPitcherWorkloads(prepared, [entry], '2026-04-01');
  const used = afterAppearance.pitchers.find((pitcher) => pitcher.id === reliever.id);
  assert.ok(used);
  assert.ok((used.fatigue ?? 0) >= 35);
  assert.equal(used.lastPitchedOn, '2026-04-01');
  assert.equal(used.consecutivePitchingGames, 1);

  const nextDay = prepareTeamPitchersForGame(afterAppearance, '2026-04-02');
  const partiallyRecovered = nextDay.pitchers.find((pitcher) => pitcher.id === reliever.id);
  assert.ok(partiallyRecovered);
  assert.ok((partiallyRecovered.fatigue ?? 0) < (used.fatigue ?? 0));
  assert.ok((partiallyRecovered.fatigue ?? 0) > 0);

  const afterRest = prepareTeamPitchersForGame(nextDay, '2026-04-05');
  const recovered = afterRest.pitchers.find((pitcher) => pitcher.id === reliever.id);
  assert.ok(recovered);
  assert.equal(recovered.fatigue, 0);
  assert.equal(recovered.consecutivePitchingGames, 0);
});

test('a fixed full season keeps pitcher usage and performance tails in diagnostic ranges', () => {
  configureRandom(mulberry32(20260724), () => 1_700_000_000_000);
  try {
    // The settled league every new world opens with.
    const teams = initSettledTeams();
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const rotations = Object.fromEntries(
      Object.keys(teams).map((teamKey) => [teamKey, 0]),
    ) as Record<TeamKey, number>;
    let accumulated: AccumulatedStats = {};
    const rosterReviews = new Map<TeamKey, string>();
    for (const game of schedule) {
      manageActiveRosters(teams, [game.homeKey, game.awayKey], game.date, rosterReviews);
      const result = simulateGame(
        game.homeKey,
        game.awayKey,
        teams,
        null,
        null,
        rotations[game.homeKey],
        rotations[game.awayKey],
        accumulated,
        null,
        null,
        game.date,
      );
      accumulated = accumulateStatsAll(result, accumulated);
      rotations[game.homeKey] += 1;
      rotations[game.awayKey] += 1;
    }

    const pitching = Object.values(accumulated).filter(
      (line): line is PitcherStats => line.type === 'pit',
    );
    const relief = pitching.filter((line) => line.gs <= 2);
    const qualified = pitching.filter((line) => line.ip3 >= 143 * 3);
    const reliefLeader = Math.max(...relief.map((line) => line.g));
    const reliefInningsLeader = Math.max(...relief.map((line) => line.ip3 / 3));
    const strikeoutLeader = Math.max(...pitching.map((line) => line.k));
    const eraBelowTwo = qualified.filter((line) => (line.er * 27) / line.ip3 < 2).length;

    // Ranges from recent NPB seasons: relief appearance leaders run from the low 60s to
    // 80+, a few relievers reach 70 in some years, and qualified sub-2.00 ERAs range from
    // one pitcher in a hitters' year to about ten.
    assert.ok(reliefLeader >= 50 && reliefLeader <= 80, `relief leader ${reliefLeader}`);
    assert.ok(reliefInningsLeader < 95, `relief innings leader ${reliefInningsLeader}`);
    assert.ok(relief.filter((line) => line.g >= 70).length <= 4);
    assert.ok(strikeoutLeader >= 150 && strikeoutLeader <= 240);
    assert.ok(pitching.filter((line) => line.k >= 200).length <= 2);
    assert.ok(eraBelowTwo >= 1 && eraBelowTwo <= 12, `sub-2.00 ERAs ${eraBelowTwo}`);
  } finally {
    resetRandom();
  }
});

test('projected fatigue and availability follow the recovery the game applies', () => {
  const team = initTeams().giants;
  const reliever = team.pitchers.find((pitcher) => pitcher.role === 'リリーフ')!;
  const starter = team.pitchers.find((pitcher) => pitcher.role === '先発')!;
  // No 鉄人: plain 16-a-day recovery.
  const plain = { ...reliever, specials: [], specialLevels: {} };
  const tired = {
    ...plain,
    fatigue: 90,
    fatigueUpdatedOn: '2026-05-01',
    lastPitchedOn: '2026-05-01',
    consecutivePitchingGames: 1,
  };
  assert.equal(projectedFatigue(tired, '2026-05-03'), 58);
  for (const player of [tired, { ...starter, fatigue: 77, fatigueUpdatedOn: '2026-04-28' }])
    for (const date of ['2026-05-01', '2026-05-02', '2026-05-04', '2026-05-09'])
      assert.equal(
        projectedFatigue(player, date),
        Math.round(recoverPitcherForGame(player, date).fatigue ?? 0),
      );

  assert.equal(pitcherAvailability(tired, '2026-05-02').status, 'rest');
  assert.equal(pitcherAvailability(tired, '2026-05-02').reason, 'fatigue');
  assert.equal(pitcherAvailability(tired, '2026-05-03').status, 'tired');
  assert.equal(pitcherAvailability(tired, '2026-05-06').status, 'ready');
  // Pitched the last two days: the third day is a rest day for a reliever.
  const streak = {
    ...plain,
    fatigue: 30,
    fatigueUpdatedOn: '2026-05-02',
    lastPitchedOn: '2026-05-02',
    consecutivePitchingGames: 2,
  };
  assert.deepEqual(pitcherAvailability(streak, '2026-05-03'), {
    status: 'rest',
    fatigue: 14,
    consecutive: 2,
    reason: 'streak',
  });
  assert.equal(pitcherAvailability(streak, '2026-05-04').status, 'ready');
  assert.equal(pitcherAvailability({ ...plain, injuryDays: 3 }, '2026-05-03').reason, 'injury');
  // Selection agrees: what reads as rest is what the game will not pick.
  for (const player of [tired, streak])
    for (const date of ['2026-05-02', '2026-05-03', '2026-05-04'])
      assert.equal(
        pitcherAvailability(player, date).status === 'rest',
        !isPitcherSelectable(recoverPitcherForGame(player, date)),
      );
});
