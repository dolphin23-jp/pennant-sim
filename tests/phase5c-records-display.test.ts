import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL } from '../src/data/index.ts';
import {
  accumulateStatsInto,
  analyzeAllClubs,
  applyFirstCareerMarksToTeams,
  arsenalProfile,
  awardPlace,
  bestBreakingBall,
  calcStandings,
  configureRandom,
  countsAsServiceSeason,
  createFictionalLeagueHistory,
  displayOVR,
  displayPotentialOVR,
  fieldingGames,
  firstCareerMarkLabel,
  firstCareerMarkScope,
  generateDraftProspects,
  initTeams,
  isForeignPlayer,
  seededRandom,
  outPitchOf,
  priorTopTeamPlay,
  registeredYearOf,
  resetRandom,
  rookieEligible,
  scoutProspectForClub,
  selectSeasonHonors,
  simulateGame,
  type AccumulatedStats,
  type BatterStats,
  type FieldPosition,
  type Player,
  type StandingRecord,
  type TeamKey,
  type Teams,
  type YearlyPlayerRecords,
} from '../src/engine/index.ts';
import { describePitchArsenal } from '../src/components/widgets/pitchArsenal.ts';
import { buildProspectScoutReport } from '../src/presentation/prose/index.ts';
import { buildCollectionBadges } from '../src/state/collection.ts';
import type { HistorySource } from '../src/state/history.ts';
import { migrateChampionHistory } from '../src/state/save/migrate/history.ts';
import { box, batter } from './featFixtures.ts';

function seededTeams(seed: number): Teams {
  configureRandom(seededRandom(seed), () => Date.UTC(2026, 0, 1));
  try {
    return initTeams();
  } finally {
    resetRandom();
  }
}

let historyCache: ReturnType<typeof createFictionalLeagueHistory> | null = null;
/** One fictional history (2006-2025) for the tests that read it. */
function fictionalHistory() {
  historyCache ??= createFictionalLeagueHistory(seededTeams(5303), {
    endYear: 2025,
    seasons: 20,
    seed: 5303,
    legendsPerTeam: 2,
  });
  return historyCache;
}

const batting = (overrides: Partial<BatterStats> = {}): BatterStats => ({
  type: 'bat',
  name: '野手',
  g: 143,
  pa: 560,
  ab: 500,
  h: 135,
  s: 95,
  d: 25,
  t: 2,
  hr: 13,
  bb: 50,
  k: 90,
  rbi: 60,
  sb: 5,
  cs: 2,
  bnt: 2,
  sf: 4,
  r: 60,
  hbp: 4,
  gdp: 10,
  e: 5,
  ...overrides,
});

// ---------------------------------------------------------------------------------------
// 架空史: 日本シリーズ、在籍年数、入団年

test("the fictional history's Japan Series is always played by one club of each league", () => {
  const { championHistory } = fictionalHistory();
  assert.equal(championHistory.length, 20);
  for (const record of championHistory) {
    assert.ok(record.runnerUp, `${record.year} has a runner-up`);
    assert.notEqual(
      CENTRAL.includes(record.champion),
      CENTRAL.includes(record.runnerUp!),
      `${record.year}: ${record.champion} and ${record.runnerUp} are in the same league`,
    );
  }
});

test('a saved same-league Japan Series runner-up is dropped when the save is loaded', () => {
  const migrated = migrateChampionHistory([
    { year: 2023, champion: 'marines', runnerUp: 'eagles' },
    { year: 2022, champion: 'marines', runnerUp: 'giants' },
  ]);
  assert.equal(migrated[0]!.runnerUp, null);
  assert.equal(migrated[1]!.runnerUp, 'giants');
});

test('service years and the first season follow the fictional records', () => {
  const { teams, yearlyStats } = fictionalHistory();
  const served = new Map<string, number>();
  const seasons = new Map<string, number[]>();
  for (const records of Object.values(yearlyStats))
    for (const record of records) {
      seasons.set(record.playerId, [...(seasons.get(record.playerId) ?? []), record.year]);
      if (countsAsServiceSeason(record.stats))
        served.set(record.playerId, (served.get(record.playerId) ?? 0) + 1);
    }
  let checked = 0;
  for (const team of Object.values(teams))
    for (const player of [...team.fielders, ...team.pitchers]) {
      if (isForeignPlayer(player)) continue;
      checked += 1;
      const years = seasons.get(player.id) ?? [];
      // 一軍N年 is the seasons in his records that count: never more than the list shows.
      assert.equal(player.serviceYears, served.get(player.id) ?? 0, player.name);
      assert.ok((player.serviceYears ?? 0) <= years.length);
      assert.ok(player.registeredYear != null && player.registeredYear <= 2026, player.name);
      for (const year of years) assert.ok(year >= player.registeredYear!, player.name);
    }
  assert.ok(checked > 300);
});

