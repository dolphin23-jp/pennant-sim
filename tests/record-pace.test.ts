import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calcStandings,
  generateSchedule,
  initTeams,
  type AccumulatedStats,
  type BatterStats,
  type PitcherStats,
  type PlayerSeasonRecord,
  type PlayerStats,
  type StandingRecord,
  type TeamKey,
  type YearlyPlayerRecords,
} from '../src/engine/index.ts';
import { createInterleagueNotice, createPaceNotices } from '../src/state/recordNotices.ts';
import {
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
  assert.match(notice?.body ?? '', /^SBが18勝0敗0分で制しました。/);
  assert.equal(createInterleagueNotice(after, after, 2026, 'giants', '2026-06-20'), null);
  assert.equal(createInterleagueNotice(schedule, before, 2026, 'giants', '2026-06-10'), null);
});
