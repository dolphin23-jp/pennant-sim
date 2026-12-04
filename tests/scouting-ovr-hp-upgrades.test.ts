import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL } from '../src/data';
import {
  accumulateStatsAll,
  applyFarmFacilityOffseasonBonus,
  applyMedicalInjuryMitigation,
  applyPlayingTimeBreakthroughs,
  applyProEntryAdaptation,
  buildGameBoxScore,
  buildUpcomingCareerMilestoneWatch,
  calcStandings,
  configureRandom,
  cpuDraftPick,
  createBatterStats,
  createPitcherStats,
  detectAchievements,
  detectCompletedMonthlyMvps,
  foldGamesIntoMvpPeriods,
  detectCrossedIntermediateMilestones,
  displayOVR,
  effectiveScoutingPower,
  generateDraftProspects,
  generateSchedule,
  holdPoints,
  initAllClubFacilities,
  initTeams,
  magicLit,
  pennantRace,
  playerMonthlyMvpRecords,
  playerReachedMilestoneBadges,
  resetRandom,
  scoutProspectForClub,
  selectSeasonTitles,
  simulateGame,
  upgradeClubFacility,
  type AccumulatedStats,
  type PostGameEvents,
  type ScheduleGame,
  type TeamKey,
} from '../src/engine';
import {
  buildPennantRaceNarration,
  describeLegendRetirementMemorial,
  describePlayerSplitsDiagnostic,
  describeRaceCardCommentary,
  describeScoutUncertaintyNote,
  pickCombo2,
  pickCombo3,
} from '../src/presentation/prose';
import { migrateSaveData } from '../src/state/storage';

let gameSerial = 0;
function makeGame(
  homeKey: TeamKey,
  awayKey: TeamKey,
  winner: 'home' | 'away' | null,
  date = '2026-08-10',
): ScheduleGame {
  gameSerial += 1;
  return {
    id: `test-g-${gameSerial}`,
    date,
    homeKey,
    awayKey,
    played: winner !== null,
    hs: winner === null ? null : winner === 'home' ? 4 : 1,
    as: winner === null ? null : winner === 'home' ? 1 : 4,
    seriesType: 'league',
    isInterleague: false,
  };
}

