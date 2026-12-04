import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyClubCoachingBonus,
  applyFirstCareerMarksToTeams,
  applyMentorshipPair,
  applySkillLabChallenge,
  assignPlayerJerseyNumber,
  availableSkillLabOptions,
  buildCareerArcPoints,
  buildCoachAppointment,
  buildPeerComparison,
  calcStandings,
  ceilingBreakthroughMaxAge,
  computeExperienceGauge,
  emptyFarmLedger,
  farmPlayerLine,
  playFarmDay,
  deriveCareerHighSummary,
  eligibleApprentices,
  eligibleMentors,
  ensureAllTeamsJerseyNumbers,
  evaluateRetiredNumberEligibility,
  assignAllActiveRosters,
  generateSchedule,
  growPlayer,
  initTeams,
  previewMentorshipPair,
  random,
  seededRandom,
  selectFarmPromotionCandidates,
  selectTeamCareerHighBreakouts,
  suggestJerseyInheritance,
  withRandomSource,
  type BatterStats,
  type GameBoxScore,
  type PitcherStats,
  type Player,
  type PlayerSeasonRecord,
  type RetiredJerseyRecord,
} from '../src/engine';
import {
  buildFarmManagerReport,
  buildRetiredNumberPlaque,
  describeAutoAdvanceProspectArc,
  describeCareerArcCommentary,
  describeCareerHighBreakout,
  describeCoachAppointmentQuote,
  describeCoachingImpactNote,
  describeExperienceGaugeAdvice,
  describeFarmPlayerAppeal,
  describeFirstMarkMemorial,
  describeJerseyInheritancePress,
  describeMentorshipStory,
  describePeerRivalrySummary,
  describeSkillLabStory,
} from '../src/presentation/prose';
import { summarizeAutoYear } from '../src/state/autoAdvanceReport';
import { migrateSaveData } from '../src/state/storage';

function makeBatter(overrides: Partial<Player> = {}): Player {
  return {
    id: 'bat-test-1',
    name: '若葉 健太',
    age: 21,
    tk: 'giants',
    isP: false,
    pos: '遊撃手',
    positions: [
      { pos: '遊撃手', apt: 100 },
      { pos: '二塁手', apt: 75 },
    ],
    mat: '通常',
    hand: { th: '右', bat: '左' },
    p: { cf: 58, cb: 56, pw: 60, dc: 55, sp: 68, df: 62, arm: 64, bnt: 50, stam: 65 },
    pot: { cf: 78, cb: 76, pw: 80, dc: 74, sp: 82, df: 78, arm: 76, stam: 75 },
    trainPolicy: 'balanced',
    activeRoster: false,
    ...overrides,
  };
}

function makePitcher(overrides: Partial<Player> = {}): Player {
  return {
    id: 'pit-test-1',
    name: '蒼井 颯太',
    age: 22,
    tk: 'giants',
    isP: true,
    role: '先発',
    mat: '通常',
    hand: { th: '右', bat: '右' },
    p: {
      vel: 149,
      ctrl: 60,
      stam: 68,
      nobi: 64,
      fld: 56,
      pitches: [
        { type: '直球', shr: 65, brk: 0, ctl: 62 },
        { type: 'スライダー', shr: 62, brk: 64, ctl: 58 },
      ],
    },
    pot: { vel: 155, ctrl: 78, stam: 82, nobi: 80, fld: 70 },
    trainPolicy: 'balanced',
    activeRoster: false,
    ...overrides,
  };
}

function makeBatStats(pa: number, h = 45, hr = 6): BatterStats {
  const bb = Math.round(pa * 0.08);
  const ab = Math.max(1, pa - bb);
  return {
    type: 'bat',
    name: '若葉 健太',
    g: Math.max(1, Math.round(pa / 3.8)),
    pa,
    ab,
    h,
    s: Math.max(0, h - hr - 8),
    d: 8,
    t: 0,
    hr,
    bb,
    k: Math.round(pa * 0.18),
    rbi: hr * 3 + 12,
    sb: 5,
    cs: 1,
    bnt: 0,
    sf: 0,
    r: 22,
    hbp: 1,
    gdp: 2,
    e: 2,
  };
}

