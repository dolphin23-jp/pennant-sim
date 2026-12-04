import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assignAllActiveRosters,
  calcInterleagueStandings,
  calcStandings,
  configureRandom,
  generateSchedule,
  rankInterleague,
  initTeams,
  recommendedLineup,
  resetRandom,
  type AccumulatedStats,
  type BatterStats,
  type PitcherStats,
  type PlayerSeasonRecord,
  type PlayerStats,
  type ScheduleGame,
  type StandingRecord,
  type TeamKey,
  type YearlyPlayerRecords,
} from '../src/engine/index.ts';
import {
  announcedPaceIds,
  createInterleagueNotice,
  createPaceNotices,
  withAnnouncedPace,
} from '../src/state/recordNotices.ts';
import {
  applyChampionship,
  applySkip,
  initialState,
  type RuntimeState,
} from '../src/state/runtime.ts';
import {
  PACE_MIN_TEAM_GAMES,
  buildCrownRace,
  buildSeasonPaceWatch,
  crownCategoriesText,
  paceText,
  seasonRecordBook,
} from '../src/state/recordPace.ts';

const bat = (overrides: Partial<BatterStats>): BatterStats => ({
  type: 'bat',
  name: '',
  g: 70,
  pa: 300,
  ab: 270,
  h: 75,
  s: 55,
  d: 12,
  t: 1,
  hr: 7,
  bb: 25,
  k: 50,
  rbi: 30,
  sb: 3,
  cs: 1,
  bnt: 1,
  sf: 2,
  r: 35,
  hbp: 2,
  gdp: 5,
  e: 2,
  ...overrides,
});

const pit = (overrides: Partial<PitcherStats>): PitcherStats => ({
  type: 'pit',
  name: '',
  g: 12,
  gs: 12,
  w: 5,
  l: 4,
  sv: 0,
  hld: 0,
  bs: 0,
  ip3: 240,
  h: 75,
  bb: 20,
  k: 70,
  er: 30,
  pc: 1300,
  r: 32,
  hbp: 2,
  hr: 7,
  bf: 340,
  ...overrides,
});

const season = (playerName: string, year: number, stats: PlayerStats) =>
  ({
    playerId: `legend-${playerName}`,
    playerName,
    year,
    teamKey: 'giants',
    stats,
  }) as PlayerSeasonRecord;

function standingsAt(games: number): Record<TeamKey, StandingRecord> {
  const standings = calcStandings([]);
  for (const record of Object.values(standings)) record.g = games;
  return standings;
}

const history: YearlyPlayerRecords = {
  '2024': [
    season('王 貞', 2024, bat({ hr: 50, ab: 520, h: 160, pa: 600 })),
    season('イチロ', 2024, bat({ h: 200, ab: 520, pa: 600 })),
    season('江夏 豊', 2024, pit({ k: 250, ip3: 600, er: 50 })),
  ],
  '2025': [season('張本 勲', 2025, bat({ h: 203, ab: 520, pa: 600 }))],
};

test('the record book holds the best completed season, rates among qualified seasons only', () => {
  const book = seasonRecordBook({
    ...history,
    '2023': [season('短期', 2023, bat({ h: 40, ab: 80, pa: 90 }))],
  });
  assert.deepEqual(book.hr, { value: 50, holderName: '王 貞', year: 2024 });
  assert.deepEqual(book.h, { value: 203, holderName: '張本 勲', year: 2025 });
  assert.equal(book.avg?.holderName, '張本 勲', 'a .500 in 90 plate appearances is no record');
});