// ---------------------------------------------------------------------------------------
// 新人王の資格

test('the Rookie of the Year follows NPB: five seasons, 60 PA / 30 IP before, no foreign or MLB players', () => {
  const teams = seededTeams(77);
  const base = teams.giants.fielders.find((player) => !isForeignPlayer(player))!;
  const domestic: Player = {
    ...base,
    registeredYear: 2024,
    mlbSeasons: undefined,
    note: undefined,
  };
  const prior = (pa: number) => new Map([[domestic.id, { pa, ip3: 0 }]]);

  assert.equal(rookieEligible(domestic, 2026, prior(60)), true);
  assert.equal(rookieEligible(domestic, 2026, prior(61)), false);
  assert.equal(rookieEligible({ ...domestic, registeredYear: 2022 }, 2026, prior(0)), true);
  assert.equal(rookieEligible({ ...domestic, registeredYear: 2021 }, 2026, prior(0)), false);
  assert.equal(rookieEligible({ ...domestic, mlbSeasons: 4 }, 2026, prior(0)), false);
  assert.equal(
    rookieEligible({ ...domestic, foreignProfile: { npbSeasons: 0 } as never }, 2026, prior(0)),
    false,
  );
  // A draftee in his first season is in his first season, whatever his age.
  const unregistered: Player = { ...domestic, age: 26, rookieSeason: true };
  delete unregistered.registeredYear;
  assert.equal(registeredYearOf(unregistered, 2026), 2026);
});

test("earlier seasons' play counts against the rookie limits, the fictional history's included", () => {
  const history: YearlyPlayerRecords = {
    '2024': [{ playerId: 'p1', year: 2024, stats: batting({ pa: 40 }) } as never],
    '2025': [{ playerId: 'p1', year: 2025, stats: batting({ pa: 30 }) } as never],
    '2026': [{ playerId: 'p1', year: 2026, stats: batting({ pa: 500 }) } as never],
  };
  assert.deepEqual(priorTopTeamPlay(history, 2026).get('p1'), { pa: 70, ip3: 0 });
});

// ---------------------------------------------------------------------------------------
// ゴールデングラブ・ベストナイン: 実際に守った位置

test('the award place is where he played at least half the games, not his registered position', () => {
  const teams = seededTeams(31);
  const firstBase: Player = { ...teams.giants.fielders[0]!, pos: '一塁手' };
  assert.equal(awardPlace(firstBase, batting({ g: 130, gSS: 120, g1B: 10 }), 143), '遊撃手');
  assert.equal(awardPlace(firstBase, batting({ g: 130, gLF: 40, gCF: 40 }), 143), '外野手');
  assert.equal(awardPlace(firstBase, batting({ g: 130, gDH: 110 }), 143), '指名打者');
  // Spread too thin: nowhere half the games.
  assert.equal(awardPlace(firstBase, batting({ g: 130, gSS: 50, g2B: 50, g3B: 30 }), 143), null);
  // Lines from before the games by position were kept fall back on the registration.
  assert.equal(awardPlace(firstBase, batting({ g: 130 }), 143), '一塁手');
});

test('a registered shortstop who played first base is not the Golden Glove shortstop', () => {
  const teams = seededTeams(41);
  const accumulated: AccumulatedStats = {};
  const shortstops: Player[] = [];
  for (const teamKey of CENTRAL)
    for (const player of teams[teamKey].fielders) {
      const position = player.pos as FieldPosition;
      const key = `g${{ 捕手: 'C', 一塁手: '1B', 二塁手: '2B', 三塁手: '3B', 遊撃手: 'SS', 左翼手: 'LF', 中堅手: 'CF', 右翼手: 'RF' }[position]}`;
      accumulated[player.id] = batting({ name: player.name, [key]: 143 });
      if (position === '遊撃手') shortstops.push(player);
    }
  // The best-fielding shortstop on paper spent the season at first base.
  const best = shortstops.reduce((top, player) =>
    (player.p.df ?? 0) > (top.p.df ?? 0) ? player : top,
  );
  best.p.df = 99;
  best.p.arm = 99;
  accumulated[best.id] = batting({ name: best.name, g1B: 143 });
  const standings: Record<TeamKey, StandingRecord> = calcStandings([]);
  for (const record of Object.values(standings)) record.g = 143;
  const honors = selectSeasonHonors(2026, teams, accumulated, standings);
  const gloves = honors.filter(
    (honor) => honor.honorId === 'goldenGlove' && honor.league === 'central',
  );
  const atShort = gloves.find((honor) => honor.position === '遊撃手');
  assert.ok(atShort, 'a central shortstop wins');
  assert.notEqual(atShort.playerId, best.id);
  for (const glove of gloves.filter((honor) => honor.playerId === best.id))
    assert.equal(glove.position, '一塁手');
});

