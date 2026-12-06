// However the season is advanced — one game at a time, a week, a month — the same seed
// plays the same season: the same scores, the same stats, the same rosters. What happens
// between games (一軍 reviews, medical staff, the midseason checkpoints, the saved lineup
// carried from game to game, catcher rest) runs inside the one day loop on its day, not
// at whatever point an advance happens to end.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  createBatterStats,
  dueMidSeasonCheckpoints,
  generateSchedule,
  initAllClubFacilities,
  monthSkipTarget,
  initTeams,
  recommendedLineup,
  resetRandom,
  skipGamesWithPitcherPlan,
} from '../src/engine';
import type { ScheduleGame, TeamKey } from '../src/engine';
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

/** Every random draw of a test runs on one seeded stream, from the opening state on. */
function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

function openingState(): RuntimeState {
  const teams = assignAllActiveRosters(initTeams());
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const clubFacilities = initAllClubFacilities(teams);
  // A strong medical staff on a few clubs, so the loop's injury mitigation is exercised.
  for (const key of ['giants', 'hawks', 'tigers'] as TeamKey[])
    clubFacilities[key] = { ...clubFacilities[key], medical: 5 };
  return {
    ...initialState,
    worldId: 'parity-world',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    lineup: recommendedLineup(teams.giants),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    clubFacilities,
  };
}

const userGames = (state: RuntimeState): number =>
  state.season.schedule.filter(
    (game) => game.played && (game.homeKey === 'giants' || game.awayKey === 'giants'),
  ).length;

/** Single games until the user has played as many as `target` (the same day boundary a
 * skip of that many games stops at). */
function oneGameAtATime(state: RuntimeState, games: number): RuntimeState {
  const target = userGames(state) + games;
  let current = state;
  while (userGames(current) < target) current = applySkip(current, 'next');
  return current;
}

const results = (schedule: readonly ScheduleGame[]) =>
  schedule.map((game) => `${game.id}:${game.played ? `${game.hs}-${game.as}` : '-'}`);

const rosters = (state: RuntimeState) =>
  Object.fromEntries(
    Object.entries(state.teams!).map(([key, team]) => [
      key,
      [...team.pitchers, ...team.fielders].map((player) => ({
        id: player.id,
        p: player.p,
        injuryDays: player.injuryDays ?? 0,
        activeRoster: player.activeRoster,
        fatigue: player.fatigue ?? 0,
        catcherStreak: player.catcherStreak ?? 0,
        demotedOn: player.demotedOn,
        rehabGames: player.rehabGames,
      })),
    ]),
  );

function assertSameSeason(stepwise: RuntimeState, skipped: RuntimeState, label: string): void {
  assert.deepEqual(results(stepwise.season.schedule), results(skipped.season.schedule), label);
  assert.deepEqual(stepwise.leagueAccumulated, skipped.leagueAccumulated, `${label}: stats`);
  assert.deepEqual(stepwise.accumulated, skipped.accumulated, `${label}: club stats`);
  assert.deepEqual(stepwise.rotN, skipped.rotN, `${label}: rotations`);
  assert.deepEqual(rosters(stepwise), rosters(skipped), `${label}: rosters`);
  assert.deepEqual(
    stepwise.lineup.map((player) => player.id),
    skipped.lineup.map((player) => player.id),
    `${label}: the saved lineup`,
  );
  assert.deepEqual(stepwise.rosterReviewDates, skipped.rosterReviewDates, `${label}: reviews`);
  // The farm games run once a day, before the day's first game, whichever way it is reached.
  assert.deepEqual(stepwise.farm, skipped.farm, `${label}: farm games`);
  assert.ok(Object.keys(skipped.farm?.stats ?? {}).length > 0, `${label}: farm games played`);
  // The streak ledger reads every game in order, however the days were reached.
  assert.deepEqual(stepwise.streaks, skipped.streaks, `${label}: streaks`);
  assert.ok(Object.keys(skipped.streaks?.hitting ?? {}).length > 0, `${label}: streaks recorded`);
  assert.deepEqual(stepwise.mvpPeriodStats, skipped.mvpPeriodStats, `${label}: MVP totals`);
  // The at-bat card's batter-by-pitcher ledger counts the user's games, however reached.
  assert.deepEqual(stepwise.matchups, skipped.matchups, `${label}: matchups`);
  assert.ok(Object.keys(skipped.matchups?.pairs ?? {}).length > 0, `${label}: matchups recorded`);
}

test('five single games and a week skip play the same week', () => {
  const [stepwise, skipped] = withSeed(7301, () => {
    const start = openingState();
    return [start, start] as const;
  }).map((start, index) =>
    withSeed(7302, () => (index === 0 ? oneGameAtATime(start, 5) : applySkip(start, 'week'))),
  );
  assertSameSeason(stepwise!, skipped!, 'opening week');
});