test('pace: from 50 club games, counting stats at 90% of the record over 143 games', () => {
  const teams = initTeams();
  const [onPace, offPace, rate] = teams.giants.fielders;
  const leagueAccumulated: AccumulatedStats = {
    // 23 in 72 games: 45.7 → 46, against 50 × 0.9 = 45.
    [onPace!.id]: bat({ hr: 23 }),
    // 20 in 72 games: 40.
    [offPace!.id]: bat({ hr: 20 }),
    // .390 qualified (300 PA ≥ 3.1 × 72), within .010 of the .390 record.
    [rate!.id]: bat({ h: 117, ab: 300, pa: 330 }),
  };
  const source = { teams, standings: standingsAt(72), leagueAccumulated, yearlyStats: history };
  const entries = buildSeasonPaceWatch(source);
  const homeRuns = entries.filter((entry) => entry.metric === 'hr');
  assert.deepEqual(
    homeRuns.map((entry) => [entry.playerId, entry.paceText]),
    [[onPace!.id, '46本塁打']],
  );
  assert.equal(paceText(homeRuns[0]!), '23本塁打（ペース46本塁打）');
  assert.equal(homeRuns[0]?.record.holderName, '王 貞');
  const average = entries.find((entry) => entry.metric === 'avg');
  assert.equal(average?.playerId, rate!.id);
  assert.equal(average?.paceText, null);

  // Before 50 club games a pace is mostly April and May luck.
  assert.deepEqual(buildSeasonPaceWatch({ ...source, standings: standingsAt(49) }), []);
  assert.ok(buildSeasonPaceWatch({ ...source, standings: standingsAt(50) }).length > 0);
  // Unqualified: the same average in fewer plate appearances is not shown.
  const unqualified = buildSeasonPaceWatch({
    ...source,
    leagueAccumulated: { [rate!.id]: bat({ h: 39, ab: 100, pa: 110 }) },
  });
  assert.ok(!unqualified.some((entry) => entry.metric === 'avg'));
});

test('a pace notice is announced once per player, metric and year, for followed players', () => {
  const teams = initTeams();
  const own = teams.giants.fielders[0]!;
  const favorite = teams.hawks.fielders[0]!;
  const stranger = teams.tigers.fielders[0]!;
  const leagueAccumulated: AccumulatedStats = {
    [own.id]: bat({ hr: 23 }),
    [favorite.id]: bat({ hr: 24 }),
    [stranger.id]: bat({ hr: 25 }),
  };
  // Home runs only: the fixtures' other lines are on pace against the small history too.
  const after = buildSeasonPaceWatch({
    teams,
    standings: standingsAt(72),
    leagueAccumulated,
    yearlyStats: history,
  }).filter((entry) => entry.metric === 'hr');
  const first = createPaceNotices([], after, [], 2026, 'giants', [favorite.id], '2026-06-30');
  assert.deepEqual(
    first.map((notice) => notice.id).sort(),
    [`pace:2026:${favorite.id}:hr`, `pace:2026:${own.id}:hr`].sort(),
  );
  assert.match(first[0]!.title, /シーズン最多記録ペース/);
  // Still on pace at the next skip: nothing new.
  assert.deepEqual(createPaceNotices(after, after, first, 2026, 'giants', [favorite.id], 'x'), []);
  // Fell off and came back while the notice is still listed: still nothing.
  assert.deepEqual(createPaceNotices([], after, first, 2026, 'giants', [favorite.id], 'x'), []);
  // Dismissed, then off pace and back: the season's announced ids still hold it.
  const announced = withAnnouncedPace(undefined, 2026, first);
  assert.deepEqual(announced?.ids.sort(), first.map((notice) => notice.id).sort());
  const ids = announcedPaceIds(announced, 2026);
  assert.deepEqual(createPaceNotices([], after, [], 2026, 'giants', [favorite.id], 'x', ids), []);
  assert.equal(createPaceNotices([], after, [], 2026, 'giants', [favorite.id], 'x').length, 2);
  // Another season starts afresh; nothing new keeps the set as it was.
  assert.deepEqual(announcedPaceIds(announced, 2027), []);
  assert.equal(withAnnouncedPace(announced, 2026, []), announced);
});

