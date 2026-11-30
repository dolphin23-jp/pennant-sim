import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, PACIFIC, TINFO } from '../src/data';
import {
  ALL_STAR_LEAGUES,
  ALL_STAR_POPULARITY_BONUS,
  ALL_STAR_ROSTER,
  allStarBallots,
  allStarBreak,
  allStarVotes,
  bestLineup,
  calcStandings,
  configureRandom,
  createBatterStats,
  createPitcherStats,
  generateSchedule,
  initTeams,
  nextPopularity,
  playAllStar,
  random,
  resetRandom,
  selectAllStarMvp,
  selectAllStars,
  type AccumulatedStats,
  type AllStarGameRecord,
  type AllStarRecord,
  type BatterLine,
  type PitcherLine,
  type Player,
  type TeamKey,
  type Teams,
} from '../src/engine';
import {
  allStarScoreText,
  allStarSeriesText,
  createAllStarNotices,
  pendingAllStarDate,
} from '../src/state/allStarSeason';
import { advanceOneYear, applySkip, initialState, type RuntimeState } from '../src/state/runtime';
import {
  exportSaveData,
  importSaveData,
  loadGameFromSlot,
  migrateSaveData,
  saveGameToSlot,
  type GameSaveData,
  type StorageBackend,
} from '../src/state/storage';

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

/** The main stream with a count of its draws. */
function countingStream(seed: number) {
  const inner = mulberry32(seed);
  let draws = 0;
  return {
    source: () => {
      draws += 1;
      return inner();
    },
    draws: () => draws,
  };
}

/** A first half for every player, from his ratings: no random draw. */
function firstHalf(teams: Teams, games: number): AccumulatedStats {
  const stats: AccumulatedStats = {};
  for (const team of Object.values(teams)) {
    team.fielders.forEach((player, index) => {
      const line = createBatterStats(player.name);
      const regular = index < 10;
      const contact = ((player.p.cf ?? 50) + (player.p.cb ?? 50)) / 2;
      line.g = regular ? games : Math.round(games / 3);
      line.pa = regular ? games * 4 - (index % 5) * 9 : 30 + index;
      line.bb = Math.round(line.pa * (0.05 + (player.p.dc ?? 50) / 2000));
      line.ab = line.pa - line.bb;
      line.h = Math.round(line.ab * (0.17 + contact / 900));
      line.hr = Math.max(0, Math.round((((player.p.pw ?? 50) - 35) * line.pa) / 1600));
      line.d = Math.round(line.h * 0.18);
      line.s = Math.max(0, line.h - line.hr - line.d);
      line.rbi = line.hr * 3 + Math.round(line.h * 0.25);
      line.r = Math.round(line.h * 0.4);
      line.sb = Math.round(((player.p.sp ?? 50) - 40) / 6);
      line.k = Math.round(line.ab * 0.18);
      stats[player.id] = line;
    });
    team.pitchers.forEach((player, index) => {
      const line = createPitcherStats(player.name);
      const starter = player.role === '先発';
      line.g = starter ? 14 : 35;
      line.gs = starter ? 14 : 0;
      line.ip3 = starter ? 250 - index * 4 : 100 - index;
      line.er = Math.max(1, Math.round((line.ip3 / 27) * (6.4 - (player.p.ctrl ?? 50) / 20)));
      line.k = Math.round((line.ip3 * ((player.p.vel ?? 145) - 120)) / 90);
      line.w = starter ? Math.max(0, 9 - Math.round(line.er / 8)) : 2;
      line.sv = player.role === 'クローザー' ? 18 : 0;
      line.hld = player.role === 'リリーフ' ? 12 : 0;
      line.bf = Math.round(line.ip3 * 1.4);
      stats[player.id] = line;
    });
  }
  return stats;
}

const placeholder = (year: number): AllStarRecord => ({
  year,
  leagues: { central: { ballot: [], roster: [] }, pacific: { ballot: [], roster: [] } },
  games: [],
});

/** A new game whose first half is already in the books (scores only): the next advance
 * reaches the All-Star break at once. */