test('a month crossing the end of 交流戦 plays the same, game by game or at once', () => {
  // Up to a little before the interleague break ends, then the next month two ways.
  const base = withSeed(7311, () => {
    let state = openingState();
    while (true) {
      const next = state.season.schedule.find((game) => !game.played);
      const interleagueLeft = state.season.schedule.filter(
        (game) => game.isInterleague && !game.played,
      ).length;
      if (!next || interleagueLeft <= 24) break;
      state = applySkip(state, 'week');
    }
    return state;
  });
  // 8a: a month skip plays the user's games to the end of the month of the next one.
  const stepwise = withSeed(7312, () =>
    oneGameAtATime(base, monthSkipTarget(base.season.schedule, 'giants')),
  );
  const skipped = withSeed(7312, () => applySkip(base, 'month'));
  assertSameSeason(stepwise, skipped, 'month across 交流戦明け');

  // The checkpoint ran once, inside the loop, on the same day both ways.
  const shiftNotice = (state: RuntimeState) =>
    state.notices.filter((notice) => notice.id.startsWith('midseason:2026:interleague'));
  assert.deepEqual(
    shiftNotice(stepwise).map((notice) => [notice.id, notice.date, notice.body]),
    shiftNotice(skipped).map((notice) => [notice.id, notice.date, notice.body]),
  );
  assert.ok(
    skipped.season.schedule.filter((game) => game.isInterleague).every((game) => game.played),
    'the month crossed the end of 交流戦',
  );
  assert.equal(shiftNotice(skipped).length, 1, 'the checkpoint ran, once');
  assert.ok(
    !dueMidSeasonCheckpoints(skipped.season.schedule, '2026-12-31').includes('interleague'),
  );
});

test('a midseason checkpoint is due once, at its own day boundary', () => {
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const interleague = schedule.filter((game) => game.isInterleague);
  const end = interleague
    .map((game) => game.date)
    .sort()
    .at(-1)!;
  const playedThrough = (date: string) =>
    schedule.map((game) => ({ ...game, played: game.date <= date }));
  const dayAfter = schedule.find((game) => game.date > end)!.date;

  assert.deepEqual(dueMidSeasonCheckpoints(playedThrough(end), end), []);
  assert.deepEqual(dueMidSeasonCheckpoints(playedThrough(end), dayAfter), ['interleague']);
  // Once a game after it is in, it is behind the season for good.
  assert.deepEqual(dueMidSeasonCheckpoints(playedThrough(dayAfter), dayAfter), []);

  const lastOfAugust = schedule
    .filter((game) => game.date < '2026-09-01')
    .map((game) => game.date)
    .sort()
    .at(-1)!;
  const firstOfSeptember = schedule.find((game) => game.date >= '2026-09-01')!.date;
  assert.deepEqual(dueMidSeasonCheckpoints(playedThrough(lastOfAugust), firstOfSeptember), [
    'august',
  ]);
  assert.deepEqual(dueMidSeasonCheckpoints(playedThrough(firstOfSeptember), firstOfSeptember), []);
});

test('the medical staff shortens an injury the day it happens', () => {
  // The same seed with and without the staff: everything matches up to the first injury,
  // which the staff's club logs at the shortened length that very game.
  const play = (medical: boolean) =>
    withSeed(7321, () => {
      const state = openingState();
      const teams = { ...state.teams! };
      const facilities = Object.fromEntries(
        Object.entries(state.clubFacilities).map(([key, value]) => [key, { ...value, medical: 5 }]),
      ) as typeof state.clubFacilities;
      return skipGamesWithPitcherPlan(
        state.season.schedule,
        teams,
        state.rotN,
        'giants',
        'month',
        {},
        undefined,
        {},
        true,
        null,
        null,
        new Map(),
        null,
        medical ? { clubFacilities: facilities } : {},
      );
    });
  const firstInjury = (run: ReturnType<typeof play>) =>
    run.narrativeEvents.find(
      (event): event is Extract<typeof event, { type: 'injury' }> => event.type === 'injury',
    );
  const plain = firstInjury(play(false));
  const treated = firstInjury(play(true));
  assert.ok(plain && treated, 'a month of games has an injury');
  assert.equal(treated.id, plain.id, 'the same injury, in the same game');
  const expected = plain.days <= 1 ? plain.days : Math.max(1, Math.round(plain.days * 0.76));
  assert.equal(treated.days, expected);
});

test('a milestone reached inside a month skip is dated to the game it came in', () => {
  const after = withSeed(7331, () => {
    const state = openingState();
    const cleanup = state.lineup[3]!;
    // 1999 career hits going in: the 2000th comes early in the month.
    const career = { ...createBatterStats(cleanup.name), g: 1800, ab: 6500, h: 1999 };
    return {
      id: cleanup.id,
      state: applySkip({ ...state, leagueCareerAccumulated: { [cleanup.id]: career } }, 'month'),
    };
  });
  const milestone = after.state.achievementHistory.find(
    (event) => event.kind === 'milestone' && event.playerId === after.id,
  );
  assert.ok(milestone, 'the 2000th hit came within the month');
  const firstHitDate = Object.values(after.state.gameBoxScores)
    .filter((box) => box.batterLines.some((line) => line.playerId === after.id && line.h > 0))
    .map((box) => box.date)
    .sort()[0];
  assert.equal(milestone.date, firstHitDate);
  const lastDate = after.state.season.schedule
    .filter((game) => game.played)
    .map((game) => game.date)
    .sort()
    .at(-1);
  assert.notEqual(milestone.date, lastDate, "not the skip's last day");
});
