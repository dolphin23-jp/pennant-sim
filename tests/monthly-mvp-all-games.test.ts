// Monthly MVPs and first-career marks are judged from every game played, not only the box
// scores a save keeps (the user's games and notable ones). A CPU star's month counts in
// full, and a CPU rookie's 「プロ初安打」 carries the date it happened.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  foldGamesIntoMvpPeriods,
  generateSchedule,
  initTeams,
  pruneFinishedMvpPeriods,
  recommendedLineup,
  resetRandom,
} from '../src/engine';
import { applySkip, initialState, type RuntimeState } from '../src/state/runtime';
import { migrateSaveData } from '../src/state/storage';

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

function openingState(): RuntimeState {
  const teams = assignAllActiveRosters(initTeams());
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  return {
    ...initialState,
    worldId: 'mvp-all-games',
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

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

test('the MVP totals count every game a skip plays, not only the saved box scores', () => {
  const after = withSeed(41, () => applySkip(openingState(), 'week'));
  const playedNow = after.season.schedule.filter((game) => game.played).length;
  const savedBoxes = Object.keys(after.gameBoxScores).length;
  assert.ok(savedBoxes < playedNow, `${savedBoxes} saved boxes for ${playedNow} games`);

  const totals = after.mvpPeriodStats?.periods['3・4月'];
  assert.ok(totals, 'the open 3・4月 period keeps its running totals');
  const games = Object.values(totals.batters).reduce((sum, line) => sum + line.g, 0);
  // About nine batters per side, two sides per game: far more than the saved games give.
  assert.ok(games > playedNow * 14, `${games} batter-games over ${playedNow} games`);

  // A CPU-vs-CPU game's hitters are in the totals.
  const cpuOnly = after.season.schedule.find(
    (game) =>
      game.played &&
      game.homeKey !== 'giants' &&
      game.awayKey !== 'giants' &&
      !after.gameBoxScores[game.id],
  );
  assert.ok(cpuOnly, 'expected an unsaved CPU game in the first week');
  const cpuHitters = Object.values(totals.batters).filter(
    (line) => line.teamKey === cpuOnly.homeKey,
  );
  assert.ok(cpuHitters.length > 0);
});

test('a CPU rookie gets the first-hit mark the week it happens', () => {
  const before = openingState();
  const after = withSeed(42, () => applySkip(before, 'week'));
  const marked = Object.entries(after.teams!)
    .filter(([key]) => key !== 'giants')
    .flatMap(([, team]) => team.fielders)
    .filter((player) => player.firstCareerMarks?.some((mark) => mark.kind === 'firstHit'));
  assert.ok(marked.length > 0, 'some CPU fielder records a first hit in the opening week');
  for (const player of marked) {
    const mark = player.firstCareerMarks!.find((entry) => entry.kind === 'firstHit')!;
    assert.match(mark.date, /^2026-0[34]-\d\d$/);
  }
});

test('a finished period is crowned from the totals and then dropped from them', () => {
  const state = withSeed(43, () => {
    let current = openingState();
    for (let step = 0; step < 3; step += 1) current = applySkip(current, 'month');
    return current;
  });
  const crowned = state.monthlyMvpHistory.filter((record) => record.period === '3・4月');
  assert.equal(crowned.length, 4, 'CL/PL batter and pitcher for 3・4月');
  assert.equal(state.mvpPeriodStats?.periods['3・4月'], undefined);
  // Every club is in the running, not only the user's.
  assert.ok(crowned.some((record) => record.teamKey !== 'giants'));
});

test('a save from before the totals rebuilds them from the box scores it kept', () => {
  const state = withSeed(44, () => applySkip(openingState(), 'week'));
  const saved = {
    teams: state.teams,
    playerTeam: state.playerTeam,
    viewTeam: state.viewTeam,
    season: state.season,
    rotN: state.rotN,
    lineup: state.lineup,
    pitcherPlan: state.pitcherPlan,
    standings: state.standings,
    accumulated: state.accumulated,
    leagueAccumulated: state.leagueAccumulated,
    careerAccumulated: state.careerAccumulated,
    leagueCareerAccumulated: state.leagueCareerAccumulated,
    yearlyStats: state.yearlyStats,
    retiredPlayers: [],
    notices: [],
    championHistory: [],
    awardHistory: [],
    achievementHistory: [],
    gameBoxScores: state.gameBoxScores,
  };
  const legacy = migrateSaveData(saved);
  assert.ok(legacy?.mvpPeriodStats);
  const rebuilt = pruneFinishedMvpPeriods(
    foldGamesIntoMvpPeriods(null, 2026, Object.values(state.gameBoxScores)),
    state.season.schedule,
  );
  assert.deepEqual(legacy.mvpPeriodStats, rebuilt);

  const current = migrateSaveData({ ...saved, mvpPeriodStats: state.mvpPeriodStats });
  assert.deepEqual(current?.mvpPeriodStats, state.mvpPeriodStats);
});