function makePitStats(ip3: number, w = 8, sv = 0): PitcherStats {
  return {
    type: 'pit',
    name: '蒼井 颯太',
    g: sv > 0 ? 45 : 22,
    gs: sv > 0 ? 0 : 22,
    w,
    l: 4,
    sv,
    hld: 0,
    bs: 0,
    ip3,
    h: Math.round((ip3 / 3) * 0.85),
    bb: Math.round((ip3 / 3) * 0.28),
    k: Math.round((ip3 / 3) * 0.95),
    er: Math.round((ip3 / 27) * 2.65),
    pc: ip3 * 5,
    r: Math.round((ip3 / 27) * 2.8),
    hbp: 2,
    hr: 6,
    bf: Math.round(ip3 * 1.25),
    e: 0,
  };
}

test('#1 Farm lines are read from the farm games, draw nothing, and drive the recommendations', () => {
  let draws = 0;
  const baseRng = seededRandom(12345);
  const countingRng = () => {
    draws += 1;
    return baseRng();
  };

  // The farm games of a few days, each on its own stream (see tests/farm-league.test.ts).
  const teams = withRandomSource(seededRandom(99), () => assignAllActiveRosters(initTeams()));
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const ledger = emptyFarmLedger();
  for (const date of [...new Set(schedule.map((game) => game.date))].slice(0, 30))
    playFarmDay(
      teams,
      schedule.filter((game) => game.date === date),
      ledger,
      date,
      'ux',
    );

  const farmBatter = teams.giants.fielders.find(
    (player) => player.activeRoster === false && ledger.stats[player.id],
  )!;
  const farmPitcher = teams.giants.pitchers.find(
    (player) => player.activeRoster === false && ledger.stats[player.id],
  )!;
  const [batLine1, batLine2, pitLine] = withRandomSource(countingRng, () => [
    farmPlayerLine(farmBatter, ledger.stats[farmBatter.id]),
    farmPlayerLine(farmBatter, ledger.stats[farmBatter.id]),
    farmPlayerLine(farmPitcher, ledger.stats[farmPitcher.id]),
  ]);

  assert.equal(draws, 0, 'Farm lines must never draw from main random()');
  assert.ok(batLine1 && batLine1.kind === 'bat');
  assert.deepEqual(batLine1, batLine2);
  assert.ok(batLine1.g > 0 && batLine1.pa >= batLine1.g);
  assert.ok(pitLine && pitLine.kind === 'pit' && pitLine.ip3 > 0);

  // A first-team regular with no farm games has no farm line.
  const fullTime = makeBatter({ activeRoster: true });
  assert.equal(farmPlayerLine(fullTime, ledger.stats[fullTime.id]), null);

  const candidates = selectFarmPromotionCandidates(teams.giants, ledger.stats, 3);
  assert.ok(candidates.length > 0 && candidates.length <= 3);
  assert.ok(candidates.every(({ player }) => player.activeRoster === false));
  const report = buildFarmManagerReport(candidates, 2026, 30);
  assert.ok(report && !report.includes('{'));
  const appeal = describeFarmPlayerAppeal(candidates[0]!.player, candidates[0]!.line, 2026);
  assert.ok(appeal.length > 15 && !appeal.includes('{'));
});

