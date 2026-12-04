import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, PACIFIC } from '../src/data';
import {
  analyzeClubStrength,
  batterWar,
  buildHistoricalRanking,
  initTeams,
  displayOVR,
  fip,
  isolatedPower,
  kMinusBbPct,
  pitcherWar,
  playerCeilingOVR,
  seededRandom,
  statItems,
  uzr,
  withRandomSource,
  woba,
  wrcPlus,
} from '../src/engine';
import type {
  BatterStats,
  PitcherStats,
  PlayerSeasonRecord,
  TeamKey,
  YearlyPlayerRecords,
} from '../src/engine';
import { buildCollectionBadges, buildDreamNine } from '../src/state/collection';
import type { HistorySource } from '../src/state/history';

function makeBatterStats(overrides: Partial<BatterStats> = {}): BatterStats {
  return {
    type: 'bat',
    name: 'テスト野手',
    g: 143,
    pa: 600,
    ab: 520,
    h: 156,
    s: 100,
    d: 30,
    t: 2,
    hr: 24,
    bb: 68,
    hbp: 6,
    sf: 6,
    k: 95,
    rbi: 88,
    r: 82,
    sb: 14,
    cs: 4,
    bnt: 0,
    gdp: 9,
    e: 6,
    ...overrides,
  };
}

function makePitcherStats(overrides: Partial<PitcherStats> = {}): PitcherStats {
  return {
    type: 'pit',
    name: 'テスト投手',
    g: 26,
    gs: 26,
    w: 14,
    l: 5,
    sv: 0,
    hld: 0,
    bs: 0,
    cg: 2,
    sho: 1,
    qs: 20,
    ip3: 540, // 180.0 IP
    bf: 710,
    h: 138,
    hr: 11,
    bb: 36,
    hbp: 4,
    wp: 3,
    k: 185,
    r: 44,
    er: 40,
    pc: 2680,
    ...overrides,
  };
}

test('sabermetrics: wOBA, wRC+, ISO, UZR, and batter WAR respond accurately to offense, defense, and position', () => {
  const zero = makeBatterStats({
    g: 0,
    pa: 0,
    ab: 0,
    h: 0,
    s: 0,
    d: 0,
    t: 0,
    hr: 0,
    bb: 0,
    hbp: 0,
    sf: 0,
  });
  assert.equal(woba(zero), null);
  assert.equal(wrcPlus(zero), null);
  assert.equal(isolatedPower(zero), null);
  assert.equal(uzr(zero, { position: '遊撃手', params: { df: 80, arm: 80 } }), 0);
  assert.equal(batterWar(zero, { position: '遊撃手' }), 0);

  const star = makeBatterStats();
  const w = woba(star);
  const wrc = wrcPlus(star);
  const iso = isolatedPower(star);
  assert.ok(w !== null && w > 0.36 && w < 0.44, `unexpected wOBA ${w}`);
  assert.ok(wrc !== null && wrc > 125, `unexpected wRC+ ${wrc}`);
  assert.ok(iso !== null && Math.abs(iso - (30 + 4 + 72) / 520) < 1e-9);

  // Elite glove SS vs poor glove 1B with identical batting line
  const eliteSsUzr = uzr(star, { position: '遊撃手', params: { df: 84, arm: 82 }, aptitude: 100 });
  const poor1bUzr = uzr(
    { ...star, e: 14 },
    { position: '一塁手', params: { df: 35, arm: 40 }, aptitude: 100 },
  );
  assert.ok(eliteSsUzr > 8, `expected elite SS UZR > 8, got ${eliteSsUzr}`);
  assert.ok(poor1bUzr < -5, `expected poor 1B UZR < -5, got ${poor1bUzr}`);

  const ssWar = batterWar(star, { position: '遊撃手', params: { df: 84, arm: 82 }, aptitude: 100 });
  const dhWar = batterWar(star, { position: '一塁手', isDH: true });
  assert.ok(ssWar > dhWar + 2.5, `SS WAR (${ssWar}) should exceed DH WAR (${dhWar}) significantly`);

  const formatted = statItems(star, {
    position: '遊撃手',
    params: { df: 84, arm: 82 },
    aptitude: 100,
  });
  assert.ok(formatted.some((item) => item.label === 'WAR'));
  assert.ok(formatted.some((item) => item.label === 'UZR'));
  assert.ok(formatted.some((item) => item.label === 'wRC+'));
});

