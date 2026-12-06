// 8a: 観戦者モード, the All-Star games. They were only told in articles; now each keeps its
// play-by-play (in memory, as the season's games do) to be watched as a spectator, under
// the All-Star teams' own names and colours, and stays to be watched for the rest of the
// season however many games are played after it.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ALL_STAR_LEAGUE_SHORT,
  allStarBreak,
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  generateSchedule,
  initAllClubFacilities,
  initTeams,
  recommendedLineup,
  resetRandom,
  type TeamKey,
} from '../src/engine';
import { buildLiveGame, liveTeam } from '../src/components/live/liveTimeline';
import {
  RECENT_PLAY_LOG_LIMIT,
  applySkip,
  finishSkipRun,
  initialState,
  playSkipPart,
  skipRunDone,
  startSkipRun,
  type RuntimeState,
} from '../src/state/runtime';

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

const TEAM: TeamKey = 'tigers';

function openingState(): RuntimeState {
  const teams = assignAllActiveRosters(initTeams());
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  return {
    ...initialState,
    worldId: 'all-star-watch-world',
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

/** Plays on until the All-Star games are behind (the first-half skips, then a week). */
function pastTheBreak(state: RuntimeState): RuntimeState {
  const breakDays = allStarBreak(state.season.schedule)!;
  let current = state;
  let guard = 0;
  while (!(current.allStarHistory ?? []).length && guard < 30) {
    current = applySkip(current, 'week');
    guard += 1;
  }
  assert.ok(current.allStarHistory?.length, 'the All-Star games were played');
  assert.ok(breakDays.gameDates.length === 2);
  return current;
}

test('the All-Star games can be watched, under the All-Star teams’ names', () => {
  withSeed(8701, () => {
    const after = pastTheBreak(openingState());
    const record = after.allStarHistory!.at(-1)!;
    for (const game of record.games) {
      const log = after.recentPlayLogs[`all-star-2026-${game.number}`];
      assert.ok(log, `game ${game.number} keeps its play-by-play`);
      assert.ok(log.teamLabels, 'named as the All-Star teams');
      const live = buildLiveGame(log);
      // The replay ends where the box score does.
      assert.deepEqual(live.final, { away: game.awayScore, home: game.homeScore });
      assert.equal(liveTeam(live, log.homeKey).ab, ALL_STAR_LEAGUE_SHORT[game.home]);
      assert.equal(liveTeam(live, log.awayKey).ab, ALL_STAR_LEAGUE_SHORT[game.away]);
      assert.match(liveTeam(live, log.homeKey).n, /選抜/);
      // Its date is the game's.
      assert.equal(log.date, game.date);
    }

    // However many of the club's games come after, they stay to be watched this season.
    let later = after;
    for (let week = 0; week < 3; week += 1) later = applySkip(later, 'week');
    const ownLogs = Object.values(later.recentPlayLogs).filter((log) => !log.teamLabels);
    assert.equal(ownLogs.length, RECENT_PLAY_LOG_LIMIT, 'the club keeps its usual few');
    for (const game of record.games)
      assert.ok(later.recentPlayLogs[`all-star-2026-${game.number}`], `game ${game.number} stays`);
  });
});

test('a skip played in parts hands the All-Star games in as one skip does', () => {
  const start = withSeed(8702, () => {
    let state = openingState();
    // Into July: the rest of the season, played in week parts, crosses the break.
    const breakDays = allStarBreak(state.season.schedule)!;
    let guard = 0;
    while (
      (state.season.schedule.find((game) => !game.played)?.date ?? '') <
        breakDays.firstHalfEnd.replace(/-\d+$/, '-01') &&
      guard < 30
    ) {
      state = applySkip(state, 'week');
      guard += 1;
    }
    return state;
  });
  const whole = withSeed(8703, () => applySkip(start, 'season'));
  const parts = withSeed(8703, () => {
    let run = startSkipRun(start, 'season');
    let guard = 0;
    while (!skipRunDone(run) && guard < 40) {
      run = playSkipPart(run);
      guard += 1;
    }
    return finishSkipRun(run);
  });
  const allStarLogs = (state: RuntimeState) =>
    Object.keys(state.recentPlayLogs)
      .filter((id) => id.startsWith('all-star-'))
      .sort();
  assert.deepEqual(allStarLogs(parts), allStarLogs(whole));
  assert.equal(allStarLogs(whole).length, 2, 'the skip crossed the break');
});
