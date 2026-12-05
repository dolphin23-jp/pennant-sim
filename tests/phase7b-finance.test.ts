// 7b: money and parity. Half of each club's merchandise income is shared by the league,
// budgets top out at a ceiling, a payroll over the budget pays a 課徴金 and costs the
// owner's trust, a veteran's stay-deal follows the market's pay (a renewal's raise is not cut
// for age: tried, it held down the pay of stars still at their best past the decline age,
// most of them on the strongest clubs, and those clubs' runs at the top grew longer),
// the foreign market keeps up with the league's regulars, a club on the youth policy drafts
// for the years ahead, and the owner's trust eases back from the top, the goal leans on
// last season's place, a count plan the roster already meets is not set, and a raise the
// budget ceiling blocks becomes reserve.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CONTRACT_BALANCE, FINANCE_BALANCE, FOREIGN_PLAYER_BALANCE } from '../src/data';
import {
  assignAllActiveRosters,
  baseBudget,
  budgetCeiling,
  configureRandom,
  countPlanAlreadyMet,
  declareFreeAgents,
  effectiveBudget,
  financeOf,
  foreignMarketShift,
  genForeignMarket,
  initTeams,
  INITIAL_TRUST,
  leagueRegularLevel,
  marketSalary,
  merchandiseAppeal,
  merchandiseRevenues,
  midTermGoalFor,
  overspendTrust,
  ownerBudgetDecision,
  resetRandom,
  seasonExpectation,
  seededRandom,
  settleTrust,
  teamPayroll,
  trustStepsText,
  TRUST_EASING,
  updateTeamFinances,
  userFinanceRules,
  withTeamContractDefaults,
  youthPolicyDraftFit,
  type ManagerSeason,
  type Player,
  type StandingRecord,
  type Team,
  type TeamKey,
  type Teams,
} from '../src/engine';

function seeded<T>(value: number, run: () => T): T {
  configureRandom(
    () => value,
    () => 1_700_000_000_000,
  );
  try {
    return run();
  } finally {
    resetRandom();
  }
}

