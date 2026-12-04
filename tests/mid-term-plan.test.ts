// 中期計画: the owner's three-year plan beside the yearly goal, set by how the club ranks,
// met in any of its seasons or missed by its last.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL } from '../src/data';
import {
  applyDraftPicks,
  assignAllActiveRosters,
  bestLineup,
  calcStandings,
  configureRandom,
  generateDraftProspects,
  generateSchedule,
  initSettledTeams,
  initTeams,
  isHomegrown,
  MID_TERM_BALANCE,
  midTermGoalFor,
  midTermProgress,
  midTermTrustChange,
  resetRandom,
  seasonRegulars,
  seededRandom,
  settleMidTermGoal,
  teamStrength,
  type AccumulatedStats,
  type MidTermGoal,
  type Player,
  type Team,
  type TeamKey,
} from '../src/engine';
import {
  advanceYearPhase,
  applyChampionship,
  applySkip,
  initialState,
  type RuntimeState,
} from '../src/state/runtime';
import { migrateSaveData } from '../src/state/storage';

const teams = (() => {
  configureRandom(seededRandom(9), () => Date.UTC(2026, 0, 1));
  try {
    return assignAllActiveRosters(initTeams());
  } finally {
    resetRandom();
  }
})();

test('the plan follows the club: 日本一 for a favourite, a build for a weak club', () => {
  const ranked = [...CENTRAL].sort((a, b) => teamStrength(teams[b]) - teamStrength(teams[a]));
  for (const [index, key] of ranked.entries()) {
    const plan = midTermGoalFor(teams, key, 2026);
    assert.deepEqual(midTermGoalFor(teams, key, 2026), plan, 'the same plan on every reload');
    assert.equal(plan.teamKey, key);
    assert.equal(plan.fromYear, 2026);
    assert.equal(plan.toYear, 2028);
    if (index < 2) assert.equal(plan.kind, 'japanSeries');
    else if (index < 4) assert.ok(['pennant', 'homegrownCore'].includes(plan.kind));
    else assert.ok(['climax', 'youthCore', 'homegrownCore'].includes(plan.kind));
  }
});

test('生え抜き: drafted or first signed at the club, never a market or foreign signing', () => {
  const base = teams.giants.fielders[0]!;
  // The opening rosters are the clubs' own.
  for (const key of CENTRAL)
    for (const player of [...teams[key].fielders, ...teams[key].pitchers])
      assert.equal(player.originTeam, key);
  assert.ok(isHomegrown(base, 'giants'));
  assert.ok(!isHomegrown({ ...base, tk: 'tigers' }, 'tigers'), 'traded away: still a 巨人 product');
  assert.ok(!isHomegrown({ ...base, signedVia: 'FA' }, 'giants'));
  assert.ok(isHomegrown({ ...base, signedVia: '育成から支配下登録' }, 'giants'));
  assert.ok(!isHomegrown({ ...base, foreignProfile: {} as Player['foreignProfile'] }, 'giants'));
  // A player from before origins were kept counts where he plays unless signed from outside.
  const legacy: Player = { ...base, originTeam: undefined, tk: 'carp' };
  assert.ok(isHomegrown(legacy, 'carp'));
  assert.ok(!isHomegrown({ ...legacy, signedVia: '市場' }, 'carp'));

  // A drafted rookie is the drafting club's own.
  configureRandom(seededRandom(10), () => Date.UTC(2026, 0, 1));
  try {
    const prospect = generateDraftProspects()[0]!;
    const drafted = applyDraftPicks(teams, [{ ...prospect, teamKey: 'carp', round: 1 }]);
    const rookie = [...drafted.carp.fielders, ...drafted.carp.pitchers].find(
      (player) => player.id === prospect.id,
    )!;
    assert.equal(rookie.originTeam, 'carp');
    assert.ok(isHomegrown(rookie, 'carp'));
  } finally {
    resetRandom();
  }
});

/** A season line for each of the club's players: `regular` decides who played a full year. */
function seasonOf(team: Team, regular: (player: Player) => boolean): AccumulatedStats {
  return Object.fromEntries(
    [...team.fielders, ...team.pitchers].map((player) => [
      player.id,
      player.isP
        ? ({ type: 'pit', g: regular(player) ? 50 : 3, ip3: 30 } as AccumulatedStats[string])
        : ({ type: 'bat', g: regular(player) ? 130 : 10 } as AccumulatedStats[string]),
    ]),
  ) as AccumulatedStats;
}

