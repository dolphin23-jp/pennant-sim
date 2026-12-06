// 8a: a skip of a week, to the month's end or the rest of the season stops at the end of the
// day one of the chosen 自動で止まる条件 came true, judged against where the skip started; a
// month skip plays to the end of the month of the user's next game; and a skip played in
// parts (the app's 「月末まで」 and 「全試合」) stops where the one skip it stands for would.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  allStarBreak,
  assignAllActiveRosters,
  calcStandings,
  careerMilestonesWithinReach,
  configureRandom,
  createBatterStats,
  generateSchedule,
  initAllClubFacilities,
  initTeams,
  leagueRace,
  MONTH_SKIP_MIN_GAMES,
  monthSkipPlan,
  monthSkipTarget,
  raceReachedDate,
  recommendedLineup,
  resetRandom,
  type ScheduleGame,
  type TeamKey,
} from '../src/engine';
import {
  applySkip,
  finishSkipRun,
  initialState,
  playSkipPart,
  skipRunDone,
  startSkipRun,
  type RuntimeState,
} from '../src/state/runtime';
import { createRaceNotices } from '../src/state/notices';
import {
  DEFAULT_SKIP_STOPS,
  SKIP_STOP_INJURY_DAYS,
  SKIP_STOP_KINDS,
  createSkipStopCheck,
  type SkipStopKind,
  type SkipStopSettings,
} from '../src/state/skipStops';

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

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const TEAM: TeamKey = 'giants';

function buildOpeningState(): RuntimeState {
  const teams = assignAllActiveRosters(initTeams());
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  return {
    ...initialState,
    worldId: 'skip-stop-world',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: TEAM,
    viewTeam: TEAM,
    lineup: recommendedLineup(teams[TEAM]),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    clubFacilities: initAllClubFacilities(teams),
  };
}

/** The same opening world every run: rosters and names are drawn on a seeded stream too. A
 * skip never changes the state it starts from, so the tests share it. */
const OPENING = withSeed(8100, buildOpeningState);
const openingState = (): RuntimeState => OPENING;

/** Every game before `date` marked played without simulating it (home wins 3-2, or the
 * user's club wins every game when `userWins`), so a test can start deep in a season. */
function playedBefore(state: RuntimeState, date: string, userWins = false): RuntimeState {
  const schedule = state.season.schedule.map((game): ScheduleGame => {
    if (game.date >= date) return game;
    const userHome = game.homeKey === TEAM;
    const userAway = game.awayKey === TEAM;
    const homeWins = userWins && (userHome || userAway) ? userHome : true;
    return { ...game, played: true, hs: homeWins ? 3 : 2, as: homeWins ? 2 : 3 };
  });
  return { ...state, season: { ...state.season, schedule }, standings: calcStandings(schedule) };
}

const only = (...kinds: SkipStopKind[]): SkipStopSettings =>
  Object.fromEntries(
    SKIP_STOP_KINDS.map((kind) => [kind, kinds.includes(kind)]),
  ) as SkipStopSettings;

const skipWith = (
  state: RuntimeState,
  mode: 'week' | 'month' | 'season',
  settings: SkipStopSettings,
): RuntimeState =>
  applySkip(state, mode, false, undefined, null, undefined, createSkipStopCheck(state, settings));

const lastPlayed = (state: RuntimeState): string =>
  state.season.schedule
    .filter((game) => game.played)
    .map((game) => game.date)
    .sort()
    .at(-1) ?? '';

const nextUnplayed = (state: RuntimeState): string | undefined =>
  state.season.schedule.find((game) => !game.played)?.date;

const userGamesPlayed = (state: RuntimeState): number =>
  state.season.schedule.filter(
    (game) => game.played && (game.homeKey === TEAM || game.awayKey === TEAM),
  ).length;

test('every condition is on by default, and none is a check when all are off', () => {
  assert.ok(SKIP_STOP_KINDS.every((kind) => DEFAULT_SKIP_STOPS[kind]));
  const state = openingState();
  assert.equal(createSkipStopCheck(state, only()), null);
  assert.equal(typeof createSkipStopCheck(state, DEFAULT_SKIP_STOPS), 'function');
});