test('a pace notice cleared from the list is not announced again by a later skip', () => {
  configureRandom(
    (() => {
      let seed = 9;
      return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    })(),
    () => Date.UTC(2026, 0, 1),
  );
  try {
    const teams = assignAllActiveRosters(initTeams());
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    // Far enough into the season that the club is past PACE_MIN_TEAM_GAMES after the skip.
    const cutoff = [...new Set(schedule.map((game) => game.date))].sort()[
      PACE_MIN_TEAM_GAMES + 15
    ]!;
    const played = schedule.map((game) =>
      game.date < cutoff ? { ...game, played: true, hs: 3, as: 2 } : game,
    );
    const slugger = teams.giants.fielders[0]!;
    // One club game short of a pace before the skip, so he reaches it on the skip.
    const short = (standings: Record<TeamKey, StandingRecord>) => ({
      ...standings,
      giants: { ...standings.giants, g: PACE_MIN_TEAM_GAMES - 1 },
    });
    const state: RuntimeState = {
      ...initialState,
      loading: false,
      screen: 'season',
      teams,
      playerTeam: 'giants',
      viewTeam: 'giants',
      lineup: recommendedLineup(teams.giants),
      season: { year: 2026, schedule: played },
      standings: short(calcStandings(played)),
      leagueAccumulated: { [slugger.id]: bat({ hr: 40 }) },
      yearlyStats: history,
    };
    const id = `pace:2026:${slugger.id}:hr`;
    const first = applySkip(state, 'next');
    assert.ok(first.notices.some((notice) => notice.id === id));
    assert.deepEqual(first.announcedPace?.year, 2026);
    assert.ok(first.announcedPace?.ids.includes(id));
    // The user clears the list, and the slugger is off and back on pace by the next skip.
    const next = (announcedPace: RuntimeState['announcedPace']) =>
      applySkip(
        { ...first, notices: [], standings: short(first.standings), announcedPace },
        'next',
      );
    assert.equal(
      next(first.announcedPace).notices.some((notice) => notice.id === id),
      false,
    );
    assert.equal(
      next(undefined).notices.some((notice) => notice.id === id),
      true,
      'without the saved ids the same skip announced it twice',
    );
  } finally {
    resetRandom();
  }
});

test('三冠王争い: leading two categories and top three in the third', () => {
  const teams = initTeams();
  const [leader, second, third] = teams.giants.fielders;
  const ace = teams.tigers.pitchers[0]!;
  const leagueAccumulated: AccumulatedStats = {
    [leader!.id]: bat({ h: 100, ab: 280, pa: 310, hr: 20, rbi: 50 }),
    [second!.id]: bat({ h: 80, ab: 280, pa: 310, hr: 15, rbi: 51 }),
    [third!.id]: bat({ h: 70, ab: 280, pa: 310, hr: 10, rbi: 40 }),
    [ace.id]: pit({ w: 9, k: 100, ip3: 240, er: 20 }),
  };
  const race = buildCrownRace({
    teams,
    standings: standingsAt(72),
    leagueAccumulated,
    yearlyStats: {},
  });
  const batting = race.filter((entry) => entry.crown === '三冠王');
  assert.deepEqual(
    batting.map((entry) => entry.playerId),
    [leader!.id],
  );
  assert.equal(crownCategoriesText(batting[0]!), '打率1位・本塁打1位・打点2位（1差）');
  assert.equal(race.find((entry) => entry.crown === '投手三冠')?.playerId, ace.id);
  assert.deepEqual(
    buildCrownRace({ teams, standings: standingsAt(20), leagueAccumulated, yearlyStats: {} }),
    [],
  );
});

test('a crown-race gap smaller than the shown digits reads 僅差, not 0.00差', () => {
  const teams = initTeams();
  const [ace, rival] = teams.tigers.pitchers;
  const race = buildCrownRace({
    teams,
    standings: standingsAt(72),
    leagueAccumulated: {
      // ERA 0.750 against 0.749: second by a thousandth.
      [ace!.id]: pit({ w: 10, k: 110, ip3: 432, er: 12 }),
      [rival!.id]: pit({ w: 4, k: 60, ip3: 649, er: 18 }),
    },
    yearlyStats: {},
  });
  assert.equal(crownCategoriesText(race[0]!), '勝利1位・防御率2位（僅差）・奪三振1位');
});