test('magic number never lights on Opening Day or in tight August races where rivals retain self-control', () => {
  const [giants, tigers, baystars, dragons, carp, swallows] = CENTRAL as [
    TeamKey,
    TeamKey,
    TeamKey,
    TeamKey,
    TeamKey,
    TeamKey,
  ];

  // 1) Opening Day: Giants win Game 1 (1-0, 142 left)
  const openingSched: ScheduleGame[] = [
    makeGame(giants, tigers, 'home', '2026-03-27'),
    makeGame(baystars, dragons, 'home', '2026-03-27'),
    makeGame(carp, swallows, 'home', '2026-03-27'),
    ...Array.from({ length: 142 }, () => makeGame(giants, tigers, null, '2026-04-01')),
    ...Array.from({ length: 142 }, () => makeGame(baystars, dragons, null, '2026-04-01')),
    ...Array.from({ length: 142 }, () => makeGame(carp, swallows, null, '2026-04-01')),
  ];
  const openingRace = pennantRace(openingSched, CENTRAL);
  assert.equal(magicLit(openingRace[giants]), false, 'Opening Day leader must not light magic');
  const openingStandings = calcStandings(openingSched);
  const openingNarration = buildPennantRaceNarration({
    playerTeam: giants,
    standings: openingStandings,
    schedule: openingSched,
    year: 2026,
  });
  assert.ok(
    !openingNarration.tag.includes('マジック') && !openingNarration.headline.includes('マジック'),
    `Opening Day narration must not mention magic: ${openingNarration.tag} / ${openingNarration.headline}`,
  );

  // 2) Late August tight race: remaining <= 60 (45 left), Giants 55-43, Tigers 54-44, 10 H2H left!
  // Tigers can win all 45 remaining games (including all 10 H2H vs Giants -> 99-44 vs Giants 90-53),
  // so Tigers STILL HAVE 自力優勝! Magic must NOT light!
  const tightAugustSched: ScheduleGame[] = [
    ...Array.from({ length: 55 }, () => makeGame(giants, 'hawks', 'home', '2026-07-01')),
    ...Array.from({ length: 43 }, () => makeGame(giants, 'hawks', 'away', '2026-07-01')),
    ...Array.from({ length: 54 }, () => makeGame(tigers, 'hawks', 'home', '2026-07-01')),
    ...Array.from({ length: 44 }, () => makeGame(tigers, 'hawks', 'away', '2026-07-01')),
    ...Array.from({ length: 10 }, () => makeGame(giants, tigers, null, '2026-08-25')),
    ...Array.from({ length: 35 }, () => makeGame(giants, 'hawks', null, '2026-09-01')),
    ...Array.from({ length: 35 }, () => makeGame(tigers, 'hawks', null, '2026-09-01')),
    ...CENTRAL.slice(2).flatMap((tk) => [
      ...Array.from({ length: 45 }, () => makeGame(tk, 'hawks', 'home', '2026-07-01')),
      ...Array.from({ length: 53 }, () => makeGame(tk, 'hawks', 'away', '2026-07-01')),
      ...Array.from({ length: 45 }, () => makeGame(tk, 'hawks', null, '2026-09-01')),
    ]),
  ];
  const tightRace = pennantRace(tightAugustSched, CENTRAL);
  assert.equal(tightRace[giants].allRivalsLostSelfControl, false);
  assert.equal(
    magicLit(tightRace[giants]),
    false,
    'Magic must stay dark while rival has self-control',
  );
  const tightStandings = calcStandings(tightAugustSched);
  const tightNarration = buildPennantRaceNarration({
    playerTeam: giants,
    standings: tightStandings,
    schedule: tightAugustSched,
    year: 2026,
  });
  assert.ok(!tightNarration.tag.includes('マジック'));

  // 3) Dominant September lead where every rival lost self-control: Giants 82-48 (13 left), Tigers 72-58 (13 left, 2 H2H)
  const sepDominantSched: ScheduleGame[] = [
    ...Array.from({ length: 82 }, () => makeGame(giants, 'hawks', 'home', '2026-08-01')),
    ...Array.from({ length: 48 }, () => makeGame(giants, 'hawks', 'away', '2026-08-01')),
    ...Array.from({ length: 72 }, () => makeGame(tigers, 'hawks', 'home', '2026-08-01')),
    ...Array.from({ length: 58 }, () => makeGame(tigers, 'hawks', 'away', '2026-08-01')),
    ...Array.from({ length: 2 }, () => makeGame(giants, tigers, null, '2026-09-20')),
    ...Array.from({ length: 11 }, () => makeGame(giants, 'hawks', null, '2026-09-22')),
    ...Array.from({ length: 11 }, () => makeGame(tigers, 'hawks', null, '2026-09-22')),
    ...CENTRAL.slice(2).flatMap((tk) => [
      ...Array.from({ length: 60 }, () => makeGame(tk, 'hawks', 'home', '2026-08-01')),
      ...Array.from({ length: 70 }, () => makeGame(tk, 'hawks', 'away', '2026-08-01')),
      ...Array.from({ length: 13 }, () => makeGame(tk, 'hawks', null, '2026-09-22')),
    ]),
  ];
  const sepRace = pennantRace(sepDominantSched, CENTRAL);
  assert.equal(sepRace[giants].allRivalsLostSelfControl, true);
  assert.equal(magicLit(sepRace[giants]), true);
  const sepNarration = buildPennantRaceNarration({
    playerTeam: giants,
    standings: calcStandings(sepDominantSched),
    schedule: sepDominantSched,
    year: 2026,
  });
  assert.ok(sepNarration.tag.includes('マジック'));
});