test('a month skip plays through the end of the month of the next game', () => {
  const after = withSeed(8101, () => {
    const start = playedBefore(openingState(), '2026-05-12');
    assert.ok(monthSkipTarget(start.season.schedule, TEAM) > 5);
    return applySkip(start, 'month');
  });
  const userDates = after.season.schedule
    .filter((game) => game.homeKey === TEAM || game.awayKey === TEAM)
    .map((game) => ({ date: game.date, played: game.played }));
  assert.ok(
    userDates.filter((game) => game.date.startsWith('2026-05')).every((game) => game.played),
    'every game of the user in May is played',
  );
  assert.ok(
    userDates.filter((game) => game.date >= '2026-06-01').every((game) => !game.played),
    'none in June',
  );
  assert.equal(after.lastSkipStop, null, 'a skip with no conditions does not stop short');
});

test('a month with only a few games left is played together with the next', () => {
  // The season opens on 3月31日 with one game in March: 「月末まで」 plays through April.
  const opening = openingState();
  const march = opening.season.schedule.filter(
    (game) => (game.homeKey === TEAM || game.awayKey === TEAM) && game.date < '2026-04-01',
  ).length;
  assert.ok(march < MONTH_SKIP_MIN_GAMES, `${march} games in March`);
  const plan = monthSkipPlan(opening.season.schedule, TEAM)!;
  assert.equal(plan.month, 4);
  assert.equal(
    plan.games,
    opening.season.schedule.filter(
      (game) => (game.homeKey === TEAM || game.awayKey === TEAM) && game.date < '2026-05-01',
    ).length,
  );
  // Mid-month, it is that month's end.
  assert.equal(monthSkipPlan(playedBefore(opening, '2026-05-12').season.schedule, TEAM)!.month, 5);
  assert.equal(monthSkipPlan(playedBefore(opening, '2099-01-01').season.schedule, TEAM), null);
});

test('the All-Star break stops a season skip at the end of the first half', () => {
  const start = playedBefore(openingState(), '2026-07-01');
  const allStar = allStarBreak(start.season.schedule)!;
  assert.ok(allStar, 'the schedule has a break');
  const after = withSeed(8102, () => skipWith(start, 'season', only('allStar')));
  assert.equal(after.lastSkipStop?.kind, 'allStar');
  assert.equal(lastPlayed(after), allStar.firstHalfEnd);
  assert.equal(after.lastSkipStop?.date, allStar.firstHalfEnd);
  assert.ok((nextUnplayed(after) ?? '') >= allStar.secondHalfStart);
  assert.ok(after.notices[0]?.title.startsWith('自動停止：'), 'the reason leads the notices');
  // It stops before the All-Star game, which the next advance plays first; that skip does
  // not stop for the break again.
  assert.equal(after.allStarHistory?.length ?? 0, 0);
  const resumed = withSeed(8103, () => skipWith(after, 'week', only('allStar')));
  assert.equal(resumed.lastSkipStop, null);
  assert.equal(resumed.allStarHistory?.length, 1, 'the All-Star game was played');
  assert.equal(userGamesPlayed(resumed) - userGamesPlayed(after), 5);
});

test('the trade deadline stops a skip a week before 7月31日, with the break when they meet', () => {
  // In this schedule the warning (7月24日) falls in the All-Star break, so the boundary into
  // the second half is where the deadline is announced.
  const start = playedBefore(openingState(), '2026-07-01');
  const allStar = allStarBreak(start.season.schedule)!;
  const after = withSeed(8104, () => skipWith(start, 'season', only('tradeDeadline')));
  assert.equal(after.lastSkipStop?.kind, 'tradeDeadline');
  assert.equal(lastPlayed(after), allStar.firstHalfEnd);
  const next = nextUnplayed(after) ?? '';
  assert.ok(next >= '2026-07-24' && next <= '2026-07-31', next);
  // Both chosen: one stop says both.
  const both = withSeed(8104, () => skipWith(start, 'season', only('allStar', 'tradeDeadline')));
  assert.equal(both.lastSkipStop?.kind, 'allStar');
  assert.match(both.lastSkipStop!.detail, /トレード期限は7月31日です/);
  // Past the warning, a skip runs on.
  const later = withSeed(8105, () => skipWith(after, 'week', only('tradeDeadline')));
  assert.equal(later.lastSkipStop, null);
});