test('交流戦 is announced on the skip that plays its last game, once', () => {
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const interleague = schedule.filter((game) => game.isInterleague);
  assert.ok(interleague.length > 0);
  const lastId = interleague.at(-1)!.id;
  const play = (game: (typeof schedule)[number]) => ({
    ...game,
    played: true,
    hs:
      game.homeKey === 'hawks' || game.awayKey === 'hawks' ? (game.homeKey === 'hawks' ? 5 : 1) : 3,
    as:
      game.homeKey === 'hawks' || game.awayKey === 'hawks' ? (game.awayKey === 'hawks' ? 5 : 1) : 2,
  });
  const before = schedule.map((game) =>
    game.isInterleague && game.id !== lastId ? play(game) : game,
  );
  const after = before.map((game) => (game.id === lastId ? play(game) : game));
  const notice = createInterleagueNotice(before, after, 2026, 'giants', '2026-06-15');
  assert.equal(notice?.id, 'interleague:2026');
  assert.equal(notice?.title, '交流戦優勝は福岡ソフトバンクホークス');
  assert.match(notice?.body ?? '', /^ソフトバンクが18勝0敗0分で制しました。/);
  assert.equal(createInterleagueNotice(after, after, 2026, 'giants', '2026-06-20'), null);
  assert.equal(createInterleagueNotice(schedule, before, 2026, 'giants', '2026-06-10'), null);
});

let interleagueGameNumber = 0;
/** `count` finished 交流戦 games at `home`, each ending `homeScore`-`awayScore`. */
const interleagueGames = (
  home: TeamKey,
  away: TeamKey,
  count: number,
  homeScore = 3,
  awayScore = 1,
): ScheduleGame[] =>
  Array.from({ length: count }, () => ({
    id: `il-${(interleagueGameNumber += 1)}`,
    date: '2026-06-01',
    homeKey: home,
    awayKey: away,
    played: true,
    hs: homeScore,
    as: awayScore,
    seriesType: 'interleague' as const,
    isInterleague: true,
  }));

/** The same games with the last one still to play, for the skip that finishes 交流戦. */
const lastGameUnplayed = (games: ScheduleGame[]) =>
  games.map((game, index) => (index === games.length - 1 ? { ...game, played: false } : game));

/** 巨人 10-5-3 and ソフトバンク 12-6-0: both .667, so the club list's order must not decide. */
const tiedOnWinPct = (): ScheduleGame[] => [
  ...interleagueGames('hawks', 'tigers', 12),
  ...interleagueGames('dragons', 'hawks', 6),
  ...interleagueGames('carp', 'dragons', 10),
  ...interleagueGames('tigers', 'carp', 14),
  ...interleagueGames('giants', 'fighters', 10),
  ...interleagueGames('fighters', 'giants', 5),
  ...interleagueGames('giants', 'fighters', 3, 2, 2),
];