function stateBeforeBreak(seed = 20260718): RuntimeState {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  const teams = initTeams();
  const generated = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const days = allStarBreak(generated);
  assert.ok(days, 'the calendar has a break');
  const schedule = generated.map((game, index) =>
    game.date <= days.firstHalfEnd
      ? { ...game, played: true, hs: 2 + (index % 5), as: 1 + (index % 4) }
      : game,
  );
  const teamGames = Math.round((schedule.filter((game) => game.played).length * 2) / 12);
  const stats = firstHalf(teams, teamGames);
  return {
    ...initialState,
    worldId: 'all-star-test',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    lineup: bestLineup(teams.giants),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    leagueAccumulated: stats,
    leagueCareerAccumulated: stats,
  };
}

const allStarsIn = (state: RuntimeState, year: number): AllStarRecord[] =>
  state.allStarHistory.filter((record) => record.year === year);

const rosterOf = (record: AllStarRecord) =>
  ALL_STAR_LEAGUES.flatMap((league) => record.leagues[league].roster);

const createBackend = (): StorageBackend => {
  const values = new Map<string, string>();
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
};

/** What the game provider writes (gameState.tsx snapshotFromState). */
const snapshotOf = (state: RuntimeState): GameSaveData => ({
  worldId: state.worldId,
  narrativeArticles: state.narrativeArticles,
  teams: state.teams!,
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
  retiredPlayers: state.retiredPlayers,
  overseasPlayers: state.overseasPlayers,
  notices: state.notices,
  championHistory: state.championHistory,
  awardHistory: state.awardHistory,
  achievementHistory: state.achievementHistory,
  honorHistory: state.honorHistory,
  allStarHistory: state.allStarHistory,
  narrativeEvents: state.narrativeEvents,
  gameSummaries: state.gameSummaries,
  gameBoxScores: state.gameBoxScores,
  recentPlayLogs: state.recentPlayLogs,
  manager: state.manager,
  favorites: state.favorites,
  uiVersion: 1,
});

/** What the game provider restores from a save (gameState.tsx). */
const resumed = (saved: GameSaveData): RuntimeState => ({
  ...initialState,
  ...saved,
  worldId: saved.worldId ?? 'resumed',
  narrativeArticles: saved.narrativeArticles ?? {},
  narrativeEvents: saved.narrativeEvents ?? {},
  overseasPlayers: saved.overseasPlayers ?? [],
  honorHistory: saved.honorHistory ?? [],
  allStarHistory: saved.allStarHistory ?? [],
  recentPlayLogs: saved.recentPlayLogs ?? {},
  favorites: saved.favorites ?? [],
  manager: saved.manager ?? initialState.manager,
  loading: false,
  screen: 'season',
});

test('the break is the long midsummer gap and both games fall inside it', () => {
  for (const seed of [3, 11, 29]) {
    configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
    try {
      const schedule = generateSchedule(2026 + (seed % 3));
      const days = allStarBreak(schedule);
      assert.ok(days);
      assert.ok(days.firstHalfEnd < days.gameDates[0]);
      assert.ok(days.gameDates[0] < days.gameDates[1]);
      assert.ok(days.gameDates[1] < days.secondHalfStart);
      assert.match(days.gameDates[0], /-0[78]-/);
      assert.ok(
        schedule.every((game) => !days.gameDates.includes(game.date)),
        'no league game is played on an All-Star day',
      );
    } finally {
      resetRandom();
    }
  }
  assert.equal(allStarBreak([]), null, 'a calendar without a break has no All-Star game');
});

