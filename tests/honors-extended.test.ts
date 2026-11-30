import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calcStandings,
  completeGamesByPitcher,
  generateSchedule,
  initTeams,
  POSTSEASON_HONOR_IDS,
  sawamuraCriteriaMet,
  selectCrowns,
  selectPostseasonHonors,
  selectSawamura,
  selectSeasonHonors,
  selectSeriesMvp,
  bestLineup,
  type AccumulatedStats,
  type BatterStats,
  type PitcherStats,
  type StandingRecord,
  type TeamKey,
} from '../src/engine/index.ts';
import { buildHallOfFame } from '../src/state/history.ts';
import {
  applyChampionship,
  applyOffseasonCompletion,
  initialState,
  type RuntimeState,
} from '../src/state/runtime.ts';
import { buildYearReview } from '../src/state/yearReview.ts';
import { batter, box, pitcher } from './featFixtures.ts';

const batting = (name: string, overrides: Partial<BatterStats> = {}): BatterStats => ({
  type: 'bat',
  name,
  g: 140,
  pa: 600,
  ab: 530,
  h: 150,
  s: 110,
  d: 25,
  t: 2,
  hr: 13,
  bb: 55,
  k: 90,
  rbi: 60,
  sb: 5,
  cs: 2,
  bnt: 2,
  sf: 4,
  r: 70,
  hbp: 4,
  gdp: 10,
  e: 5,
  ...overrides,
});

const pitching = (name: string, overrides: Partial<PitcherStats> = {}): PitcherStats => ({
  type: 'pit',
  name,
  g: 24,
  gs: 24,
  w: 9,
  l: 8,
  sv: 0,
  hld: 0,
  bs: 0,
  ip3: 480,
  h: 150,
  bb: 40,
  k: 130,
  er: 60,
  pc: 2500,
  r: 65,
  hbp: 5,
  hr: 14,
  bf: 680,
  ...overrides,
});

function fullSeasonStandings(): Record<TeamKey, StandingRecord> {
  const standings = calcStandings([]);
  for (const record of Object.values(standings)) record.g = 143;
  return standings;
}

test('三冠王 and 投手三冠 go to one player holding all three titles of his league', () => {
  const teams = initTeams();
  const slugger = teams.giants.fielders[0]!;
  const rival = teams.tigers.fielders[0]!;
  const ace = teams.hawks.pitchers[0]!;
  const accumulated: AccumulatedStats = {
    [slugger.id]: batting(slugger.name, { h: 180, ab: 520, hr: 45, rbi: 120 }),
    [rival.id]: batting(rival.name, { h: 170, ab: 520, hr: 40, rbi: 121 }),
    [ace.id]: pitching(ace.name, { w: 16, l: 4, er: 30, k: 210, ip3: 540 }),
  };
  const standings = fullSeasonStandings();
  assert.deepEqual(
    selectCrowns(2026, teams, accumulated, standings),
    [
      {
        year: 2026,
        league: 'pacific',
        honorId: 'pitchingTripleCrown',
        playerId: ace.id,
        playerName: ace.name,
        teamKey: 'hawks',
        summary: '16勝 防御率1.50 210奪三振',
      },
    ],
    'one RBI short of the crown is no crown',
  );

  accumulated[rival.id] = batting(rival.name, { h: 170, ab: 520, hr: 40, rbi: 100 });
  const crowns = selectCrowns(2026, teams, accumulated, standings);
  assert.equal(crowns.find((honor) => honor.honorId === 'tripleCrown')?.playerId, slugger.id);
  assert.equal(
    crowns.find((honor) => honor.honorId === 'tripleCrown')?.summary,
    '.346 45本 120打点',
  );
});

test('沢村賞 counts the criteria met, and goes to nobody when no starter meets enough', () => {
  const teams = initTeams();
  const ace = teams.giants.pitchers[0]!;
  const good = teams.hawks.pitchers[0]!;
  // 14-4, 2.00, 180 K, 180 innings: five criteria, six with three complete games.
  const aceLine = pitching(ace.name, { w: 14, l: 4, k: 180, ip3: 540, er: 40 });
  // 11-7, 2.38, 175 K: two criteria (170 K, ERA).
  const goodLine = pitching(good.name, { w: 11, l: 7, k: 175, ip3: 510, er: 45 });
  assert.equal(sawamuraCriteriaMet(aceLine), 5);
  assert.equal(sawamuraCriteriaMet(aceLine, 3), 6);
  assert.equal(sawamuraCriteriaMet(goodLine), 2);

  const winner = selectSawamura(
    2026,
    teams,
    { [ace.id]: aceLine, [good.id]: goodLine },
    { [ace.id]: 3 },
  );
  assert.equal(winner?.playerId, ace.id);
  assert.equal(winner?.honorId, 'sawamura');
  assert.equal(winner?.summary, '14勝4敗 防御率2.00 180奪三振（基準6項目中6項目）');

  assert.equal(selectSawamura(2026, teams, { [good.id]: goodLine }), null, '該当者なし');
  // A reliever cannot win it, however good.
  assert.equal(selectSawamura(2026, teams, { [ace.id]: { ...aceLine, gs: 0, g: 60 } }), null);
  // selectSeasonHonors carries it with the rest.
  const honors = selectSeasonHonors(2026, teams, { [ace.id]: aceLine }, fullSeasonStandings());
  assert.ok(honors.some((honor) => honor.honorId === 'sawamura'));
});