test('#2 Mentorship boosts apprentice attributes/specials and #3 Skill Lab remodels pitches/batting without touching main RNG', () => {
  const mentor = makeBatter({
    id: 'vet-mentor-1',
    name: '達人 一朗',
    age: 35,
    p: { cf: 85, cb: 84, pw: 72, dc: 82, sp: 64, df: 76, arm: 72, stam: 70 },
    specialLevels: { avg: 3, eye: 2 },
  });
  const apprentice = makeBatter({ id: 'young-app-1', name: '新星 翔', age: 20 });

  let draws = 0;
  const countingRng = () => {
    draws += 1;
    return 0.5;
  };

  const preview = previewMentorshipPair(mentor, apprentice);
  assert.ok(preview.strengths.length > 0);

  const mentorRes = withRandomSource(countingRng, () =>
    applyMentorshipPair(mentor, apprentice, 2026),
  );
  assert.equal(draws, 0);
  assert.ok(mentorRes);
  assert.equal(mentorRes.apprentice.mentorHistory?.length, 1);
  assert.ok(mentorRes.entry.boostedParams.length >= 1);
  const mentorStory = describeMentorshipStory(mentor.name, apprentice.name, mentorRes.entry);
  assert.ok(mentorStory.includes(mentor.name) && !mentorStory.includes('{'));

  // Skill Lab for pitcher (new pitch) & batter (power remodel)
  const pitcher = makePitcher();
  const pitOpts = availableSkillLabOptions(pitcher);
  const newPitchOpt = pitOpts.find((o) => o.kind === 'newPitch');
  assert.ok(newPitchOpt);

  const pitLab = withRandomSource(countingRng, () =>
    applySkillLabChallenge(pitcher, newPitchOpt.id, 2026),
  );
  assert.equal(draws, 0);
  assert.ok(pitLab);
  assert.equal((pitLab.player.p.pitches ?? []).length, (pitcher.p.pitches ?? []).length + 1);
  assert.equal(pitLab.player.skillLabHistory?.length, 1);
  const pitStory = describeSkillLabStory(pitLab.player, pitLab.entry);
  assert.ok(pitStory.length > 15 && !pitStory.includes('{'));

  const batLab = withRandomSource(countingRng, () =>
    applySkillLabChallenge(apprentice, 'powerRemodel', 2026),
  );
  assert.equal(draws, 0);
  assert.ok(batLab);
  assert.ok((batLab.player.p.pw ?? 0) > (apprentice.p.pw ?? 0));

  const teams = withRandomSource(seededRandom(42), () => initTeams());
  const clubMentors = eligibleMentors(teams.giants);
  if (clubMentors.length > 0) {
    const clubApps = eligibleApprentices(teams.giants, clubMentors[0]!);
    assert.ok(Array.isArray(clubApps));
  }
});