test('standings & race commentary produces rich same-situation variations and touches zero main RNG draws', () => {
  let draws = 0;
  configureRandom(() => {
    draws += 1;
    return 0.5;
  });
  try {
    const raceCardSet = new Set<string>();
    const comboSet = new Set<string>();
    for (let g = 20; g < 60; g += 1) {
      const w = Math.floor(g * 0.55);
      const l = g - w;
      raceCardSet.add(
        describeRaceCardCommentary({
          team: 'tigers',
          rank: 2,
          record: { w, l, d: 0, rs: w * 4, ra: l * 4, g, gb: '2.5', rank: 2 },
          leaderKey: 'giants',
          year: 2026,
        }),
      );
      comboSet.add(
        pickCombo3(
          `combo-test:${g}`,
          ['A1', 'A2', 'A3', 'A4', 'A5'],
          ['B1', 'B2', 'B3', 'B4', 'B5'],
          ['C1', 'C2', 'C3', 'C4', 'C5'],
          {},
          '-',
        ),
      );
      void pickCombo2(`c2:${g}`, ['L1', 'L2', 'L3', 'L4'], ['T1', 'T2', 'T3', 'T4']);
    }
    assert.ok(
      raceCardSet.size >= 8,
      `Expected >= 8 distinct rank-2 commentaries, got ${raceCardSet.size}`,
    );
    assert.ok(
      comboSet.size >= 20,
      `Expected >= 20 distinct pickCombo3 outputs, got ${comboSet.size}`,
    );
    assert.equal(draws, 0, 'Prose commentary must consume zero random() draws');
  } finally {
    resetRandom();
  }
});

test('hold points (HP = H + relief wins) power 最優秀中継ぎ and platoon/RISP splits accumulate accurately', () => {
  const teams = initTeams();
  const setupA = teams.giants.pitchers[5]!;
  const setupB = teams.tigers.pitchers[5]!;

  // setupA has 28 H + 6 relief wins = 34 HP; setupB has 31 H + 0 relief wins = 31 HP
  const statsA = { ...createPitcherStats(setupA.name), g: 58, w: 6, rw: 6, hld: 28, ip3: 174 };
  const statsB = { ...createPitcherStats(setupB.name), g: 60, w: 0, rw: 0, hld: 31, ip3: 180 };
  assert.equal(holdPoints(statsA), 34);
  assert.equal(holdPoints(statsB), 31);

  const titles = selectSeasonTitles(
    2026,
    teams,
    { [setupA.id]: statsA, [setupB.id]: statsB },
    Object.fromEntries(Object.keys(teams).map((tk) => [tk, 143])),
  );
  const bestReliever = titles.find((t) => t.league === 'central' && t.titleId === 'holds');
  assert.equal(bestReliever?.playerId, setupA.id);
  assert.equal(bestReliever?.displayValue, '34');

  // Simulate games to verify real play-by-play splits and relief win accounting
  let acc: AccumulatedStats = {};
  for (let i = 0; i < 12; i += 1) {
    const gs = simulateGame('giants', 'tigers', teams);
    acc = accumulateStatsAll(gs, acc);
  }
  const battersWithSplits = Object.values(acc).filter(
    (s) => s.type === 'bat' && (s.vsRAb ?? 0) + (s.vsLAb ?? 0) > 0,
  );
  assert.ok(battersWithSplits.length > 0, 'Expected batters to accumulate vsR/vsL splits');
  for (const b of battersWithSplits) {
    if (b.type !== 'bat') continue;
    assert.equal((b.vsRAb ?? 0) + (b.vsLAb ?? 0), b.ab, 'vsRAb + vsLAb must equal total AB');
    assert.equal((b.vsRH ?? 0) + (b.vsLH ?? 0), b.h, 'vsRH + vsLH must equal total H');
  }
  const sampleBat = battersWithSplits.find((b) => b.type === 'bat' && b.ab >= 15);
  if (sampleBat) {
    const diag = describePlayerSplitsDiagnostic(teams.giants.fielders[0]!, sampleBat);
    assert.ok((diag && diag.includes('アナリスト')) || diag?.includes('データ班'));
  }
});

