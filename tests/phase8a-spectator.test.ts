// 8a: 観戦者モード. Out of October (or never in it), the user can watch the other clubs'
// Climax Series and Japan Series games: a day played on its own keeps every game's
// play-by-play for the live viewer, and the day's games are offered in the order a
// spectator would pick (the later round, the user's own league first).
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calcStandings,
  configureRandom,
  generateSchedule,
  initTeams,
  recommendedLineup,
  resetRandom,
  seasonExpectation,
  type TeamKey,
} from '../src/engine';
import {
  applyPostseasonStep,
  clubSeriesId,
  currentPostseason,
  openPostseason,
  postseasonGameEntries,
  spectatorOrder,
} from '../src/state/postseasonFlow';
import { initialState, type RuntimeState } from '../src/state/runtime';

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

const CENTRAL_KEYS = ['giants', 'tigers', 'carp', 'dragons', 'baystars', 'swallows'];

/** A finished 2026 season, seen from the Central League club in `rank`. */
function seasonOver(rank: number): RuntimeState {
  const teams = initTeams();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
    ...game,
    played: true,
    hs: game.homeKey < game.awayKey ? 4 : 2,
    as: 3,
  }));
  const standings = calcStandings(schedule);
  const team = (Object.keys(standings) as TeamKey[]).find(
    (key) => CENTRAL_KEYS.includes(key) && standings[key].rank === rank,
  )!;
  return {
    ...initialState,
    worldId: 'spectator-test',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: team,
    viewTeam: team,
    lineup: recommendedLineup(teams[team]),
    season: { year: 2026, schedule },
    standings,
    manager: { trust: 60, expectation: seasonExpectation(teams, team, 2026), history: [] },
  };
}

const freshGames = (before: RuntimeState, after: RuntimeState) => {
  const seen = new Set(
    postseasonGameEntries(currentPostseason(before)).map((entry) => entry.game.id),
  );
  return postseasonGameEntries(after.postseason!).filter((entry) => !seen.has(entry.game.id));
};

test('a club out of October can watch each day of the other clubs’ games', () => {
  withSeed(8501, () => {
    let state = openPostseason(seasonOver(5));
    const team = state.playerTeam!;
    assert.equal(clubSeriesId(currentPostseason(state), team), null, 'not in the postseason');
    let days = 0;
    let finals = 0;
    while (days < 40) {
      const before = state;
      state = applyPostseasonStep(state, 'day');
      const fresh = freshGames(before, state);
      if (!fresh.length) break;
      days += 1;
      assert.equal(new Set(fresh.map((entry) => entry.game.date)).size, 1, 'one day');
      // Every game of the day can be watched.
      for (const entry of fresh)
        assert.ok(state.recentPlayLogs[entry.game.id], `${entry.game.id} keeps its log`);
      const ordered = spectatorOrder(fresh, team);
      // The user's own league (Central) comes first when both leagues play the same round.
      if (ordered.length === 2 && ordered[0]!.seriesId !== 'japanSeries') {
        assert.ok(ordered[0]!.seriesId.startsWith('central'), ordered[0]!.seriesId);
      }
      if (ordered.some((entry) => entry.seriesId.endsWith('Final'))) finals += 1;
    }
    assert.ok(days >= 6, `the whole postseason was played a day at a time (${days} days)`);
    assert.ok(finals > 0, 'the Final Stages were watched as well');
  });
});

test('the later round is watched first', () => {
  const entry = (seriesId: Parameters<typeof spectatorOrder>[0][number]['seriesId']) => ({
    seriesId,
    game: { id: seriesId, date: '2026-10-20', home: 'hawks' as TeamKey } as never,
  });
  const order = (team: TeamKey | null, ...ids: Parameters<typeof entry>[0][]) =>
    spectatorOrder(ids.map(entry), team).map((found) => found.seriesId);
  assert.deepEqual(order('tigers', 'pacificFirst', 'centralFinal'), [
    'centralFinal',
    'pacificFirst',
  ]);
  assert.deepEqual(order('tigers', 'pacificFinal', 'centralFinal'), [
    'centralFinal',
    'pacificFinal',
  ]);
  assert.deepEqual(order('hawks', 'centralFinal', 'pacificFinal'), [
    'pacificFinal',
    'centralFinal',
  ]);
  assert.deepEqual(order(null, 'centralFirst', 'japanSeries'), ['japanSeries', 'centralFirst']);
});

test('a longer step keeps only the user’s games, so theirs are never pushed out', () => {
  withSeed(8502, () => {
    // The Central League's second place plays the First Stage, the same days as the
    // Pacific League's.
    const opened = openPostseason(seasonOver(2));
    const team = opened.playerTeam!;
    const next = applyPostseasonStep(opened, 'nextGame');
    const fresh = freshGames(opened, next);
    assert.ok(fresh.length >= 2, 'both leagues played that day');
    for (const entry of fresh) {
      const own = entry.game.home === team || entry.game.away === team;
      assert.equal(Boolean(next.recentPlayLogs[entry.game.id]), own, entry.game.id);
    }
    // The rest at once: no other club's play-by-play.
    const rest = applyPostseasonStep(next, 'all');
    for (const entry of freshGames(next, rest)) {
      const own = entry.game.home === team || entry.game.away === team;
      if (!own) assert.equal(rest.recentPlayLogs[entry.game.id], undefined, entry.game.id);
    }
  });
});