test('complete games are counted from the box scores: the whole game, nobody else pitching', () => {
  const counts = completeGamesByPitcher(
    [
      box(),
      box({
        gameId: 'g2',
        pitcherLines: [
          pitcher({ ip3: 27, h: 6 }),
          pitcher({ playerId: 'r', role: 'relief', appearanceOrder: 2, ip3: 3 }),
        ],
      }),
      // A road starter who goes the distance in an eight-inning loss has a complete game.
      box({
        gameId: 'g4',
        homeKey: 'tigers',
        awayKey: 'giants',
        homeScore: 2,
        awayScore: 1,
        shutoutTeam: null,
        pitcherLines: [pitcher({ ip3: 24, h: 7, decision: 'L' })],
      }),
      box({ gameId: 'postseason:2026-10-20:giants:hawks:1' }),
      box({ gameId: 'g3', seasonYear: 2025 }),
    ],
    2026,
  );
  // The default box's road starter (pit-9) pitched all eight innings of a loss: his too.
  assert.deepEqual(counts, { 'pit-1': 2, 'pit-9': 1 });
});

function seriesBoxes(): ReturnType<typeof box>[] {
  // CS First (tigers-carp), CS Final (giants-tigers, giants advance), Japan Series
  // (giants-hawks, giants win); the Pacific Final (hawks-lions).
  const game = (
    id: string,
    date: string,
    homeKey: TeamKey,
    awayKey: TeamKey,
    star: { team: TeamKey; id: string; name: string; hr: number },
  ) =>
    box({
      gameId: id,
      date,
      homeKey,
      awayKey,
      batterLines: [
        batter({
          playerId: star.id,
          name: star.name,
          teamKey: star.team,
          h: 2,
          hr: star.hr,
          rbi: 3,
        }),
        batter({ playerId: `${star.team}-other`, name: '控え', teamKey: star.team, h: 1 }),
      ],
      pitcherLines: [
        // Six innings, three strikeouts, three earned runs: a start nobody remembers.
        pitcher({
          playerId: `${homeKey}-sp`,
          name: '先発',
          teamKey: homeKey,
          ip3: 18,
          h: 6,
          k: 3,
          er: 3,
          decision: null,
        }),
        pitcher({
          playerId: `${awayKey}-sp`,
          name: '先発',
          teamKey: awayKey,
          ip3: 18,
          h: 6,
          k: 3,
          er: 3,
          decision: null,
        }),
      ],
    });
  return [
    game('postseason:2026-10-10:tigers:carp:1', '2026-10-10', 'tigers', 'carp', {
      team: 'tigers',
      id: 'first-star',
      name: '一次の星',
      hr: 2,
    }),
    game('postseason:2026-10-14:giants:tigers:1', '2026-10-14', 'giants', 'tigers', {
      team: 'giants',
      id: 'cs-star',
      name: '岡本 和',
      hr: 2,
    }),
    game('postseason:2026-10-14:giants:tigers:2', '2026-10-15', 'tigers', 'giants', {
      team: 'giants',
      id: 'cs-star',
      name: '岡本 和',
      hr: 1,
    }),
    game('postseason:2026-10-14:hawks:lions:1', '2026-10-14', 'hawks', 'lions', {
      team: 'hawks',
      id: 'pa-star',
      name: '柳田 悠',
      hr: 2,
    }),
    game('postseason:2026-10-21:giants:hawks:1', '2026-10-21', 'giants', 'hawks', {
      team: 'giants',
      id: 'js-star',
      name: '坂本 勇',
      hr: 3,
    }),
    game('postseason:2026-10-21:giants:hawks:2', '2026-10-22', 'hawks', 'giants', {
      team: 'hawks',
      id: 'loser-star',
      name: '敗者',
      hr: 4,
    }),
  ];
}

test('series MVPs come from the series winner: the champion and each Final Stage winner', () => {
  const honors = selectPostseasonHonors(2026, seriesBoxes(), 'giants', 'hawks');
  assert.deepEqual(
    honors.map((honor) => [honor.honorId, honor.league, honor.playerId, honor.teamKey]),
    [
      ['climaxMvp', 'central', 'cs-star', 'giants'],
      ['climaxMvp', 'pacific', 'pa-star', 'hawks'],
      ['japanSeriesMvp', 'central', 'js-star', 'giants'],
    ],
  );
  assert.equal(honors[2]?.summary, '1試合 打率.500 3本 3打点');
  // The display line chooses the same player from the same boxes.
  const japanSeries = seriesBoxes().filter((game) => game.gameId.includes(':2026-10-21:'));
  assert.equal(selectSeriesMvp(japanSeries, 'giants')?.playerId, 'js-star');
});