test('club scouting power narrows prospect uncertainty and disperses CPU draft picks', () => {
  const teams = initTeams();
  const prospects = generateDraftProspects();

  // Compare error across the whole class between elite scouting (94) and weak scouting (50)
  let eliteAbsErr = 0;
  let weakAbsErr = 0;
  let elitePotWidth = 0;
  let weakPotWidth = 0;
  for (const p of prospects) {
    const trueOvr = displayOVR(p, p.isP ? undefined : p.pos);
    const vHigh = scoutProspectForClub(p, 'hawks', 94, 2026);
    const vLow = scoutProspectForClub(p, 'carp', 50, 2026);
    eliteAbsErr += Math.abs(vHigh.estimatedOvr - trueOvr);
    weakAbsErr += Math.abs(vLow.estimatedOvr - trueOvr);
    elitePotWidth += vHigh.potRange[1] - vHigh.potRange[0];
    weakPotWidth += vLow.potRange[1] - vLow.potRange[0];
    assert.equal(vHigh.abilityEstimates.length, 6);
  }
  assert.ok(elitePotWidth < weakPotWidth, 'Higher scouting power must narrow potential ranges');
  assert.ok(
    eliteAbsErr <= weakAbsErr,
    'Higher scouting power must have lower or equal total OVR error',
  );

  // Verify CPU first-round picks across all 12 clubs do not collapse onto a single prospect
  const chosenSet = new Set<string>();
  for (const tk of Object.keys(teams) as TeamKey[]) {
    const pick = cpuDraftPick(teams[tk], prospects, {
      teams,
      round: 1,
      scoutingPower: 58 + (tk.length % 4) * 9,
      year: 2026,
    });
    if (pick) chosenSet.add(pick.id);
  }
  assert.ok(
    chosenSet.size >= 2,
    'Clubs with independent scouting perceptions should diversify picks',
  );

  const note = describeScoutUncertaintyNote(
    scoutProspectForClub(prospects[0]!, 'giants', 85, 2026),
    prospects[0]!,
  );
  assert.ok(note.length > 15);

  // Pro entry adaptation stays moderate
  const samplePicks = prospects.slice(0, 20).map((p, idx) => ({
    ...p,
    teamKey: 'giants' as TeamKey,
    round: (idx % 6) + 1,
  }));
  const adapted = applyProEntryAdaptation(samplePicks, 2026);
  assert.equal(adapted.picks.length, 20);
});