test('sabermetrics: FIP, K-BB%, and pitcher WAR distinguish aces from replacement arms', () => {
  const zero = makePitcherStats({ g: 0, gs: 0, ip3: 0, bf: 0, k: 0, bb: 0, hr: 0, r: 0, er: 0 });
  assert.equal(fip(zero), null);
  assert.equal(kMinusBbPct(zero), null);
  assert.equal(pitcherWar(zero), 0);

  const ace = makePitcherStats();
  const aceFip = fip(ace);
  const aceKbb = kMinusBbPct(ace);
  const aceWar = pitcherWar(ace);
  assert.ok(aceFip !== null && aceFip < 2.8, `expected ace FIP < 2.8, got ${aceFip}`);
  assert.ok(aceKbb !== null && aceKbb > 20, `expected ace K-BB% > 20, got ${aceKbb}`);
  assert.ok(aceWar >= 4.5, `expected ace WAR >= 4.5, got ${aceWar}`);

  const replacement = makePitcherStats({
    ip3: 360,
    bf: 530,
    h: 145,
    hr: 22,
    bb: 52,
    k: 78,
    r: 68,
    er: 64,
  });
  const repWar = pitcherWar(replacement);
  assert.ok(aceWar > repWar + 3.5, `ace WAR (${aceWar}) should beat replacement (${repWar})`);
});

test('historicalRankings: ranks batterWar, uzr, wrcPlus, pitcherWar, and ascending fip across season and career', () => {
  const rec = (
    playerId: string,
    year: number,
    teamKey: TeamKey,
    stats: BatterStats | PitcherStats,
    position?: BatterStats extends typeof stats ? '遊撃手' | '一塁手' : undefined,
    df = 75,
  ): PlayerSeasonRecord => ({
    playerId,
    playerName: stats.name,
    year,
    age: 26,
    teamKey,
    teamName: teamKey,
    teamAbbreviation: teamKey,
    isPitcher: stats.type === 'pit',
    position,
    ovr: 80,
    params: { stam: 70, df, arm: df },
    stats,
  });

  const yearly: YearlyPlayerRecords = {
    '2026': [
      rec('ss1', 2026, 'giants', makeBatterStats({ name: '名手遊撃', hr: 22, e: 4 }), '遊撃手', 85),
      rec(
        '1b1',
        2026,
        'tigers',
        makeBatterStats({ name: '鈍足一塁', hr: 22, e: 12 }),
        '一塁手',
        38,
      ),
      rec('p1', 2026, 'giants', makePitcherStats({ name: '奪三振王', k: 210, bb: 25, hr: 8 })),
      rec(
        'p2',
        2026,
        'tigers',
        makePitcherStats({ name: '打たせて取る', k: 95, bb: 55, hr: 20, r: 62, er: 58 }),
      ),
    ],
    '2027': [
      rec('ss1', 2027, 'giants', makeBatterStats({ name: '名手遊撃', hr: 25, e: 5 }), '遊撃手', 84),
      rec('p1', 2027, 'giants', makePitcherStats({ name: '奪三振王', k: 195, bb: 30, hr: 10 })),
    ],
  };

  const seasonWar = buildHistoricalRanking(yearly, { scope: 'season', metric: 'batterWar' });
  assert.equal(seasonWar[0]?.playerId, 'ss1');
  assert.ok((seasonWar[0]?.value ?? 0) > (seasonWar[1]?.value ?? 0));

  const careerUzr = buildHistoricalRanking(yearly, { scope: 'career', metric: 'uzr' });
  assert.equal(careerUzr[0]?.playerId, 'ss1');
  assert.ok((careerUzr[0]?.value ?? 0) > 15);

  const seasonFip = buildHistoricalRanking(yearly, { scope: 'season', metric: 'fip' });
  assert.equal(seasonFip[0]?.playerId, 'p1');
  assert.ok((seasonFip[0]?.value ?? 99) < (seasonFip.at(-1)?.value ?? 0));

  const careerPWar = buildHistoricalRanking(yearly, { scope: 'career', metric: 'pitcherWar' });
  assert.equal(careerPWar[0]?.playerId, 'p1');
  assert.ok((careerPWar[0]?.value ?? 0) >= 9);
});