function seasonState(): RuntimeState {
  const teams = initTeams();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
    ...game,
    played: true,
    hs: 3,
    as: game.isInterleague && game.homeKey === 'hawks' ? 1 : 2,
  }));
  return {
    ...initialState,
    worldId: 'honors-test',
    loading: false,
    screen: 'postseason',
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    lineup: bestLineup(teams.giants),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
  };
}

test('a series MVP recorded with the championship survives the close of the year', () => {
  const boxes = Object.fromEntries(seriesBoxes().map((game) => [game.gameId, game]));
  const start = seasonState();
  // A stale regular-season MVP for the year is replaced; the series MVPs must stay.
  const withStale = {
    ...start,
    honorHistory: [
      {
        year: 2026,
        league: 'central' as const,
        honorId: 'mvp' as const,
        playerId: 'stale',
        playerName: '古い記録',
        teamKey: 'giants' as const,
        summary: '',
      },
    ],
  };
  const champion = applyChampionship(withStale, 'giants', 'hawks', [], boxes);
  const seriesHonors = champion.honorHistory.filter((honor) =>
    POSTSEASON_HONOR_IDS.includes(honor.honorId),
  );
  assert.equal(seriesHonors.length, 3);
  assert.ok(
    champion.notices.some((notice) => notice.title.startsWith('【日本シリーズMVP】巨人 坂本 勇')),
  );
  assert.equal(champion.championHistory.at(-1)?.interleague?.champion !== undefined, true);

  const closed = applyOffseasonCompletion(champion, champion.teams!);
  assert.equal(closed.season.year, 2027);
  const kept = closed.honorHistory.filter(
    (honor) => honor.year === 2026 && POSTSEASON_HONOR_IDS.includes(honor.honorId),
  );
  assert.deepEqual(
    kept.map((honor) => [honor.honorId, honor.playerId]),
    [
      ['climaxMvp', 'cs-star'],
      ['climaxMvp', 'pa-star'],
      ['japanSeriesMvp', 'js-star'],
    ],
  );
  assert.ok(!closed.honorHistory.some((honor) => honor.playerId === 'stale'));
  // Nobody pitched, so nobody met the 沢村賞 criteria.
  assert.deepEqual(closed.championHistory.find((record) => record.year === 2026)?.vacantHonors, [
    'sawamura',
  ]);
  assert.ok(closed.notices.some((notice) => notice.title === '沢村賞は該当者なし'));

  const review = buildYearReview(
    {
      championHistory: closed.championHistory,
      awardHistory: closed.awardHistory,
      honorHistory: closed.honorHistory,
      achievementHistory: closed.achievementHistory,
      narrativeEvents: closed.narrativeEvents,
      yearlyStats: closed.yearlyStats,
      leagueCareerAccumulated: closed.leagueCareerAccumulated,
    },
    2026,
  );
  assert.equal(review.japanSeriesMvp?.playerId, 'js-star');
  assert.ok(!review.honors.some((honor) => honor.honorId === 'japanSeriesMvp'));
  assert.deepEqual(review.vacantHonors, ['sawamura']);
  assert.equal(review.interleague?.champion, closed.championHistory.at(-1)?.interleague?.champion);
});

test('a crown is a Hall of Fame career on its own; one 沢村賞 is a reason, not a ticket', () => {
  const teams = initTeams();
  const slugger = { ...teams.giants.fielders[0]!, id: 'retired-slugger' };
  const ace = { ...teams.giants.pitchers[0]!, id: 'retired-ace' };
  const honor = (playerId: string, honorId: 'tripleCrown' | 'sawamura', year: number) => ({
    year,
    league: 'central' as const,
    honorId,
    playerId,
    playerName: playerId,
    teamKey: 'giants' as const,
    summary: '',
  });
  const hall = buildHallOfFame({
    teams,
    retiredPlayers: [slugger, ace],
    overseasPlayers: [],
    leagueCareerAccumulated: {
      [slugger.id]: batting(slugger.name, { h: 900, hr: 120 }),
      [ace.id]: pitching(ace.name, { w: 60 }),
    },
    yearlyStats: {},
    championHistory: [],
    awardHistory: [],
    honorHistory: [honor(slugger.id, 'tripleCrown', 2030), honor(ace.id, 'sawamura', 2031)],
    narrativeEvents: {},
  });
  assert.deepEqual(
    hall.map((entry) => [entry.playerId, entry.reasons]),
    [['retired-slugger', ['三冠王1回']]],
  );
});