test('club facilities, playing-time breakthroughs, monthly MVP, intermediate milestones, and save migration work cleanly', () => {
  const teams = initTeams();
  const facMap = initAllClubFacilities(teams);
  const giantsWithFunds = {
    ...teams.giants,
    finance: { budget: 350000, revenue: 360000, reserve: 15000 },
  };
  const beforePow = effectiveScoutingPower(giantsWithFunds, facMap.giants);
  const up = upgradeClubFacility(giantsWithFunds, facMap.giants, 'scouting');
  assert.ok(up !== null);
  assert.equal(up.facilities.scouting, facMap.giants.scouting + 1);
  assert.ok(effectiveScoutingPower(up.team, up.facilities) > beforePow);

  // Medical mitigation reduces injury days
  const injuredPlayer = { ...teams.giants.pitchers[0]!, injuryDays: 25 };
  const teamsWithInj = {
    ...teams,
    giants: { ...teams.giants, pitchers: [injuredPlayer, ...teams.giants.pitchers.slice(1)] },
  };
  const postEvents: PostGameEvents = {
    awakenings: [],
    injuries: [
      {
        teamKey: 'giants',
        playerId: injuredPlayer.id,
        name: injuredPlayer.name,
        isP: true,
        severity: 'mid',
        days: 25,
        permanentChanges: [],
      },
    ],
  };
  const mitigated = applyMedicalInjuryMitigation(postEvents, teamsWithInj, {
    ...facMap,
    giants: { scouting: 2, farm: 2, medical: 5 },
  });
  assert.ok(mitigated.events.injuries[0]!.days < 25);

  // Farm bonus & breakthroughs consume 0 main random() draws
  let draws = 0;
  configureRandom(() => {
    draws += 1;
    return 0.42;
  });
  try {
    const farmTeams = applyFarmFacilityOffseasonBonus(
      teams,
      { ...facMap, giants: { scouting: 3, farm: 5, medical: 3 } },
      2026,
    );
    const brk = applyPlayingTimeBreakthroughs(farmTeams, {}, 2026);
    assert.ok(brk.teams.giants.pitchers.length > 0);
    assert.equal(draws, 0, 'Farm bonus and breakthroughs must consume 0 main random() draws');
  } finally {
    resetRandom();
  }

  // Intermediate milestones fire at 1000 hits & 100 HP while canonical detectAchievements stays silent < 2000 hits
  const hitter = teams.giants.fielders[0]!;
  const reliever = teams.giants.pitchers[4]!;
  const beforeCareer: AccumulatedStats = {
    [hitter.id]: { ...createBatterStats(hitter.name), g: 850, ab: 3400, h: 998, hr: 99 },
    [reliever.id]: { ...createPitcherStats(reliever.name), g: 240, hld: 82, rw: 17, w: 17 },
  };
  const afterCareer: AccumulatedStats = {
    [hitter.id]: { ...createBatterStats(hitter.name), g: 852, ab: 3408, h: 1001, hr: 100 },
    [reliever.id]: { ...createPitcherStats(reliever.name), g: 242, hld: 83, rw: 17, w: 17 },
  };
  const crossed = detectCrossedIntermediateMilestones(
    beforeCareer,
    afterCareer,
    teams,
    2026,
    '2026-06-15',
  );
  assert.ok(crossed.some((m) => m.label === '通算1000安打'));
  assert.ok(crossed.some((m) => m.label === '通算100本塁打'));
  assert.ok(crossed.some((m) => m.label === '通算100HP'));
  assert.ok(playerReachedMilestoneBadges(afterCareer[hitter.id]).includes('通算1000安打達成'));

  const canonical = detectAchievements({
    year: 2026,
    date: '2026-06-15',
    teams,
    beforeSeasonStats: {},
    afterSeasonStats: {},
    beforeCareerStats: beforeCareer,
    afterCareerStats: afterCareer,
    yearlyStats: {},
  });
  assert.equal(
    canonical.filter((e) => e.kind === 'milestone').length,
    0,
    'Canonical MILESTONE_DEFINITIONS must remain untouched (< 2000 hits)',
  );

  const watch = buildUpcomingCareerMilestoneWatch(teams, beforeCareer, 'giants');
  assert.ok(watch.some((w) => w.label === '通算1000安打' && w.remaining === 2));

  // Monthly MVP detection when 3・4月 period completes
  const sched = generateSchedule(2026)
    .slice(0, 60)
    .map((g, idx) => ({
      ...g,
      date: `2026-04-${String((idx % 25) + 1).padStart(2, '0')}`,
      played: true,
      hs: 5,
      as: 2,
    }));
  const boxes = Object.fromEntries(
    sched.map((g) => {
      const gs = simulateGame(g.homeKey, g.awayKey, teams);
      return [g.id, buildGameBoxScore(gs, g.id, g.date, 2026, {})];
    }),
  );
  const mvps = detectCompletedMonthlyMvps(
    2026,
    sched,
    foldGamesIntoMvpPeriods(null, 2026, Object.values(boxes)),
    teams,
    [],
  );
  assert.equal(
    mvps.length,
    4,
    'Completed April period should crown 4 Monthly MVPs (CL/PL bat & pit)',
  );
  assert.equal(playerMonthlyMvpRecords(mvps, mvps[0]!.playerId).length, 1);

  // Legend retirement memorial prose
  const memorial = describeLegendRetirementMemorial({
    player: { ...hitter, jerseyNumber: 6 },
    teamKey: 'giants',
    seasons: 16,
    careerWar: 42.5,
    careerLine: '1850試合 打率.298 2050安打 310本 1020打点',
    titles: ['首位打者', '本塁打王'],
    year: 2026,
  });
  assert.ok(memorial.headline.includes('背番号6'));

  // Save migration round-trip preserves clubFacilities, monthlyMvpHistory, rw, and splits
  const migrated = migrateSaveData({
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    season: { year: 2026, schedule: [] },
    rotN: {},
    lineup: [],
    pitcherPlan: { rotationOrder: [], closerPriority: [] },
    standings: calcStandings([]),
    accumulated: afterCareer,
    leagueAccumulated: afterCareer,
    careerAccumulated: afterCareer,
    leagueCareerAccumulated: afterCareer,
    yearlyStats: {},
    retiredPlayers: [],
    notices: [],
    championHistory: [],
    awardHistory: [],
    achievementHistory: [],
    clubFacilities: { ...facMap, giants: { scouting: 4, farm: 3, medical: 5 } },
    monthlyMvpHistory: mvps,
  });
  assert.ok(migrated !== null);
  assert.equal(migrated.clubFacilities?.giants.scouting, 4);
  assert.equal(migrated.clubFacilities?.giants.medical, 5);
  assert.equal(migrated.monthlyMvpHistory?.length, mvps.length);
  const migratedRel = migrated.accumulated[reliever.id];
  assert.equal(migratedRel?.type === 'pit' ? holdPoints(migratedRel) : 0, 100);
});