test('交流戦 on equal win percentage: more wins, then the games between them, then runs', () => {
  const byWins = tiedOnWinPct();
  const standings = calcInterleagueStandings(byWins);
  assert.equal(standings.hawks.rank, 1);
  assert.equal(standings.giants.rank, 2);
  assert.equal(standings.giants.gb, '0.5');
  const notice = (playerTeam: TeamKey) =>
    createInterleagueNotice(lastGameUnplayed(byWins), byWins, 2026, playerTeam, '2026-06-20');
  assert.equal(notice('hawks')?.title, 'ソフトバンク 交流戦優勝！');
  assert.equal(
    notice('hawks')?.body,
    '12勝6敗0分で12球団の頂点に立ちました。勝率で並んだ巨人を勝利数で上回りました。',
  );
  assert.equal(notice('giants')?.title, '交流戦優勝は福岡ソフトバンクホークス');
  assert.equal(
    notice('giants')?.body,
    'ソフトバンクが12勝6敗0分で制しました。巨人は勝率で並びましたが、勝利数で及ばず2位（10勝5敗3分）。',
  );
  assert.equal(
    notice('tigers')?.body,
    'ソフトバンクが12勝6敗0分で制しました。勝率で並んだ巨人を勝利数で上回りました。阪神は3位（14勝12敗0分）。',
  );

  // Identical records: 巨人 took two of three from ソフトバンク.
  const byHeadToHead = [
    ...interleagueGames('giants', 'hawks', 2),
    ...interleagueGames('hawks', 'giants', 1),
    ...interleagueGames('giants', 'lions', 10),
    ...interleagueGames('lions', 'giants', 5),
    ...interleagueGames('hawks', 'carp', 11),
    ...interleagueGames('carp', 'hawks', 4),
  ];
  const headToHead = rankInterleague(byHeadToHead);
  assert.deepEqual([headToHead.standings.giants.rank, headToHead.standings.hawks.rank], [1, 2]);
  assert.equal(headToHead.tiebreak('giants', 'hawks'), 'headToHead');
  assert.match(
    createInterleagueNotice(lastGameUnplayed(byHeadToHead), byHeadToHead, 2026, 'hawks', 'x')
      ?.body ?? '',
    /ソフトバンクは勝率で並びましたが、直接対戦の成績で及ばず2位（12勝6敗0分）。$/,
  );

  // Two Central clubs never meet in 交流戦: the run differential decides, then the club order.
  const byRuns = [
    ...interleagueGames('giants', 'hawks', 12, 9, 1),
    ...interleagueGames('hawks', 'giants', 6),
    ...interleagueGames('tigers', 'lions', 12),
    ...interleagueGames('lions', 'tigers', 6),
  ];
  const runs = rankInterleague(byRuns);
  assert.equal(runs.standings.giants.rank, 1);
  assert.equal(runs.tiebreak('giants', 'tigers'), 'runDifferential');
  const even = rankInterleague([
    ...interleagueGames('tigers', 'lions', 12),
    ...interleagueGames('lions', 'tigers', 6),
    ...interleagueGames('giants', 'hawks', 12),
    ...interleagueGames('hawks', 'giants', 6),
  ]);
  assert.equal(even.standings.giants.rank, 1, 'the fixed club order, セ first');
  assert.equal(even.tiebreak('giants', 'tigers'), 'order');
  assert.equal(even.tiebreak('tigers', 'giants'), null);
  // The league standings still rank by win percentage alone (the draft reads them): 阪神
  // 12-6 tops 交流戦 on wins, while the pennant table keeps 巨人 10-5 first, as before.
  const sameLeague = [
    ...interleagueGames('tigers', 'hawks', 12),
    ...interleagueGames('hawks', 'tigers', 6),
    ...interleagueGames('giants', 'lions', 10),
    ...interleagueGames('lions', 'giants', 5),
  ];
  assert.equal(calcInterleagueStandings(sameLeague).tigers.rank, 1);
  const league = calcStandings(sameLeague);
  assert.deepEqual([league.giants.rank, league.tigers.rank], [1, 2]);
});

test('the champion record of the year keeps the 交流戦 winner the tie-break chose', () => {
  const teams = initTeams();
  const schedule = tiedOnWinPct();
  const state = applyChampionship(
    {
      ...initialState,
      loading: false,
      screen: 'postseason',
      teams,
      playerTeam: 'giants',
      viewTeam: 'giants',
      season: { year: 2026, schedule },
      standings: calcStandings(schedule),
    },
    'giants',
    'hawks',
  );
  assert.deepEqual(state.championHistory.at(-1)?.interleague, {
    champion: 'hawks',
    w: 12,
    l: 6,
    d: 0,
  });
});