test('games by position are counted for every starter of both sides', () => {
  configureRandom(seededRandom(4401), () => Date.UTC(2026, 3, 1));
  try {
    const teams = initTeams();
    const game = simulateGame('giants', 'hawks', teams, null, null, 0, 0);
    const stats: AccumulatedStats = {};
    accumulateStatsInto(game, stats);
    for (const side of ['home', 'away'] as const) {
      const starters = game.startingLineups?.[side] ?? [];
      assert.ok(starters.length >= 9);
      for (const starter of starters) {
        const line = stats[starter.id] as BatterStats;
        if (starter._isDH) assert.equal(line.gDH, 1, starter.name);
        else if (!starter.isP)
          assert.equal(
            fieldingGames(line, (starter._assignedPos ?? starter.pos) as FieldPosition),
            1,
            starter.name,
          );
      }
    }
  } finally {
    resetRandom();
  }
});

// ---------------------------------------------------------------------------------------
// コレクション・プロ初・12球団比較

test('the 90-win badge is dated by the first 90-win season, not the best one', () => {
  const teams = seededTeams(12);
  const review = (year: number, wins: number) => ({
    type: 'seasonReview' as const,
    id: `season-review:${year}:giants`,
    year,
    date: `${year}-10-01`,
    teamKey: 'giants' as TeamKey,
    rank: 2,
    wins,
    losses: 143 - wins,
    draws: 0,
    champion: false,
  });
  const source: HistorySource = {
    teams,
    retiredPlayers: [],
    overseasPlayers: [],
    leagueCareerAccumulated: {},
    yearlyStats: {},
    championHistory: [],
    awardHistory: [],
    honorHistory: [],
    narrativeEvents: { 2028: [review(2028, 91)], 2030: [review(2030, 96)] } as never,
  };
  const badges = buildCollectionBadges({
    playerTeam: 'giants',
    currentYear: 2031,
    startYear: 2026,
    teams,
    retiredPlayers: [],
    overseasPlayers: [],
    currentAccumulated: {},
    leagueCareerAccumulated: {},
    yearlyStats: {},
    championHistory: [],
    awardHistory: [],
    honorHistory: [],
    achievementHistory: [],
    historySource: source,
  });
  const ninety = badges.find((badge) => badge.id === 'ninety-wins')!;
  assert.equal(ninety.unlocked, true);
  assert.equal(ninety.unlockedYear, 2028);
});

test("a foreign player's first hit is 来日初, a player back from MLB's 日本復帰後初", () => {
  const teams = seededTeams(88);
  const domestic = teams.giants.fielders.find((player) => !isForeignPlayer(player))!;
  const foreign: Player = { ...domestic, id: 'f-1', foreignProfile: { npbSeasons: 0 } as never };
  const returnee: Player = { ...domestic, id: 'm-1', mlbSeasons: 6, note: 'メジャー帰り' };
  assert.equal(firstCareerMarkScope(domestic), 'pro');
  assert.equal(firstCareerMarkScope(foreign), 'npb');
  assert.equal(firstCareerMarkScope(returnee), 'return');
  assert.equal(firstCareerMarkLabel({ kind: 'firstHit' }), 'プロ初安打');
  assert.equal(firstCareerMarkLabel({ kind: 'firstHr', scope: 'npb' }), '来日初本塁打');
  assert.equal(firstCareerMarkLabel({ kind: 'firstWin', scope: 'return' }), '日本復帰後初勝利');

  const withPlayers: Teams = {
    ...teams,
    giants: { ...teams.giants, fielders: [...teams.giants.fielders, foreign, returnee] },
  };
  const game = box({
    batterLines: [
      batter({ playerId: foreign.id, name: foreign.name, h: 1, hr: 1 }),
      batter({ playerId: returnee.id, name: returnee.name, h: 1 }),
    ],
    pitcherLines: [],
  });
  const { newMarks } = applyFirstCareerMarksToTeams(withPlayers, [game], {});
  const foreignHit = newMarks.find(
    (mark) => mark.playerId === foreign.id && mark.mark.kind === 'firstHit',
  );
  const foreignHr = newMarks.find(
    (mark) => mark.playerId === foreign.id && mark.mark.kind === 'firstHr',
  );
  const returnHit = newMarks.find((mark) => mark.playerId === returnee.id);
  assert.equal(foreignHit?.mark.scope, 'npb');
  assert.match(foreignHit!.mark.detail, /来日初安打/);
  assert.match(foreignHr!.mark.detail, /来日第1号/);
  assert.equal(returnHit?.mark.scope, 'return');
  assert.match(returnHit!.mark.detail, /日本復帰後初安打/);
  assert.doesNotMatch(`${foreignHit!.mark.detail}${returnHit!.mark.detail}`, /プロ初/);
});