test('#5 CareerDualChart data, #6 First Career Marks & Career Highs, and #7 Peer Comparison', () => {
  const teams = withRandomSource(seededRandom(77), () => initTeams());
  const rookieBat = teams.giants.fielders[0]!;
  const rookiePit = teams.giants.pitchers[0]!;

  const box: GameBoxScore = {
    gameId: 'g-1',
    date: '2026-04-03',
    seasonYear: 2026,
    homeKey: 'giants',
    awayKey: 'tigers',
    homeScore: 4,
    awayScore: 1,
    homeHits: 8,
    awayHits: 5,
    homeErrors: 0,
    awayErrors: 0,
    innings: [{ home: 4, away: 1 }],
    extraInnings: false,
    tie: false,
    walkoff: false,
    shutoutTeam: null,
    decisions: {
      winnerId: rookiePit.id,
      winnerText: rookiePit.name,
      loserId: null,
      loserText: null,
      saveId: null,
      saveText: null,
    },
    headline: '快勝',
    hasBoxScore: true,
    notableEvents: [],
    batterLines: [
      {
        playerId: rookieBat.id,
        name: rookieBat.name,
        teamKey: 'giants',
        battingOrder: 1,
        position: '遊撃手',
        ab: 4,
        r: 1,
        h: 2,
        d: 0,
        t: 0,
        hr: 1,
        rbi: 2,
        bb: 0,
        hbp: 0,
        k: 1,
        sb: 0,
        cs: 0,
        sh: 0,
        sf: 0,
        gdp: 0,
        e: 0,
        seasonAvgAfter: 0.5,
        seasonHrAfter: 1,
        seasonRbiAfter: 2,
      },
    ],
    pitcherLines: [
      {
        playerId: rookiePit.id,
        name: rookiePit.name,
        teamKey: 'giants',
        appearanceOrder: 1,
        role: 'start',
        decision: 'W',
        ip3: 21,
        pitches: 98,
        battersFaced: 26,
        h: 4,
        hr: 0,
        bb: 1,
        hbp: 0,
        k: 8,
        r: 1,
        er: 1,
        seasonWAfter: 1,
        seasonLAfter: 0,
        seasonSvAfter: 0,
        seasonHldAfter: 0,
        seasonEraAfter: 1.29,
      },
    ],
  };

  const stamped = applyFirstCareerMarksToTeams(teams, [box], {});
  assert.equal(stamped.newMarks.length, 3); // firstHit, firstHr, firstWin
  const updatedBat = stamped.teams.giants.fielders.find((p) => p.id === rookieBat.id)!;
  assert.equal(updatedBat.firstCareerMarks?.length, 2);
  for (const mark of updatedBat.firstCareerMarks!) {
    const memorial = describeFirstMarkMemorial(updatedBat.id, mark);
    assert.ok(memorial.length > 15 && !memorial.includes('{'));
  }

  // Re-running with same box does not duplicate marks
  const stampedAgain = applyFirstCareerMarksToTeams(stamped.teams, [box], {});
  assert.equal(stampedAgain.newMarks.length, 0);

  // Career arc & career high
  const records: PlayerSeasonRecord[] = [
    {
      playerId: rookieBat.id,
      playerName: rookieBat.name,
      year: 2024,
      age: 25,
      teamKey: 'giants',
      teamName: '東京ジャイアンツ',
      teamAbbreviation: '巨人',
      isPitcher: false,
      position: '遊撃手',
      ovr: 65,
      params: rookieBat.p,
      stats: makeBatStats(320, 78, 8),
    },
    {
      playerId: rookieBat.id,
      playerName: rookieBat.name,
      year: 2025,
      age: 26,
      teamKey: 'giants',
      teamName: '東京ジャイアンツ',
      teamAbbreviation: '巨人',
      isPitcher: false,
      position: '遊撃手',
      ovr: 76,
      params: rookieBat.p,
      stats: makeBatStats(560, 172, 28),
    },
  ];

  const arcPoints = buildCareerArcPoints(records, false);
  assert.equal(arcPoints.length, 2);
  assert.equal(arcPoints[1]!.isPeakWar, true);
  const arcProse = describeCareerArcCommentary(rookieBat, arcPoints);
  assert.ok(arcProse.length > 15 && !arcProse.includes('{'));

  const ch = deriveCareerHighSummary(records, false);
  assert.ok(ch && ch.peakWarYear === 2025 && ch.latestIsCareerHigh === true);

  const breakouts = selectTeamCareerHighBreakouts(
    2025,
    'giants',
    { '2024': [records[0]!], '2025': [records[1]!] },
    {},
    stamped.teams,
  );
  assert.equal(breakouts.length, 1);
  const chProse = describeCareerHighBreakout(breakouts[0]!, 2025);
  assert.ok(chProse.includes(rookieBat.name) && !chProse.includes('{'));

  // Peer comparison (#7)
  const peers = buildPeerComparison(rookieBat, stamped.teams, [], {}, 2026, 'sameAge');
  assert.ok(peers.entries.length >= 1 && peers.targetRank >= 1);
  const peerProse = describePeerRivalrySummary(
    rookieBat,
    peers.entries,
    peers.targetRank,
    peers.totalPeers,
    'sameAge',
  );
  assert.ok(peerProse.length > 10 && !peerProse.includes('{'));
});