test('teamAnalysis: evaluates all 12 clubs with valid ranks, 6 pillars, 11 positional slots, and ceiling OVR >= current OVR', () => {
  const teams = withRandomSource(seededRandom(20260401), () => initTeams());
  const allKeys: TeamKey[] = [...CENTRAL, ...PACIFIC];
  const overallRanks = new Set<number>();

  for (const key of allKeys) {
    const report = analyzeClubStrength(teams, key, {});
    assert.ok(report.overallRank >= 1 && report.overallRank <= 12);
    overallRanks.add(report.overallRank);
    assert.equal(report.pillars.length, 6);
    assert.equal(report.slots.length, 11);
    assert.ok(report.reinforcements.length >= 1);

    for (const player of [...teams[key].fielders, ...teams[key].pitchers]) {
      const current = displayOVR(player, player.isP ? undefined : player.pos);
      const ceiling = playerCeilingOVR(player);
      assert.ok(
        ceiling >= current,
        `expected ceiling OVR (${ceiling}) >= current displayOVR (${current}) for ${player.name}`,
      );
    }
  }
  assert.equal(overallRanks.size, 12);
});

test('teamAnalysis: slot ranks stay within 12 clubs and grades never contradict a low rank', () => {
  const teams = withRandomSource(seededRandom(20260403), () => initTeams());
  const allKeys: TeamKey[] = [...CENTRAL, ...PACIFIC];
  for (const key of allKeys) {
    const report = analyzeClubStrength(teams, key, {});
    for (const slot of report.slots) {
      assert.ok(
        slot.leagueRank >= 1 && slot.leagueRank <= 12,
        `${key} ${slot.label} rank ${slot.leagueRank}`,
      );
      if (slot.leagueRank >= 9) assert.notEqual(slot.grade, 'S', `${key} ${slot.label}`);
      if (slot.leagueRank >= 11) assert.ok(['C', 'D'].includes(slot.grade), `${key} ${slot.label}`);
    }
    for (const pillar of report.pillars) {
      assert.ok(pillar.rank >= 1 && pillar.rank <= 12);
      if (pillar.rank >= 9) assert.notEqual(pillar.grade, 'S', `${key} ${pillar.label}`);
    }
  }
  // Each slot's ranks across the league are a permutation-like set that starts at 1.
  for (const slotIndex of [0, 5, 10]) {
    const ranks = allKeys.map(
      (key) => analyzeClubStrength(teams, key, {}).slots[slotIndex].leagueRank,
    );
    assert.ok(ranks.includes(1));
    assert.ok(Math.max(...ranks) <= 12);
  }
});