test('a regular hurt for several games stops the skip; their return stops the next', () => {
  const start = openingState();
  const after = withSeed(8106, () => skipWith(start, 'season', only('injury')));
  assert.equal(after.lastSkipStop?.kind, 'injury', 'a season brings an injury to a regular');
  const team = after.teams![TEAM];
  const hurt = [...team.fielders, ...team.pitchers].filter(
    (player) => (player.injuryDays ?? 0) >= SKIP_STOP_INJURY_DAYS,
  );
  assert.ok(
    hurt.some((player) => after.lastSkipStop!.title.startsWith(player.name)),
    after.lastSkipStop!.title,
  );
  // Already hurt when the next skip starts: no second stop for the same injury, and the
  // return stops it once that player is back.
  const returned = withSeed(8107, () => skipWith(after, 'season', only('injury', 'return')));
  assert.notEqual(returned.lastSkipStop, null);
  if (returned.lastSkipStop?.kind === 'return') {
    const back = [...returned.teams![TEAM].fielders, ...returned.teams![TEAM].pitchers].find(
      (player) => returned.lastSkipStop!.title.startsWith(player.name),
    );
    assert.ok(back && (back.injuryDays ?? 0) <= 0, 'the player named is fit again');
  }
});

test('a regular hurt at the start stops the skip on their return', () => {
  const base = openingState();
  const cleanup = base.lineup[3]!;
  const teams = { ...base.teams! };
  teams[TEAM] = {
    ...teams[TEAM],
    fielders: teams[TEAM].fielders.map((player) =>
      player.id === cleanup.id ? { ...player, injuryDays: 3 } : player,
    ),
  };
  const start = { ...base, teams };
  const after = withSeed(8108, () => skipWith(start, 'season', only('injury', 'return')));
  assert.equal(after.lastSkipStop?.kind, 'return');
  assert.ok(after.lastSkipStop!.title.startsWith(cleanup.name));
  assert.ok(userGamesPlayed(after) <= 5, 'back within a few days');
});

test('the magic number and the clinch each stop a skip once', () => {
  const start = openingState();
  const check = (settings: SkipStopSettings) => {
    const stopAt = createSkipStopCheck(start, settings)!;
    const dates = [...new Set(start.season.schedule.map((game) => game.date))].sort();
    for (const date of dates) {
      const day = playedBefore(start, date, true);
      const stop = stopAt({
        nextDate: date,
        schedule: day.season.schedule,
        teams: start.teams!,
        seasonStats: {},
      });
      if (stop) return stop;
    }
    return null;
  };
  const magic = check(only('magic'));
  assert.equal(magic?.kind, 'magic');
  assert.match(magic!.title, /マジック[123]$/);
  const race = check(only('race'));
  assert.equal(race?.kind, 'race');
  assert.match(race!.title, /CS進出が決まりました|リーグ優勝が決まりました/);
  // Already lit at the start: the next skip does not stop for it.
  const lit = playedBefore(start, nextDay(start, magic!.date), true);
  const again = createSkipStopCheck(lit, only('magic'))!;
  assert.equal(
    again({
      nextDate: nextUnplayed(lit)!,
      schedule: lit.season.schedule,
      teams: lit.teams!,
      seasonStats: {},
    }),
    null,
  );
});

const nextDay = (state: RuntimeState, date: string): string =>
  state.season.schedule
    .map((game) => game.date)
    .sort()
    .find((each) => each > date)!;

test('a career mark one game away stops the skip, but not one already that close', () => {
  const base = openingState();
  const cleanup = base.lineup[3]!;
  const withHits = (hits: number) => ({
    ...base,
    leagueCareerAccumulated: {
      [cleanup.id]: { ...createBatterStats(cleanup.name), g: 1800, ab: 6500, h: hits },
    },
  });
  // The engine side: 1998 is within the 2 hits a game can bring, 1997 is not.
  const near = (hits: number) =>
    careerMilestonesWithinReach(
      base.teams!,
      withHits(hits).leagueCareerAccumulated,
      {},
      {},
      TEAM,
    ).filter((entry) => entry.playerId === cleanup.id);
  assert.equal(near(1997).length, 0);
  assert.deepEqual(
    near(1998).map((entry) => [entry.label, entry.remaining, entry.unit]),
    [['通算2000安打', 2, '安打']],
  );

  const after = withSeed(8109, () => skipWith(withHits(1990), 'season', only('milestone')));
  assert.equal(after.lastSkipStop?.kind, 'milestone');
  assert.ok(after.lastSkipStop!.title.includes('通算2000安打まであと'));
  const career = after.leagueCareerAccumulated[cleanup.id]!;
  assert.ok(career.type === 'bat' && career.h >= 1998 && career.h < 2000, String(career));

  // Within reach when the skip starts: it plays its week.
  const close = withSeed(8110, () => skipWith(withHits(1999), 'week', only('milestone')));
  assert.equal(close.lastSkipStop, null);
});