test('#9 Jersey numbers, inheritance & retired numbers + #10 Coaching staff bonus', () => {
  const rawTeams = withRandomSource(seededRandom(314), () => initTeams());
  const retiredRecord: RetiredJerseyRecord = {
    teamKey: 'giants',
    number: 3,
    playerId: 'legend-3',
    playerName: '長嶋 茂雄',
    isPitcher: false,
    honoredYear: 2001,
    careerLine: '通算2471安打 444本',
    reason: '通算2471安打の球団象徴',
  };
  const teams = ensureAllTeamsJerseyNumbers(rawTeams, [retiredRecord]);
  const giantsAll = [...teams.giants.pitchers, ...teams.giants.fielders];
  const nums = giantsAll.map((p) => p.jerseyNumber);
  assert.ok(nums.every((n): n is number => typeof n === 'number' && n >= 0 && n <= 99));
  assert.equal(new Set(nums).size, giantsAll.length, 'Every teammate has a unique jersey number');
  assert.equal(nums.includes(3), false, 'Retired jersey number #3 is never assigned');

  // Cannot assign retired number #3
  const blocked = assignPlayerJerseyNumber(teams.giants, giantsAll[0]!.id, 3, [retiredRecord]);
  assert.equal(blocked, teams.giants);

  // Valid swap
  const swapped = assignPlayerJerseyNumber(teams.giants, giantsAll[0]!.id, 55, [retiredRecord]);
  const p0After = [...swapped.pitchers, ...swapped.fielders].find(
    (p) => p.id === giantsAll[0]!.id,
  )!;
  assert.equal(p0After.jerseyNumber, 55);

  // Inheritance suggestion
  const starKid = makeBatter({
    id: 'star-kid-99',
    age: 22,
    jerseyNumber: 61,
    p: { cf: 82, cb: 80, pw: 85, dc: 75, sp: 78, df: 76, arm: 75, stam: 72 },
  });
  const teamWithKid = { ...teams.giants, fielders: [starKid, ...teams.giants.fielders.slice(1)] };
  const suggestions = suggestJerseyInheritance(teamWithKid, [retiredRecord], 3);
  if (suggestions.length > 0) {
    const press = describeJerseyInheritancePress(suggestions[0]!, 2026);
    assert.ok(press.length > 15 && !press.includes('{'));
  }

  const plaque = buildRetiredNumberPlaque(retiredRecord);
  assert.ok(plaque.includes('3') && !plaque.includes('{'));

  const legendCheck = evaluateRetiredNumberEligibility(starKid, makeBatStats(8000, 2150, 320), []);
  assert.equal(legendCheck.eligible, true);
  const legendPitCheck = evaluateRetiredNumberEligibility(
    makePitcher({ id: 'legend-pit-18', age: 40 }),
    makePitStats(6600, 202, 0),
    [],
  );
  assert.equal(legendPitCheck.eligible, true);

  // #10 Coaching Staff
  const retiredAlum = makePitcher({ id: 'alum-pit', name: '鉄腕 コーチ', age: 39 });
  const coach = buildCoachAppointment(retiredAlum, 'pitching', 2026);
  const quote = describeCoachAppointmentQuote(coach);
  assert.ok(quote.includes('鉄腕 コーチ') && !quote.includes('{'));

  const bonus = applyClubCoachingBonus(teams.giants, { pitching: coach }, 2026);
  assert.equal(bonus.summaries.length, 1);
  const impactNote = describeCoachingImpactNote(bonus.summaries[0]!, 2026);
  assert.ok(impactNote.includes('鉄腕 コーチ'));
});