test('collection: starts cleanly at 0 unlocked badges for new career and unlocks badges & Dream Nine from records', () => {
  const teams = withRandomSource(seededRandom(20260402), () => initTeams());
  const emptySource: HistorySource = {
    teams,
    retiredPlayers: [],
    overseasPlayers: [],
    leagueCareerAccumulated: {},
    yearlyStats: {},
    championHistory: [
      // Pre-2026 history should NOT unlock user career badges when startYear = 2026
      { year: 2024, champion: 'giants' },
    ],
    awardHistory: [],
    honorHistory: [],
    narrativeEvents: [],
  };

  const initialBadges = buildCollectionBadges({
    playerTeam: 'giants',
    currentYear: 2026,
    startYear: 2026,
    teams,
    retiredPlayers: [],
    overseasPlayers: [],
    currentAccumulated: {},
    leagueCareerAccumulated: {},
    yearlyStats: {},
    championHistory: emptySource.championHistory,
    awardHistory: [],
    honorHistory: [],
    achievementHistory: [],
    historySource: emptySource,
  });

  // 24 achievement badges and the 8 challenge badges (挑戦・縛りの実績).
  assert.equal(initialBadges.length, 32);
  assert.equal(initialBadges.filter((b) => b.category === 'challenge').length, 8);
  assert.equal(initialBadges.filter((b) => b.unlocked).length, 0);

  // Now simulate championships, elite WAR/UZR season, and a no-hitter in 2026-2027
  const yearlyStats: YearlyPlayerRecords = {
    '2026': [
      {
        playerId: 'g-ss',
        playerName: '坂本テスト',
        year: 2026,
        age: 25,
        teamKey: 'giants',
        teamName: '読売ジャイアンツ',
        teamAbbreviation: '巨人',
        isPitcher: false,
        position: '遊撃手',
        ovr: 88,
        params: { stam: 60, df: 88, arm: 86 },
        stats: makeBatterStats({
          name: '坂本テスト',
          h: 178,
          ab: 510,
          s: 105,
          d: 35,
          t: 3,
          hr: 35,
          rbi: 108,
          sb: 32,
          e: 2,
        }),
      },
      {
        playerId: 'g-ace',
        playerName: '菅野テスト',
        year: 2026,
        age: 26,
        teamKey: 'giants',
        teamName: '読売ジャイアンツ',
        teamAbbreviation: '巨人',
        isPitcher: true,
        ovr: 90,
        params: { stam: 85 },
        stats: makePitcherStats({
          name: '菅野テスト',
          w: 18,
          k: 220,
          bb: 22,
          hr: 7,
          er: 28,
          r: 30,
          sho: 3,
        }),
      },
    ],
  };

  const richChampions = [
    { year: 2026, champion: 'giants' as TeamKey, record: { w: 92, l: 48, d: 3 } },
    { year: 2027, champion: 'giants' as TeamKey, record: { w: 88, l: 52, d: 3 } },
  ];

  const unlockedBadges = buildCollectionBadges({
    playerTeam: 'giants',
    currentYear: 2027,
    startYear: 2026,
    teams,
    retiredPlayers: [],
    overseasPlayers: [],
    currentAccumulated: {},
    leagueCareerAccumulated: {},
    yearlyStats,
    championHistory: richChampions,
    awardHistory: [],
    honorHistory: [],
    achievementHistory: [
      {
        id: 'feat-1',
        year: 2026,
        date: '5月12日',
        kind: 'feat',
        teamKey: 'giants',
        playerId: 'g-ace',
        playerName: '菅野テスト',
        metric: 'noHitter',
        metricLabel: 'ノーヒットノーラン',
        value: 1,
      },
    ],
    historySource: {
      ...emptySource,
      yearlyStats,
      championHistory: richChampions,
    },
  });

  const unlockedIds = new Set(unlockedBadges.filter((b) => b.unlocked).map((b) => b.id));
  assert.ok(unlockedIds.has('first-japan-series'));
  assert.ok(unlockedIds.has('back-to-back'));
  assert.ok(unlockedIds.has('ninety-wins'));
  assert.ok(unlockedIds.has('triple-three'));
  assert.ok(unlockedIds.has('war-8-monster'));
  assert.ok(unlockedIds.has('uzr-15-wizard'));
  assert.ok(unlockedIds.has('k-220-doctor'));
  assert.ok(unlockedIds.has('saves-40-guardian'));
  assert.ok(unlockedIds.has('no-hitter-feat'));

  const sparseDream = buildDreamNine(yearlyStats, teams, {}, 'giants', 2027);
  assert.equal(sparseDream.length, 2);
  assert.ok(sparseDream.some((m) => m.playerId === 'g-ss' && m.slotLabel === '遊撃手'));
  assert.ok(sparseDream.some((m) => m.playerId === 'g-ace'));

  const liveStats = Object.fromEntries(
    [...teams.giants.fielders, ...teams.giants.pitchers].map((p) => [
      p.id,
      p.isP
        ? makePitcherStats({
            name: p.name,
            gs: p.role === '先発' ? 24 : 0,
            sv: p.role === 'クローザー' ? 32 : 0,
          })
        : makeBatterStats({ name: p.name }),
    ]),
  );
  const fullDream = buildDreamNine(yearlyStats, teams, liveStats, 'giants', 2027);
  assert.ok(fullDream.length >= 11, `expected >= 11 Dream Nine slots, got ${fullDream.length}`);
  const uniqueIds = new Set(fullDream.map((m) => m.playerId));
  assert.equal(
    uniqueIds.size,
    fullDream.length,
    'Dream Nine should not duplicate the same player across slots',
  );
});