test('a skip in parts stops where the one skip it stands for stops', () => {
  const start = playedBefore(openingState(), '2026-07-01');
  const settings = only('allStar', 'injury', 'return', 'milestone');
  const whole = withSeed(8111, () => skipWith(start, 'season', settings));
  const parts = withSeed(8111, () => {
    let run = startSkipRun(start, 'season', false, 'week', createSkipStopCheck(start, settings));
    while (!skipRunDone(run)) run = playSkipPart(run);
    return finishSkipRun(run);
  });
  assert.ok(whole.lastSkipStop, 'the skip stopped');
  assert.deepEqual(parts.lastSkipStop, whole.lastSkipStop);
  assert.deepEqual(
    parts.season.schedule.map(
      (game) => `${game.id}:${game.played ? `${game.hs}-${game.as}` : '-'}`,
    ),
    whole.season.schedule.map(
      (game) => `${game.id}:${game.played ? `${game.hs}-${game.as}` : '-'}`,
    ),
  );
  assert.deepEqual(parts.leagueAccumulated, whole.leagueAccumulated);
});

test('a month skip in parts plays the same month as one skip', () => {
  const start = playedBefore(openingState(), '2026-05-12');
  const whole = withSeed(8112, () => applySkip(start, 'month'));
  const parts = withSeed(8112, () => {
    let run = startSkipRun(start, 'month');
    assert.equal(run.target, monthSkipTarget(start.season.schedule, TEAM));
    while (!skipRunDone(run)) run = playSkipPart(run);
    return finishSkipRun(run);
  });
  assert.equal(userGamesPlayed(parts), userGamesPlayed(whole));
  assert.deepEqual(parts.leagueAccumulated, whole.leagueAccumulated);
});

test('a race notice is dated to the day it came true, not the day the skip ended', () => {
  const opening = openingState();
  const after = playedBefore(opening, '2026-09-25', true).season.schedule;
  const notices = createRaceNotices(
    leagueRace(opening.season.schedule, TEAM)[TEAM],
    leagueRace(after, TEAM)[TEAM],
    TEAM,
    2026,
    'スキップの最終日',
    after,
  );
  const pennant = notices.find((entry) => entry.id.includes('pennant'));
  assert.ok(pennant, 'winning every game clinches the pennant');
  assert.match(pennant.date!, /^2026-0[6-9]-\d\d$/);
  // Clinched after that day's games, and not the day before.
  const clinchedThrough = (date: string) =>
    leagueRace(
      after.map((game) =>
        game.date > date ? { ...game, played: false, hs: null, as: null } : game,
      ) as ScheduleGame[],
      TEAM,
    )[TEAM]!.clinchedPennant;
  const days = [...new Set(after.filter((game) => game.played).map((game) => game.date))].sort();
  const index = days.indexOf(pennant.date!);
  assert.ok(clinchedThrough(days[index]!));
  assert.ok(!clinchedThrough(days[index - 1]!));
  assert.equal(
    raceReachedDate(after, TEAM, (status) => status.clinchedPennant),
    pennant.date,
  );
});

test('a skip dates 月間MVP and 交流戦 notices to the end of their period', () => {
  const base = playedBefore(openingState(), '2026-05-20');
  // Every player followed, so each 月間MVP is announced.
  const favorites = Object.values(base.teams!).flatMap((team) =>
    [...team.pitchers, ...team.fielders].map((player) => player.id),
  );
  const after = withSeed(8113, () => skipWith({ ...base, favorites }, 'season', only('allStar')));
  assert.equal(after.lastSkipStop?.kind, 'allStar');
  const end = lastPlayed(after);
  const mvp = after.notices.filter((entry) => entry.id.startsWith('mmvp:2026:'));
  assert.ok(mvp.length > 0, 'May and June were crowned');
  for (const entry of mvp) {
    const month = entry.id.includes(':6月:') ? '06' : '05';
    const lastOfMonth = after.season.schedule
      .filter((game) => game.date.slice(5, 7) === month)
      .map((game) => game.date)
      .sort()
      .at(-1);
    assert.equal(entry.date, lastOfMonth, entry.id);
    assert.notEqual(entry.date, end);
  }
  const interleague = after.notices.find((entry) => entry.id === 'interleague:2026');
  assert.ok(interleague, '交流戦 ended inside the skip');
  const lastInterleague = after.season.schedule
    .filter((game) => game.isInterleague)
    .map((game) => game.date)
    .sort()
    .at(-1);
  assert.equal(interleague.date, lastInterleague);
});