test('regulars and the count plans read the season totals', () => {
  const team = teams.giants;
  const everyone = seasonOf(team, () => true);
  const regulars = seasonRegulars(team, everyone);
  assert.equal(regulars.length, team.fielders.length + team.pitchers.length);
  assert.equal(
    seasonRegulars(
      team,
      seasonOf(team, () => false),
    ).length,
    0,
  );
  assert.equal(seasonRegulars(team, {}).length, 0);

  const homegrown = midTermProgress({ kind: 'homegrownCore', teamKey: 'giants' }, team, everyone);
  assert.deepEqual(homegrown, {
    count: regulars.length,
    target: MID_TERM_BALANCE.homegrownCoreTarget,
  });
  const youngCount = regulars.filter((player) => player.age <= MID_TERM_BALANCE.youthMaxAge).length;
  assert.equal(
    midTermProgress({ kind: 'youthCore', teamKey: 'giants' }, team, everyone)?.count,
    youngCount,
  );
  assert.equal(midTermProgress({ kind: 'pennant', teamKey: 'giants' }, team, everyone), null);
});

test('a plan is met in any of its seasons and missed only at its last', () => {
  const plan = (kind: MidTermGoal['kind']): MidTermGoal => ({
    kind,
    teamKey: 'giants',
    fromYear: 2026,
    toYear: 2028,
  });
  const team = teams.giants;
  const none: AccumulatedStats = {};
  const season = (year: number, finalRank: number, champion = false) => ({
    year,
    finalRank,
    champion,
  });
  assert.equal(settleMidTermGoal(plan('climax'), season(2026, 3), team, none), 'achieved');
  assert.equal(settleMidTermGoal(plan('climax'), season(2026, 4), team, none), null);
  assert.equal(settleMidTermGoal(plan('climax'), season(2028, 4), team, none), 'failed');
  assert.equal(settleMidTermGoal(plan('pennant'), season(2027, 1), team, none), 'achieved');
  assert.equal(settleMidTermGoal(plan('pennant'), season(2027, 2), team, none), null);
  assert.equal(settleMidTermGoal(plan('japanSeries'), season(2027, 1), team, none), null);
  assert.equal(
    settleMidTermGoal(plan('japanSeries'), season(2028, 3, true), team, none),
    'achieved',
  );
  // A count plan: the season's regulars.
  const full = seasonOf(team, () => true);
  assert.equal(settleMidTermGoal(plan('homegrownCore'), season(2026, 6), team, full), 'achieved');
  assert.equal(settleMidTermGoal(plan('homegrownCore'), season(2028, 6), team, none), 'failed');
  // Outside its seasons, or once ended, a plan settles nothing.
  assert.equal(settleMidTermGoal(plan('climax'), season(2029, 1), team, none), null);
  assert.equal(
    settleMidTermGoal({ ...plan('climax'), result: 'failed' }, season(2027, 1), team, none),
    null,
  );
  // The owner's response, at the difficulty.
  assert.equal(midTermTrustChange('achieved', 'normal'), 10);
  assert.equal(midTermTrustChange('failed', 'normal'), -8);
  assert.equal(midTermTrustChange('achieved', 'hard'), 8);
  assert.equal(midTermTrustChange('failed', 'easy'), -5);
});

function seasonWithPlan(plan: MidTermGoal, finalRank: number, trust = 50): RuntimeState {
  const roster = initTeams();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const played = applySkip(
    {
      ...initialState,
      worldId: 'mid-term-test',
      loading: false,
      screen: 'season',
      teams: roster,
      playerTeam: 'giants',
      viewTeam: 'giants',
      lineup: bestLineup(roster.giants),
      season: { year: 2026, schedule },
      standings: calcStandings(schedule),
      manager: {
        trust,
        expectation: { year: 2026, targetRank: 3, label: 'CS進出', strengthRank: 3 },
        history: [],
        difficulty: 'normal',
        midTerm: plan,
      },
    },
    'season',
  );
  const standings = { ...played.standings };
  standings.giants = { ...standings.giants, rank: finalRank };
  return { ...played, standings };
}