test('selection is deterministic: fan vote by popularity, then picks, 31 a league, every club', () => {
  const state = stateBeforeBreak();
  try {
    const teams = state.teams!;
    const input = { year: 2026, teams, stats: state.leagueAccumulated, teamGames: 84 };
    const counter = countingStream(5);
    configureRandom(counter.source, () => 0);
    const first = selectAllStars(input);
    assert.equal(counter.draws(), 0, 'selection draws nothing');
    assert.deepEqual(selectAllStars(input), first, 'the same league gives the same teams');

    for (const league of ALL_STAR_LEAGUES) {
      const { roster, ballot } = first[league];
      assert.equal(roster.length, ALL_STAR_ROSTER.fielders + ALL_STAR_ROSTER.pitchers);
      assert.equal(roster.filter((entry) => !entry.isPitcher).length, ALL_STAR_ROSTER.fielders);
      assert.equal(new Set(roster.map((entry) => entry.playerId)).size, roster.length);
      for (const teamKey of league === 'central' ? CENTRAL : PACIFIC)
        assert.ok(
          roster.some((entry) => entry.teamKey === teamKey),
          `${TINFO[teamKey].ab} has an All-Star`,
        );
      for (const entry of roster) assert.equal(TINFO[entry.teamKey].lg, league);
      // The fan vote names the starting nine, by ballot, each the leader of his ballot.
      const fans = roster.filter((entry) => entry.kind === 'fan');
      assert.deepEqual(
        fans.map((entry) => entry.position),
        ['捕手', '一塁手', '二塁手', '三塁手', '遊撃手', '外野手', '外野手', '外野手', '指名打者'],
      );
      for (const entry of ballot) {
        const votes = entry.entries.map((candidate) => candidate.votes);
        assert.deepEqual(
          votes,
          [...votes].sort((a, b) => b - a),
          'ballots run by votes',
        );
        for (const winner of entry.entries.slice(0, entry.winners))
          assert.ok(fans.some((fan) => fan.playerId === winner.playerId));
      }
      for (const fan of fans) {
        const player = teams[fan.teamKey].fielders.find((p) => p.id === fan.playerId)!;
        assert.equal(fan.votes, allStarVotes(player, state.leagueAccumulated[player.id], 2026));
      }
    }
    // The ballots shown before the break are the same count.
    assert.deepEqual(
      allStarBallots(input).central,
      first.central.ballot,
      'the interim ballot is the final one',
    );
  } finally {
    resetRandom();
  }
});

test('the fans vote in a popular player, skip a hurt one, and every club keeps a place', () => {
  const state = stateBeforeBreak();
  try {
    const teams = structuredClone(state.teams!) as Teams;
    const stats = state.leagueAccumulated;
    const regularsAt = (position: string) =>
      CENTRAL.flatMap((teamKey) =>
        teams[teamKey].fielders.filter((player, index) => index < 10 && player.pos === position),
      );
    const secondBase = regularsAt('二塁手');
    assert.ok(secondBase.length >= 2);
    for (const player of secondBase) player.popularity = 20;
    const star = secondBase[secondBase.length - 1] as Player;
    star.popularity = 100;
    let picked = selectAllStars({ year: 2026, teams, stats, teamGames: 84 });
    assert.equal(
      picked.central.roster.find((entry) => entry.position === '二塁手' && entry.kind === 'fan')
        ?.playerId,
      star.id,
    );
    star.injuryDays = 6;
    picked = selectAllStars({ year: 2026, teams, stats, teamGames: 84 });
    assert.ok(
      !rosterOf({ ...placeholder(2026), leagues: picked }).some(
        (entry) => entry.playerId === star.id,
      ),
      'a hurt player is not selected',
    );
    // A club with nobody popular and nobody hitting still sends its best player.
    const weak: TeamKey = 'dragons';
    const quiet: AccumulatedStats = { ...stats };
    for (const player of [...teams[weak].fielders, ...teams[weak].pitchers]) {
      player.popularity = 0;
      const line = quiet[player.id];
      if (line?.type === 'bat') quiet[player.id] = { ...line, h: 0, s: 0, d: 0, hr: 0 };
      if (line?.type === 'pit') quiet[player.id] = { ...line, er: line.ip3, w: 0, sv: 0, hld: 0 };
    }
    picked = selectAllStars({ year: 2026, teams, stats: quiet, teamGames: 84 });
    const dragons = picked.central.roster.filter((entry) => entry.teamKey === weak);
    assert.ok(dragons.length >= 1);
    assert.ok(
      dragons.every((entry) => entry.kind === 'manager'),
      'the manager makes room',
    );
  } finally {
    resetRandom();
  }
});

