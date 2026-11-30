import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addDays,
  calcStandings,
  completePostseason,
  configureRandom,
  createPostseason,
  generateSchedule,
  initTeams,
  isPostseasonComplete,
  japanSeriesDates,
  nextPostseasonDate,
  playPostseasonDay,
  postseasonHomeTeam,
  postseasonResults,
  resetRandom,
  runPostseason,
  type PostseasonState,
  type TeamKey,
  type Teams,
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

/** A finished regular season with a fixed order: the home club always wins 3-2. */
function finishedSeason(year = 2026) {
  const schedule = generateSchedule(year, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
    ...game,
    played: true,
    hs: 3,
    as: 2,
  }));
  return { schedule, standings: calcStandings(schedule), year };
}

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

test('Climax Series games are all at the higher seed; the Japan Series goes 2-3-2', () => {
  const cs = { id: 'centralFirst' as const, first: 'giants' as TeamKey, second: 'carp' as TeamKey };
  for (let game = 1; game <= 6; game += 1)
    assert.equal(postseasonHomeTeam(cs, game, 2026), 'giants');
  const final = {
    ...cs,
    id: 'pacificFinal' as const,
    first: 'hawks' as TeamKey,
    second: 'lions' as TeamKey,
  };
  for (let game = 1; game <= 6; game += 1)
    assert.equal(postseasonHomeTeam(final, game, 2027), 'hawks');

  const japan = {
    id: 'japanSeries' as const,
    first: 'tigers' as TeamKey,
    second: 'buffaloes' as TeamKey,
  };
  const homes = (year: number) =>
    Array.from({ length: 8 }, (_, index) => postseasonHomeTeam(japan, index + 1, year));
  // Even years the Central League champion opens at home, odd years the Pacific's.
  assert.deepEqual(homes(2026), [
    'tigers',
    'tigers',
    'buffaloes',
    'buffaloes',
    'buffaloes',
    'tigers',
    'tigers',
    'tigers',
  ]);
  assert.deepEqual(homes(2027), [
    'buffaloes',
    'buffaloes',
    'tigers',
    'tigers',
    'tigers',
    'buffaloes',
    'buffaloes',
    'buffaloes',
  ]);
  // A travel day after game 2 and after game 5, when the series changes parks.
  const start = '2026-10-24';
  assert.deepEqual(japanSeriesDates(start, 7), [
    start,
    addDays(start, 1),
    addDays(start, 3),
    addDays(start, 4),
    addDays(start, 5),
    addDays(start, 7),
    addDays(start, 8),
  ]);
});

test('a simulated postseason follows the home rules in every game', () => {
  const season = finishedSeason(2026);
  const results = withSeed(20261101, () =>
    runPostseason({ ...season, teams: initTeams(), leagueAccumulated: {} }),
  );
  for (const id of ['centralFirst', 'pacificFirst', 'centralFinal', 'pacificFinal'] as const) {
    const series = results[id];
    assert.ok(series.games.length >= 1);
    for (const game of series.games) assert.equal(game.home, series.first, `${id} G${game.game}`);
  }
  for (const game of results.japanSeries.games)
    assert.equal(
      game.home,
      postseasonHomeTeam({ ...results.japanSeries, id: 'japanSeries' }, game.game, 2026),
    );
  // The Final Stage leader starts with its one-win advantage.
  const final = results.centralFinal;
  const wonOnField = final.games.filter((game) => game.winner === final.first).length;
  assert.equal(final.firstWins, wonOnField + 1);
  // The Japan Series is the two Final Stage winners, the Central League's first.
  assert.equal(results.japanSeries.first, results.centralFinal.winner);
  assert.equal(results.japanSeries.second, results.pacificFinal.winner);
});

/** Play day by day, checking what can be seen between days. */
function playByDay(state: PostseasonState, teams: Teams) {
  const seen: PostseasonState[] = [state];
  let current = state;
  while (nextPostseasonDate(current)) {
    const before = nextPostseasonDate(current)!;
    const day = playPostseasonDay(current, teams, { accumulated: {} });
    assert.ok(day.played.length >= 1 && day.played.length <= 2, 'one game per series per day');
    for (const played of day.played) assert.equal(played.game.date, before);
    current = day.state;
    seen.push(current);
  }
  return { state: current, seen };
}

test('one game at a time and all at once give the same postseason', () => {
  const season = finishedSeason(2026);
  const whole = withSeed(20261102, () => {
    const teams = initTeams();
    const results = runPostseason({ ...season, teams, leagueAccumulated: {} });
    return { results, teams };
  });
  const stepped = withSeed(20261102, () => {
    const teams = initTeams();
    const { state, seen } = playByDay(createPostseason(season), teams);
    return { results: postseasonResults(state), teams, seen };
  });
  assert.deepEqual(stepped.results, whole.results);
  // Fatigue and injuries carried from game to game the same way.
  assert.deepEqual(stepped.teams, whole.teams);

  // Mid-series the series is open, has no winner, and the next round waits for it.
  const midway = stepped.seen.find((state) => state.series.centralFirst!.games.length === 1)!;
  assert.equal(midway.series.centralFirst!.finished, false);
  assert.equal(midway.series.centralFirst!.winner, null);
  assert.equal(midway.series.centralFinal, undefined);
  assert.equal(midway.series.japanSeries, undefined);
  assert.equal(postseasonResults(midway), null);
  // The Final Stage opens once both First Stages are decided, on one shared date.
  const finals = stepped.seen.find((state) => state.series.centralFinal)!;
  assert.ok(finals.series.centralFirst!.finished && finals.series.pacificFirst!.finished);
  assert.equal(finals.series.centralFinal!.startDate, finals.series.pacificFinal!.startDate);
  assert.equal(finals.series.centralFinal!.firstWins, 1, 'the advantage win');
  assert.equal(finals.series.centralFinal!.second, finals.series.centralFirst!.winner);
});

test('finishing from any point plays the same remaining games', () => {
  const season = finishedSeason(2027);
  const whole = withSeed(20261103, () => {
    const teams = initTeams();
    return {
      state: completePostseason(createPostseason(season), teams, { accumulated: {} }).state,
      teams,
    };
  });
  const resumed = withSeed(20261103, () => {
    const teams = initTeams();
    let state = createPostseason(season);
    // A few days one at a time (a stored, partly played postseason), then the rest at once.
    for (let day = 0; day < 4; day += 1)
      state = playPostseasonDay(state, teams, { accumulated: {} }).state;
    const stored = JSON.parse(JSON.stringify(state)) as PostseasonState;
    return { state: completePostseason(stored, teams, { accumulated: {} }).state, teams };
  });
  assert.deepEqual(resumed.state, whole.state);
  assert.ok(isPostseasonComplete(resumed.state));
  assert.equal(nextPostseasonDate(resumed.state), null);
  // Playing on after the end changes nothing.
  assert.deepEqual(playPostseasonDay(resumed.state, resumed.teams, { accumulated: {} }).played, []);
});