function drawn<T>(seed: number, run: () => T): T {
  configureRandom(seededRandom(seed), () => 1_700_000_000_000);
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const league = (): Teams => drawn(7, () => withTeamContractDefaults(initTeams()));

function standingsWith(records: Partial<Record<TeamKey, [number, number]>>) {
  const teams = league();
  return Object.fromEntries(
    (Object.keys(teams) as TeamKey[]).map((teamKey) => {
      const [w, l] = records[teamKey] ?? [71, 72];
      return [teamKey, { w, l, d: 0, rs: 0, ra: 0, g: w + l } satisfies StandingRecord];
    }),
  ) as Record<TeamKey, StandingRecord>;
}

const everyone = (team: Team, change: (player: Player) => Player): Team => ({
  ...team,
  pitchers: team.pitchers.map(change),
  fielders: team.fielders.map(change),
});

test('merchandise income is half kept, half shared by the league, within its bounds', () => {
  const teams = league();
  const starred = (team: Team, count: number): Team => {
    const ids = new Set(team.fielders.slice(0, count).map((p) => p.id));
    return everyone(team, (p) => (ids.has(p.id) ? { ...p, popularity: 92 } : p));
  };
  const winPct = (teamKey: TeamKey) => (teamKey === 'hawks' ? 0.62 : 0.49);
  // A whole club of stars: the most, within the maximum; nobody earns below 0.
  const allStars = { ...teams, hawks: everyone(teams.hawks, (p) => ({ ...p, popularity: 92 })) };
  const capped = merchandiseRevenues(allStars, winPct);
  const keys = Object.keys(capped) as TeamKey[];
  assert.ok(keys.every((teamKey) => capped.hawks >= capped[teamKey]));
  assert.equal(capped.hawks, FINANCE_BALANCE.maximumMerchandiseRevenue);
  assert.ok(keys.every((teamKey) => capped[teamKey] >= 0));

  // Two stars: each club keeps half of its own appeal and takes an even share of the other
  // half. Two clubs earn half the difference in their appeal, and the league's total is its
  // appeal added up (to the rounding of each club's income to 1000万円).
  const stars = { ...teams, hawks: starred(teams.hawks, 2) };
  const income = merchandiseRevenues(stars, winPct);
  const appeal = (teamKey: TeamKey) => merchandiseAppeal(stars[teamKey], winPct(teamKey));
  assert.ok(appeal('hawks') > merchandiseAppeal(teams.hawks, winPct('hawks')));
  assert.ok(income.hawks < FINANCE_BALANCE.maximumMerchandiseRevenue);
  const near = (actual: number, expected: number, within: number) =>
    assert.ok(Math.abs(actual - expected) <= within, `${actual} vs ${expected}`);
  near(
    income.hawks - income.carp,
    (appeal('hawks') - appeal('carp')) * FINANCE_BALANCE.merchandiseShareKept,
    1000,
  );
  near(
    keys.reduce((sum, teamKey) => sum + income[teamKey], 0),
    keys.reduce((sum, teamKey) => sum + appeal(teamKey), 0),
    keys.length * 500,
  );
  // A club whose season earned it no appeal still takes its share of the pool.
  const losing = merchandiseRevenues(stars, (teamKey) => (teamKey === 'carp' ? 0.3 : 0.5));
  assert.equal(merchandiseAppeal(stars.carp, 0.3), 0);
  assert.ok(losing.carp > 0);
});

test("a budget rises to the league's ceiling at most, and a club over its budget pays", () => {
  const teams = league();
  // A champion with a huge budget already: the ceiling holds it.
  const rich: Teams = {
    ...teams,
    giants: {
      ...teams.giants,
      finance: { budget: baseBudget('giants') * 1.4, revenue: baseBudget('giants') * 1.6 },
    },
  };
  const standings = standingsWith({ giants: [95, 48] });
  const next = updateTeamFinances(rich, { standings, champion: 'giants', runnerUp: 'hawks' });
  assert.equal(financeOf(next.giants).budget, budgetCeiling());
  // The ceiling is the same for every club: the league's average base budget times the share.
  const keys = Object.keys(teams) as TeamKey[];
  const average = keys.reduce((total, teamKey) => total + baseBudget(teamKey), 0) / keys.length;
  assert.equal(
    budgetCeiling(),
    Math.round((average * FINANCE_BALANCE.maximumBudgetShare) / 1000) * 1000,
  );
  assert.ok(budgetCeiling() > baseBudget('giants') && budgetCeiling() < baseBudget('carp') * 1.5);

  // The same club with a payroll 4億 over its budget and reserve: 25% of the excess is taken
  // from the next budget.
  const base = baseBudget('carp');
  const payroll = teamPayroll(teams.carp);
  const over: Teams = {
    ...teams,
    carp: { ...teams.carp, finance: { budget: payroll - 40000, revenue: base, reserve: 0 } },
  };
  const even = standingsWith({});
  const charged = financeOf(updateTeamFinances(over, { standings: even }).carp);
  assert.equal(charged.overspendLevy, 40000 * FINANCE_BALANCE.overspendLevyRate);
  // With a reserve to cover the excess, nothing is charged, and the budget is the levy's
  // amount higher (or at the floor both ways).
  const covered: Teams = {
    ...teams,
    carp: {
      ...teams.carp,
      finance: { budget: payroll - 40000, revenue: base, reserve: 50000 },
    },
  };
  const free = financeOf(updateTeamFinances(covered, { standings: even }).carp);
  assert.equal(free.overspendLevy, undefined);
  const floor = Math.round((base * FINANCE_BALANCE.minimumBudgetShare) / 1000) * 1000;
  assert.equal(
    charged.budget,
    Math.max(floor, free.budget - 40000 * FINANCE_BALANCE.overspendLevyRate),
  );
});

test("the user's club takes the difficulty's ceiling and levy", () => {
  const teams = league();
  const payroll = teamPayroll(teams.carp);
  const over: Teams = {
    ...teams,
    carp: {
      ...teams.carp,
      finance: { budget: payroll - 20000, revenue: baseBudget('carp'), reserve: 0 },
    },
  };
  const outcome = { standings: standingsWith({}) };
  const levy = (difficulty: 'easy' | 'normal' | 'hard') =>
    financeOf(
      updateTeamFinances(over, outcome, { teamKey: 'carp', ...userFinanceRules(difficulty) }).carp,
    ).overspendLevy ?? 0;
  assert.equal(levy('normal'), 5000);
  assert.equal(levy('easy'), 3000);
  assert.equal(levy('hard'), 8000);
  // Another club's rules leave this one at the league's.
  const other = updateTeamFinances(over, outcome, {
    teamKey: 'giants',
    ...userFinanceRules('easy'),
  });
  assert.equal(financeOf(other.carp).overspendLevy, 5000);
  assert.ok(userFinanceRules('easy').budgetCeilingShare > FINANCE_BALANCE.maximumBudgetShare);
  assert.ok(userFinanceRules('hard').budgetCeilingShare < FINANCE_BALANCE.maximumBudgetShare);
});

test('a veteran who stays signs at the market value, not at the old salary', () => {
  const teams = league();
  const star = [...teams.tigers.fielders].sort((a, b) => marketSalary(b) - marketSalary(a))[0]!;
  const veteran: Player = {
    ...star,
    age: 36,
    salary: CONTRACT_BALANCE.maximumSalary,
    contractYears: 0,
    serviceYears: 15,
  };
  const club: Teams = {
    ...teams,
    tigers: {
      ...teams.tigers,
      fielders: teams.tigers.fielders.map((p) => (p.id === star.id ? veteran : p)),
    },
  };
  // A fixed draw: the veteran does not declare (the chance is low) and the club keeps them.
  const result = seeded(0.3, () => declareFreeAgents(club));
  const kept = result.teams.tigers.fielders.find((p) => p.id === star.id)!;
  assert.ok((kept.contractYears ?? 0) >= 2);
  assert.ok(kept.salary! < CONTRACT_BALANCE.maximumSalary);
  assert.ok(
    kept.salary! >= CONTRACT_BALANCE.maximumSalary * (1 - CONTRACT_BALANCE.reductionLimitHigh),
  );
});

test("the foreign market moves with the league's regulars, within its bounds", () => {
  const teams = league();
  assert.deepEqual(foreignMarketShift(), { fielders: 0, pitchers: 0 });
  const level = leagueRegularLevel(teams);
  const { reference, maximumShift } = FOREIGN_PLAYER_BALANCE.marketLevel;
  const shift = foreignMarketShift(teams);
  // A new league of generated rosters (below a settled world's level) gets the market's
  // floor at most.
  const { minimumShift } = FOREIGN_PLAYER_BALANCE.marketLevel;
  assert.equal(
    shift.fielders,
    Math.max(minimumShift, Math.min(maximumShift, level.fielders - reference.fielders)),
  );
  assert.equal(
    shift.pitchers,
    Math.max(minimumShift, Math.min(maximumShift, level.pitchers - reference.pitchers)),
  );
  // A league whose every player is far better: the market rises, by the bound at most.
  const strong = Object.fromEntries(
    (Object.keys(teams) as TeamKey[]).map((teamKey) => [
      teamKey,
      everyone(teams[teamKey], (p) => ({
        ...p,
        p: Object.fromEntries(
          Object.entries(p.p).map(([key, value]) => [
            key,
            typeof value === 'number' ? value + 45 : value,
          ]),
        ) as Player['p'],
      })),
    ]),
  ) as Teams;
  assert.deepEqual(foreignMarketShift(strong), { fielders: maximumShift, pitchers: maximumShift });
  // The same draws give a better market for the stronger league.
  const quality = (market: Player[]) =>
    market.reduce(
      (total, p) =>
        total +
        Object.values(p.p)
          .filter((v) => typeof v === 'number')
          .reduce((a, b) => a + (b as number), 0),
      0,
    );
  const plain = seeded(0.37, () => genForeignMarket(2030));
  const lifted = seeded(0.37, () => genForeignMarket(2030, strong));
  assert.ok(quality(lifted) > quality(plain));
});

test('a club on the youth policy drafts for the years ahead', () => {
  // 7b: the user's 若手・育成重視 policy steers おまかせ's draft. (Rebuilding CPU clubs do not
  // take the policy: in the long-term runs it made a bottom club worse the season after.)
  const teams = league();
  const youth: Team = { ...teams.carp, rosterPolicy: 'youth' };
  const prospect = teams.carp.fielders[0]!;
  const highSchool = { ...prospect, draftOrigin: '高卒' as const };
  const college = { ...prospect, draftOrigin: '大卒' as const };
  const industrial = { ...prospect, draftOrigin: '社会人' as const };
  assert.ok(youthPolicyDraftFit(youth, highSchool) > youthPolicyDraftFit(youth, college));
  assert.ok(youthPolicyDraftFit(youth, college) > youthPolicyDraftFit(youth, industrial));
  assert.ok(
    youthPolicyDraftFit(youth, { ...college, potentialClass: 'elite' }) >
      youthPolicyDraftFit(youth, { ...college, potentialClass: 'standard' }),
  );
  assert.equal(youthPolicyDraftFit(teams.carp, highSchool), 0);
});

test('trust above the middle eases back each season; below it, it is earned back', () => {
  const { center, rate } = TRUST_EASING;
  assert.equal(center, INITIAL_TRUST);
  assert.deepEqual(settleTrust(95, 15), {
    trust: 100 - Math.round((100 - center) * rate),
    bound: -10,
    eased: -Math.round((100 - center) * rate),
  });
  assert.deepEqual(settleTrust(40, -15), { trust: 25, bound: 0, eased: 0 });
  // A manager who keeps winning sits in the nineties, and one bad year still tells.
  let trust = 80;
  for (let season = 0; season < 6; season += 1) trust = settleTrust(trust, 15).trust;
  assert.ok(trust < 100 && trust >= 90, `steady S: ${trust}`);
  assert.ok(settleTrust(trust, -15).trust < 80);
});

test("the goal leans on last season's place as well as the roster", () => {
  const teams = seeded(0.42, () => assignAllActiveRosters(initTeams()));
  const first = (['giants', 'tigers', 'baystars', 'dragons', 'carp', 'swallows'] as TeamKey[]).find(
    (teamKey) => seasonExpectation(teams, teamKey, 2027).strengthRank === 1,
  )!;
  assert.equal(seasonExpectation(teams, first, 2027).targetRank, 1);
  // The best roster after a fifth-place season: asked for the Climax Series, not the pennant.
  const after5th = seasonExpectation(teams, first, 2027, undefined, 5);
  assert.equal(after5th.previousRank, 5);
  assert.equal(after5th.targetRank, 3);
  assert.equal(seasonExpectation(teams, first, 2027, undefined, 1).targetRank, 1);
});

test('a payroll over the budget costs trust in steps, and shows in the breakdown', () => {
  assert.equal(overspendTrust(100000, 100000), 0);
  assert.equal(overspendTrust(103000, 100000), 0);
  assert.equal(overspendTrust(104000, 100000), -2);
  assert.equal(overspendTrust(110000, 100000), -4);
  assert.equal(overspendTrust(160000, 100000), -8);
  const season = {
    grade: 'S',
    midTerm: { kind: 'climax', result: 'achieved', trust: 10 },
    trustSteps: { grade: 15, overspend: -2, bound: -13, eased: -6 },
  } as unknown as ManagerSeason;
  assert.equal(
    trustStepsText(season),
    'S評価+15・中期計画+10・予算超過-2・上限100で-13・期待の高まり-6',
  );
  assert.equal(trustStepsText({ grade: 'B' } as ManagerSeason), null);
});

test('a raise the budget ceiling blocks is granted as reserve', () => {
  const teams = league();
  const base = baseBudget('giants');
  const atCeiling: Team = {
    ...teams.giants,
    finance: { budget: budgetCeiling(), revenue: base, reserve: 0 },
  };
  const decided = ownerBudgetDecision(atCeiling, 0.04);
  assert.equal(financeOf(decided.team).budget, budgetCeiling());
  assert.ok(decided.reserveGrant > 0);
  assert.equal(financeOf(decided.team).reserve, decided.reserveGrant);
  assert.equal(effectiveBudget(decided.team), effectiveBudget(atCeiling) + decided.reserveGrant);
  // Below the ceiling the raise is the budget's; a cut grants nothing.
  const below: Team = { ...teams.giants, finance: { budget: base, revenue: base } };
  assert.equal(ownerBudgetDecision(below, 0.04).reserveGrant, 0);
  assert.equal(ownerBudgetDecision(atCeiling, -0.04).reserveGrant, 0);
  // At a difficulty's higher ceiling the same raise is budget.
  const easy = userFinanceRules('easy').budgetCeilingShare;
  assert.equal(ownerBudgetDecision(atCeiling, 0.04, easy).reserveGrant, 0);
});

test('a count plan the roster already meets is not the plan set', () => {
  const teams = assignAllActiveRosters(league());
  // Every player the club's own and young: both count plans are met before a game.
  const own = Object.fromEntries(
    (Object.keys(teams) as TeamKey[]).map((teamKey) => [
      teamKey,
      everyone(teams[teamKey], (p) => ({
        ...p,
        age: 23,
        originTeam: teamKey,
        signedVia: undefined,
        foreignProfile: undefined,
      })),
    ]),
  ) as Teams;
  for (const teamKey of Object.keys(own) as TeamKey[]) {
    assert.equal(countPlanAlreadyMet('homegrownCore', own[teamKey], teamKey), true);
    for (let year = 2026; year < 2060; year += 1) {
      const kind = midTermGoalFor(own, teamKey, year).kind;
      assert.ok(kind !== 'homegrownCore' && kind !== 'youthCore', `${teamKey} ${year}: ${kind}`);
    }
  }
  // Nobody the club's own: the plan can be set as before.
  const none = Object.fromEntries(
    (Object.keys(teams) as TeamKey[]).map((teamKey) => [
      teamKey,
      everyone(teams[teamKey], (p) => ({
        ...p,
        age: 31,
        originTeam: 'giants' === teamKey ? 'tigers' : 'giants',
      })),
    ]),
  ) as Teams;
  const kinds = new Set<string>();
  for (const teamKey of Object.keys(none) as TeamKey[])
    for (let year = 2026; year < 2060; year += 1)
      kinds.add(midTermGoalFor(none, teamKey, year).kind);
  assert.ok(kinds.has('homegrownCore'));
  assert.ok(kinds.has('youthCore'));
});