test('two games: starters go two innings, everyone plays, an MVP each, on their own stream', () => {
  const state = stateBeforeBreak();
  try {
    const days = allStarBreak(state.season.schedule)!;
    const input = {
      year: 2026,
      teams: state.teams!,
      stats: state.leagueAccumulated,
      teamGames: 84,
      seed: 12345,
      dates: days.gameDates,
    };
    const counter = countingStream(77);
    configureRandom(counter.source, () => 0);
    const record = playAllStar(input);
    assert.equal(counter.draws(), 0, 'the games draw nothing from the main stream');
    assert.deepEqual(playAllStar(input), record, 'the same seed plays the same games');
    assert.equal(record.games.length, 2);
    assert.notEqual(record.games[0]!.home, record.games[1]!.home, 'each league hosts one game');
    for (const game of record.games) {
      assert.equal(game.innings.length, 9, 'nine innings, no extra ones');
      for (const side of [game.home, game.away]) {
        const pitchers = game.pitcherLines.filter((line) => TINFO[line.teamKey].lg === side);
        const starter = pitchers.find((line) => line.role === 'start')!;
        assert.ok(starter.ip3 <= 6, 'the starter pitches two innings at most');
        assert.ok(pitchers.length >= 6, 'a pitcher an inning');
      }
      assert.ok(game.mvp, 'every game has an MVP');
      if (game.homeScore !== game.awayScore) {
        const winner = game.homeScore > game.awayScore ? game.home : game.away;
        assert.equal(game.mvp.league, winner);
      }
      assert.deepEqual(selectAllStarMvp(game), game.mvp);
    }
    const appeared = new Set(
      record.games.flatMap((game) => [
        ...game.batterLines.map((line) => line.playerId),
        ...game.pitcherLines.map((line) => line.playerId),
      ]),
    );
    for (const entry of rosterOf(record))
      assert.ok(appeared.has(entry.playerId), `${entry.name} plays`);
    // The box score's 今季 columns are the first half: the games are not part of it.
    for (const line of record.games.flatMap((game) => game.batterLines)) {
      const season = state.leagueAccumulated[line.playerId];
      assert.equal(line.seasonHrAfter, season?.type === 'bat' ? season.hr : 0);
    }
  } finally {
    resetRandom();
  }
});

test('the MVP is the best line of the winners, with a fixed order for ties', () => {
  const batter = (playerId: string, teamKey: TeamKey, extra: Partial<BatterLine>): BatterLine => ({
    playerId,
    name: playerId,
    teamKey,
    battingOrder: 1,
    position: '捕手',
    ab: 4,
    r: 0,
    h: 0,
    d: 0,
    t: 0,
    hr: 0,
    rbi: 0,
    bb: 0,
    hbp: 0,
    k: 0,
    sb: 0,
    cs: 0,
    sh: 0,
    sf: 0,
    gdp: 0,
    e: 0,
    seasonAvgAfter: 0,
    seasonHrAfter: 0,
    seasonRbiAfter: 0,
    ...extra,
  });
  const pitcher = (playerId: string, teamKey: TeamKey, extra: Partial<PitcherLine>) =>
    ({
      playerId,
      name: playerId,
      teamKey,
      appearanceOrder: 1,
      role: 'relief',
      decision: null,
      ip3: 3,
      pitches: 15,
      battersFaced: 4,
      h: 0,
      hr: 0,
      bb: 0,
      hbp: 0,
      k: 0,
      r: 0,
      er: 0,
      seasonWAfter: 0,
      seasonLAfter: 0,
      seasonSvAfter: 0,
      seasonHldAfter: 0,
      seasonEraAfter: 0,
      ...extra,
    }) as PitcherLine;
  const game: Pick<
    AllStarGameRecord,
    'batterLines' | 'pitcherLines' | 'homeScore' | 'awayScore' | 'home' | 'away'
  > = {
    home: 'central',
    away: 'pacific',
    homeScore: 3,
    awayScore: 2,
    batterLines: [
      batter('loser-slugger', 'hawks', { h: 2, hr: 2, rbi: 2, r: 2 }),
      batter('b', 'giants', { h: 1, hr: 1, rbi: 2, r: 1, battingOrder: 4 }),
      batter('a', 'tigers', { h: 1, hr: 1, rbi: 2, r: 1, battingOrder: 4 }),
    ],
    pitcherLines: [pitcher('closer', 'carp', { decision: 'S', k: 2 })],
  };
  assert.equal(selectAllStarMvp(game)?.playerId, 'a', 'winners only; a tie goes by id');
  assert.equal(selectAllStarMvp(game)?.summary, '4打数1安打1本塁打2打点');
  const tied = { ...game, homeScore: 2 };
  assert.equal(selectAllStarMvp(tied)?.playerId, 'loser-slugger', 'a tie looks at both sides');
});