const climaxPlan: MidTermGoal = { kind: 'climax', teamKey: 'giants', fromYear: 2026, toYear: 2028 };

test('a plan met earns trust and budget, and a new plan follows at the next season', () => {
  configureRandom(seededRandom(31), () => Date.UTC(2026, 0, 1));
  try {
    const played = seasonWithPlan(climaxPlan, 3);
    const budgetBefore = played.teams!.giants.finance?.budget;
    const crowned = applyChampionship(played, 'hawks', 'tigers');
    const last = crowned.manager.history.at(-1)!;
    // B (third against third) is +2; the plan met adds 10.
    assert.equal(last.grade, 'B');
    assert.deepEqual(last.midTerm, { kind: 'climax', result: 'achieved', trust: 10 });
    assert.equal(last.trustAfter, 62);
    assert.equal(crowned.manager.trust, 62);
    assert.equal(last.budgetChange, MID_TERM_BALANCE.achievedBudget);
    if (budgetBefore !== undefined)
      assert.ok((crowned.teams!.giants.finance?.budget ?? 0) >= budgetBefore);
    assert.equal(crowned.manager.midTerm, undefined);
    assert.deepEqual(crowned.manager.midTermHistory, [
      { ...climaxPlan, result: 'achieved', settledYear: 2026 },
    ]);
    assert.ok(
      crowned.notices.some((notice) => /中期計画「3年以内にCS進出」を達成/.test(notice.title)),
    );

    const next = advanceYearPhase(crowned, 'offseason');
    assert.equal(next.season.year, 2027);
    assert.equal(next.manager.midTerm?.fromYear, 2027);
    assert.equal(next.manager.midTerm?.toYear, 2029);
    assert.equal(next.manager.midTerm?.teamKey, 'giants');
    assert.ok(next.notices.some((notice) => notice.id === 'manager:mid-term-set:2027:giants'));
  } finally {
    resetRandom();
  }
});

test('a plan still running is kept, missed at its last costs trust, and a dismissal ends it', () => {
  configureRandom(seededRandom(32), () => Date.UTC(2026, 0, 1));
  try {
    const running = applyChampionship(seasonWithPlan(climaxPlan, 5), 'hawks', 'tigers');
    assert.deepEqual(running.manager.midTerm, climaxPlan);
    assert.equal(running.manager.history.at(-1)!.midTerm, undefined);
    // The plan runs on into the next season: no new one is set.
    const nextYear = advanceYearPhase(running, 'offseason');
    assert.deepEqual(nextYear.manager.midTerm, climaxPlan);

    const lastYear = applyChampionship(
      seasonWithPlan({ ...climaxPlan, fromYear: 2024, toYear: 2026 }, 5),
      'hawks',
      'tigers',
    );
    const missed = lastYear.manager.history.at(-1)!;
    assert.deepEqual(missed.midTerm, { kind: 'climax', result: 'failed', trust: -8 });
    // C (two places short) is -8; the plan missed another -8.
    assert.equal(missed.trustAfter, 50 - 8 - 8);
    assert.equal(lastYear.manager.midTermHistory?.at(-1)?.result, 'failed');

    const fired = applyChampionship(seasonWithPlan(climaxPlan, 6, 5), 'hawks', 'tigers');
    assert.ok(fired.manager.dismissal);
    assert.equal(fired.manager.midTerm, undefined);
    assert.equal(fired.manager.midTermHistory?.at(-1)?.result, 'abandoned');
  } finally {
    resetRandom();
  }
});

test('a save keeps the plan and the plans ended', () => {
  const save = migrateSaveData({
    teams: initSettledTeams(2026),
    playerTeam: 'giants' as TeamKey,
    viewTeam: 'giants' as TeamKey,
    season: { year: 2026, schedule: generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }) },
    lineup: [],
    manager: {
      trust: 50,
      expectation: null,
      history: [],
      midTerm: climaxPlan,
      midTermHistory: [
        { ...climaxPlan, fromYear: 2023, toYear: 2025, result: 'failed', settledYear: 2025 },
        { kind: 'nonsense', teamKey: 'giants', fromYear: 2020, toYear: 2022 },
      ],
    },
  });
  assert.deepEqual(save?.manager?.midTerm, climaxPlan);
  assert.equal(save?.manager?.midTermHistory?.length, 1);
});