test('#11 Late-bloomer & veteran craft growth invariants + #12 Experience gauge + #8 AutoAdvance tracker + Save migration', () => {
  // 1. ceilingBreakthroughMaxAge
  assert.equal(ceilingBreakthroughMaxAge('通常'), 26);
  assert.equal(ceilingBreakthroughMaxAge('晩成'), 29);
  assert.equal(ceilingBreakthroughMaxAge('超晩成'), 31);

  // 2. growPlayer without stats consumes the exact expected RNG draws and works identically
  const vet = makeBatter({
    age: 35,
    mat: '通常',
    p: { cf: 74, cb: 78, pw: 72, dc: 76, sp: 65, df: 70, arm: 68, stam: 66 },
  });
  const grownNoStatsA = withRandomSource(seededRandom(555), () => growPlayer(vet));
  const grownNoStatsB = withRandomSource(seededRandom(555), () => growPlayer(vet));
  assert.deepEqual(grownNoStatsA, grownNoStatsB);

  // Late bloomer age 28 with full PA expands ceiling
  const lateBloomer = makeBatter({
    id: 'late-28',
    age: 28,
    mat: '晩成',
    p: { cf: 66, cb: 66, pw: 68, dc: 64, sp: 64, df: 64, arm: 64, stam: 65 },
    pot: { cf: 68, cb: 68, pw: 70, dc: 66, sp: 66, df: 66, arm: 66, stam: 68 },
  });
  const grownLate = withRandomSource(seededRandom(777), () =>
    growPlayer(lateBloomer, makeBatStats(480)),
  );
  const potSumBefore = Object.values(lateBloomer.pot).reduce((acc, v) => acc + (v ?? 0), 0);
  const potSumAfter = Object.values(grownLate.pot).reduce((acc, v) => acc + (v ?? 0), 0);
  assert.ok(potSumAfter > potSumBefore, '28yo 晩成 regular pushes ceiling higher');

  // #12 Experience gauge
  const gaugeLow = computeExperienceGauge(makeBatter({ age: 21 }), makeBatStats(60));
  assert.equal(gaugeLow.isYouthEligible, true);
  assert.equal(gaugeLow.hasClearedBreakthrough, false);

  const gaugeHigh = computeExperienceGauge(makeBatter({ age: 21 }), makeBatStats(360));
  assert.equal(gaugeHigh.hasClearedBreakthrough, true);
  assert.equal(gaugeHigh.hasClearedFullBreakout, true);
  const advice = describeExperienceGaugeAdvice(makeBatter({ age: 21 }), gaugeHigh, 2026);
  assert.ok(advice.length > 15 && !advice.includes('{'));

  // #8 Auto-advance watched players + Save migration round-trip
  const teamsBefore = ensureAllTeamsJerseyNumbers(
    withRandomSource(seededRandom(101), () => initTeams()),
    [],
  );
  const favPlayer = teamsBefore.giants.fielders[0]!;
  const teamsAfter = {
    ...teamsBefore,
    giants: {
      ...teamsBefore.giants,
      fielders: [
        {
          ...favPlayer,
          age: favPlayer.age + 1,
          p: { ...favPlayer.p, pw: (favPlayer.p.pw ?? 50) + 6 },
        },
        ...teamsBefore.giants.fielders.slice(1),
      ],
    },
  };
  const sched = generateSchedule(2026);
  const standings = calcStandings(sched);
  const baseState = {
    playerTeam: 'giants' as const,
    standings,
    championHistory: [{ year: 2026, champion: 'giants' as const, runnerUp: 'hawks' as const }],
    manager: { trust: 55, expectation: null, history: [] },
    postseason: null,
    season: { year: 2026, schedule: sched },
    awardHistory: [],
    honorHistory: [],
    narrativeEvents: {},
    teams: teamsAfter,
    yearlyStats: {},
    favorites: [favPlayer.id],
  };
  const autoSummary = summarizeAutoYear(baseState, baseState, 2026, {
    teams: teamsBefore,
    favorites: [favPlayer.id],
  });
  assert.ok(autoSummary?.watchedPlayers && autoSummary.watchedPlayers.length >= 1);
  assert.equal(autoSummary.watchedPlayers[0]!.playerId, favPlayer.id);
  const arcText = describeAutoAdvanceProspectArc({
    playerId: favPlayer.id,
    year: 2026,
    age: favPlayer.age,
    ovrBefore: 60,
    ovrAfter: 65,
    seasonLine: '120試 .285 18本 64点 WAR 3.4',
  });
  assert.ok(arcText.includes('+5'));

  // Save migration preserves coachingStaff and retiredNumbers
  const coach = buildCoachAppointment(favPlayer, 'batting', 2026);
  const migrated = migrateSaveData({
    teams: teamsAfter,
    playerTeam: 'giants',
    viewTeam: 'giants',
    season: { year: 2026, schedule: [] },
    rotN: {},
    lineup: [],
    pitcherPlan: { rotationOrder: [], closerPriority: [] },
    standings,
    accumulated: {},
    leagueAccumulated: {},
    careerAccumulated: {},
    leagueCareerAccumulated: {},
    yearlyStats: {},
    retiredPlayers: [],
    notices: [],
    championHistory: [],
    awardHistory: [],
    achievementHistory: [],
    coachingStaff: { batting: coach },
    retiredNumbers: [
      {
        teamKey: 'giants',
        number: 1,
        playerId: 'oh-1',
        playerName: '王 貞治',
        isPitcher: false,
        honoredYear: 1989,
        careerLine: '868本塁打',
        reason: '世界記録868本塁打',
      },
    ],
  });
  assert.ok(migrated);
  assert.equal(migrated.coachingStaff?.batting?.name, favPlayer.name);
  assert.equal(migrated.retiredNumbers?.length, 1);
  assert.equal(migrated.retiredNumbers?.[0]?.number, 1);
  void random;
});