test('crossing the break plays the game apart: same draws, same season, records untouched', () => {
  const base = stateBeforeBreak();
  try {
    const run = (state: RuntimeState) => {
      const counter = countingStream(99);
      configureRandom(counter.source, () => Date.UTC(2026, 6, 1));
      const next = applySkip(state, 'week');
      return { next, draws: counter.draws(), after: random() };
    };
    const played = run(base);
    const skipped = run({ ...base, allStarHistory: [placeholder(2026)] });
    assert.equal(allStarsIn(played.next, 2026)[0]?.games.length, 2, 'the skip played it');
    assert.equal(played.draws, skipped.draws, 'the main stream made the same draws');
    assert.equal(played.after, skipped.after, 'and stands at the same place');
    assert.deepEqual(played.next.season.schedule, skipped.next.season.schedule);
    assert.deepEqual(played.next.teams, skipped.next.teams, 'rosters, fatigue and injuries');
    assert.deepEqual(played.next.leagueAccumulated, skipped.next.leagueAccumulated);
    assert.deepEqual(played.next.accumulated, skipped.next.accumulated);
    assert.deepEqual(played.next.careerAccumulated, skipped.next.careerAccumulated);
    assert.deepEqual(played.next.leagueCareerAccumulated, skipped.next.leagueCareerAccumulated);
    assert.deepEqual(played.next.yearlyStats, skipped.next.yearlyStats);
    assert.deepEqual(played.next.gameBoxScores, skipped.next.gameBoxScores);
    assert.deepEqual(played.next.achievementHistory, skipped.next.achievementHistory);

    // The user hears of it among the advance's notices, before the games.
    const ids = played.next.notices.map((entry) => entry.id);
    assert.ok(ids.includes('all-star:2026:results'));
    assert.ok(ids.includes('all-star:2026:selected:giants'), 'every club has an All-Star');
    const digest = ids.findIndex((id) => id.startsWith('games:') || id.startsWith('game:'));
    if (digest >= 0) assert.ok(ids.indexOf('all-star:2026:results') < digest);
  } finally {
    resetRandom();
  }
});

test('the game is played once a year, however the break is crossed, saved or loaded', async () => {
  const base = stateBeforeBreak();
  try {
    let daily = base;
    for (let step = 0; step < 4; step += 1) daily = applySkip(daily, 'next');
    assert.equal(allStarsIn(daily, 2026).length, 1, 'game by game');
    for (const mode of ['week', 'month', 'season'] as const)
      assert.equal(allStarsIn(applySkip(base, mode), 2026).length, 1, mode);
    const later = applySkip(daily, 'week');
    assert.equal(allStarsIn(later, 2026).length, 1, 'a later skip adds none');
    assert.deepEqual(allStarsIn(later, 2026), allStarsIn(daily, 2026));

    // Saved before the break: the next advance after loading plays it.
    const backend = createBackend();
    assert.equal(await saveGameToSlot(snapshotOf(base), 1, backend), true);
    const before = await loadGameFromSlot(1, backend);
    assert.ok(before);
    assert.equal(pendingAllStarDate(resumed(before)), pendingAllStarDate(base));
    assert.equal(allStarsIn(applySkip(resumed(before), 'week'), 2026).length, 1);

    // Saved after it: loading keeps the one record and nothing replays it.
    assert.equal(await saveGameToSlot(snapshotOf(daily), 2, backend), true);
    const after = await loadGameFromSlot(2, backend);
    assert.ok(after);
    assert.deepEqual(after.allStarHistory, daily.allStarHistory);
    assert.equal(pendingAllStarDate(resumed(after)), null);
    assert.equal(allStarsIn(applySkip(resumed(after), 'week'), 2026).length, 1);

    // A save from before the feature, already past the break, has none that year.
    const legacy = { ...applySkip(base, 'week'), allStarHistory: [] };
    assert.equal(pendingAllStarDate(legacy), null);
    assert.equal(allStarsIn(applySkip(legacy, 'week'), 2026).length, 0);
  } finally {
    resetRandom();
  }
});

test('おまかせ plays it in the year it hands over, and the next year waits for its own break', () => {
  const base = stateBeforeBreak();
  try {
    const next = advanceOneYear(base);
    assert.equal(next.season.year, 2027);
    assert.equal(allStarsIn(next, 2026).length, 1);
    assert.equal(allStarsIn(next, 2027).length, 0);
    assert.ok(pendingAllStarDate(next), 'the new season has its own break ahead');
  } finally {
    resetRandom();
  }
});