test('the 12-club comparison lists clubs in the order of the score it shows', () => {
  const rows = analyzeAllClubs(seededTeams(19));
  assert.equal(rows.length, 12);
  for (let index = 1; index < rows.length; index += 1) {
    assert.equal(rows[index]!.overallRank, index + 1);
    assert.ok(rows[index - 1]!.overallScore >= rows[index]!.overallScore);
  }
});

// ---------------------------------------------------------------------------------------
// 潜在の尺度、ドラフトの数値、決め球

test('潜在OVR is one measure: never below his OVR, and none for a player in decline', () => {
  const teams = seededTeams(23);
  const everyone = Object.values(teams).flatMap((team) => [...team.fielders, ...team.pitchers]);
  const young = everyone.find((player) => player.age <= 22)!;
  const potential = displayPotentialOVR(young);
  assert.ok(potential != null);
  assert.ok(potential >= displayOVR(young, young.isP ? undefined : young.pos));
  const veteran: Player = { ...young, age: 39, mat: '通常' };
  assert.equal(displayPotentialOVR(veteran), null);
});

test("the club's draft estimates have no ceiling, while CPU clubs read prospects as before", () => {
  configureRandom(seededRandom(6106), () => Date.UTC(2026, 9, 1));
  let prospect: Player;
  try {
    prospect = generateDraftProspects().find((player) => !player.isP)!;
  } finally {
    resetRandom();
  }
  const withCeiling = (rating: number): Player => ({
    ...prospect,
    pot: Object.fromEntries(Object.keys(prospect.pot).map((key) => [key, rating])) as Player['pot'],
  });
  const high = scoutProspectForClub(withCeiling(125), 'giants', 70, 2026);
  const higher = scoutProspectForClub(withCeiling(135), 'giants', 70, 2026);
  assert.ok(high.estimatedPotOvr > 105, `${high.estimatedPotOvr}`);
  assert.ok(higher.estimatedPotOvr > high.estimatedPotOvr);
  assert.ok(higher.potRange[1] > 108);
  assert.ok(high.potRange[0] <= high.estimatedPotOvr && high.estimatedPotOvr <= high.potRange[1]);
  // The CPU's draft score reads both the old way (ceiling at 105): no change in who it takes.
  assert.equal(high.perceivedDraftScore, higher.perceivedDraftScore);

  // The scout report quotes the same estimates the prospect card shows.
  const report = buildProspectScoutReport(withCeiling(125), high);
  assert.ok(
    report.projectionLine.includes(`推定潜在 ${high.estimatedPotOvr}`),
    report.projectionLine,
  );
  assert.doesNotMatch(report.projectionLine, /将来上限目安/);
});

test('the 決め球 is the breaking ball with the most stuff everywhere: the card, the K rating and the call', () => {
  const teams = seededTeams(52);
  const base = teams.giants.pitchers[0]!;
  const pitcher: Player = {
    ...base,
    p: {
      ...base.p,
      pitches: [
        { type: '直球', brk: 0, shr: 80, ctl: 60 },
        { type: 'フォーク', brk: 85, shr: 60, ctl: 55 },
        { type: 'スライダー', brk: 40, shr: 72, ctl: 60 },
      ] as never,
    },
  };
  // Since 7a the stuff is キレ and 変化量 together: the big-breaking fork beats the sharper
  // but flatter slider.
  assert.equal(outPitchOf(pitcher.p.pitches)?.type, 'フォーク');
  const arsenal = arsenalProfile(pitcher.p);
  assert.equal(bestBreakingBall(pitcher.p), arsenal.breakingStuff);
  const thrown = arsenal.usage.filter((entry) => entry.pitch.type !== '直球');
  assert.equal(
    thrown.reduce((most, entry) => (entry.share > most.share ? entry : most)).pitch.type,
    'フォーク',
  );
  const marked = describePitchArsenal(pitcher).entries.filter((entry) => entry.isOutPitch);
  assert.deepEqual(
    marked.map((entry) => entry.type),
    ['フォーク'],
  );
});