test('the history survives a save and load; older saves have none', async () => {
  const base = stateBeforeBreak();
  try {
    const played = applySkip(base, 'week');
    const record = allStarsIn(played, 2026)[0]!;
    const backend = createBackend();
    assert.equal(await saveGameToSlot(snapshotOf(played), 1, backend), true);
    const loaded = await loadGameFromSlot(1, backend);
    assert.deepEqual(loaded?.allStarHistory, [record]);
    assert.deepEqual(importSaveData(exportSaveData(loaded!))?.allStarHistory, [record]);

    const older = migrateSaveData({ ...snapshotOf(base), allStarHistory: undefined });
    assert.deepEqual(older?.allStarHistory, [], 'a save from before the game has none');
    const damaged = migrateSaveData({
      ...snapshotOf(base),
      allStarHistory: [{ year: 'x' }, null, record, { ...record, year: 2026 }],
    });
    assert.deepEqual(damaged?.allStarHistory, [record], 'unreadable entries and repeats drop');
  } finally {
    resetRandom();
  }
});

test('selection and an MVP add a little popularity when the season is scored', () => {
  const state = stateBeforeBreak();
  try {
    const player = state.teams!.giants.fielders[0]!;
    const season = {
      year: 2026,
      stats: state.leagueAccumulated,
      titles: [],
      honors: [],
      achievements: [],
    };
    const plain = nextPopularity(player, 'giants', season);
    const selected = nextPopularity(player, 'giants', {
      ...season,
      allStar: { selected: [player.id], mvps: [] },
    });
    const mvp = nextPopularity(player, 'giants', {
      ...season,
      allStar: { selected: [player.id], mvps: [player.id] },
    });
    assert.ok(selected - plain <= ALL_STAR_POPULARITY_BONUS.selected && selected >= plain);
    assert.ok(
      mvp - plain <= ALL_STAR_POPULARITY_BONUS.selected + ALL_STAR_POPULARITY_BONUS.mvp &&
        mvp > plain,
    );
    assert.ok(mvp <= 100);
  } finally {
    resetRandom();
  }
});

test('notices: own MVP first, then the results, own selections and 推し選手 elsewhere', () => {
  const state = stateBeforeBreak();
  try {
    const record = allStarsIn(applySkip(state, 'week'), 2026)[0]!;
    const roster = rosterOf(record);
    const ownTeam = roster[0]!.teamKey;
    const favorite = roster.find((entry) => entry.teamKey !== ownTeam)!;
    const notices = createAllStarNotices(record, ownTeam, [favorite.playerId]);
    const ids = notices.map((entry) => entry.id);
    assert.ok(ids.includes('all-star:2026:results'));
    assert.ok(ids.includes(`all-star:2026:selected:${ownTeam}`));
    assert.ok(ids.includes('all-star:2026:favorites'));
    const selected = notices.find((entry) => entry.id === `all-star:2026:selected:${ownTeam}`)!;
    const own = roster.filter((entry) => entry.teamKey === ownTeam);
    assert.match(selected.title, new RegExp(`${own.length}人`));
    const mvpIndex = ids.findIndex((id) => id.startsWith('all-star:2026:mvp:'));
    if (mvpIndex >= 0) assert.ok(mvpIndex < ids.indexOf('all-star:2026:results'));
  } finally {
    resetRandom();
  }
});

test('results read naturally: the winner first, ties and sweeps in words', () => {
  const game = (home: 'central' | 'pacific', homeScore: number, awayScore: number) =>
    ({
      home,
      away: home === 'central' ? 'pacific' : 'central',
      homeScore,
      awayScore,
    }) as AllStarGameRecord;
  const record = (...games: AllStarGameRecord[]): AllStarRecord => ({
    ...placeholder(2026),
    games,
  });
  assert.equal(allStarScoreText(game('central', 2, 5)), 'パ 5-2 セ');
  assert.equal(
    allStarScoreText(game('pacific', 0, 0)),
    'セ 0-0 パ',
    'a tie lists the visitors first',
  );
  assert.equal(
    allStarSeriesText(record(game('central', 3, 1), game('pacific', 2, 4))),
    'セ・リーグが2連勝',
  );
  assert.equal(
    allStarSeriesText(record(game('central', 3, 1), game('pacific', 4, 2))),
    'セ1勝・パ1勝',
  );
  assert.equal(
    allStarSeriesText(record(game('pacific', 0, 0), game('pacific', 1, 5))),
    'セ・リーグが1勝1分',
  );
  assert.equal(
    allStarSeriesText(record(game('central', 2, 2), game('pacific', 0, 0))),
    '2試合とも引き分け',
  );
});
