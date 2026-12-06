import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, PACIFIC } from '../src/data';
import {
  baseBudget,
  clubPlanFor,
  compensationCost,
  configureRandom,
  cpuAutoSignMarket,
  declareFreeAgents,
  defaultClubFacilities,
  facilityUpkeep,
  finalizeCpuRosters,
  financeOf,
  initTeams,
  monetaryCompensation,
  payFacilityUpkeep,
  payMonetaryCompensation,
  postingFee,
  projectRenewals,
  renewContracts,
  resetRandom,
  resolveMlbDepartures,
  rosterIdsByTeam,
  salaryOf,
  teamPayroll,
  teamStrength,
  updateTeamFinances,
  winterRosterRoom,
  withTeamContractDefaults,
  type AccumulatedStats,
  type BatterStats,
  type ClubFacilitiesMap,
  type Player,
  type SeasonOutcome,
  type StandingRecord,
  type Team,
  type TeamKey,
  type Teams,
} from '../src/engine';
import { generateTradeOffers } from '../src/state/offseason';
import { protectedPartnerPlayerIds } from '../src/state/tradeProposal';
import { clubCoreIds, tradeRental, tradeValue } from '../src/state/tradeValue';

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

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => 1_700_000_000_000);
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const CLUBS: TeamKey[] = [...CENTRAL, ...PACIFIC];
const roster = (team: Team) => [...team.pitchers, ...team.fielders];

/** A league with contracts, and a season in which the strongest clubs won the most. */
function league(seed: number): { teams: Teams; outcome: SeasonOutcome } {
  const teams = withSeed(seed, () => withTeamContractDefaults(initTeams()));
  const ranked = [...CLUBS].sort((a, b) => teamStrength(teams[b]) - teamStrength(teams[a]));
  const standings = Object.fromEntries(
    ranked.map((teamKey, index) => {
      const w = 88 - index * 5;
      const record = {
        w,
        l: 140 - w,
        d: 3,
        g: 143,
        rs: 500,
        ra: 500,
        rank: (index % 6) + 1,
        pct: w / 140,
      } as StandingRecord;
      return [teamKey, record];
    }),
  ) as Record<TeamKey, StandingRecord>;
  return { teams, outcome: { standings } };
}

/** An MVP season: .318, 43 home runs over 600 plate appearances. */
function mvpLine(player: Player): BatterStats {
  return {
    type: 'bat',
    name: player.name,
    g: 143,
    pa: 600,
    ab: 525,
    h: 167,
    s: 92,
    d: 30,
    t: 2,
    hr: 43,
    bb: 70,
    k: 110,
    rbi: 120,
    sb: 5,
    cs: 2,
    bnt: 0,
    sf: 5,
    r: 100,
    hbp: 0,
    gdp: 10,
    e: 5,
  };
}

test("a player's season and his years of control move his trade value", () =>
  withSeed(1, () => {
    const teams = withTeamContractDefaults(initTeams());
    const star = roster(teams.giants)
      .filter((player) => !player.isP)
      .sort((a, b) => tradeValue(b) - tradeValue(a))[0]!;
    const stats: AccumulatedStats = { [star.id]: mvpLine(star) };
    assert.ok(tradeValue(star, stats) > tradeValue(star) * 1.2, 'an MVP season adds value');

    const signed: Player = { ...star, serviceYears: 2, contractYears: 3 };
    const leaving: Player = {
      ...star,
      serviceYears: 9,
      contractYears: 1,
      faExercisedAt: undefined,
    };
    assert.equal(tradeRental(signed), false);
    assert.equal(tradeRental(leaving), true);
    assert.ok(tradeValue(leaving) < tradeValue(signed), 'one season left is worth less');
  }));

test('a contending club keeps its core out of the offers it makes', () => {
  let contenders = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { teams, outcome } = league(seed);
    for (const user of ['giants', 'hawks'] as TeamKey[]) {
      for (const offer of generateTradeOffers(teams, user, { outcome })) {
        const club = teams[offer.fromTeam];
        const plan = clubPlanFor(club, outcome).mode;
        if (plan !== 'contend') continue;
        contenders += 1;
        const core = clubCoreIds(club, 'contend', (player) => tradeValue(player));
        for (const player of offer.give)
          assert.ok(!core.has(player.id), `${offer.fromTeam} offered ${player.name}`);
      }
    }
  }
  assert.ok(contenders > 0, 'some contending clubs made offers');
});

test("a contending club's MVP is neither offered nor open to a proposal", () => {
  for (const seed of [1, 2, 3]) {
    const { teams, outcome } = league(seed);
    // The strongest club contends; its MVP is a 26-year-old fielder, good but not its best by
    // OVR, so only his season marks him out.
    const contender = CLUBS.find((key) => clubPlanFor(teams[key], outcome).mode === 'contend')!;
    const club = teams[contender];
    const fielders = [...club.fielders].sort((a, b) => tradeValue(b) - tradeValue(a));
    const mvp = { ...fielders[3]!, age: 26 };
    const withMvp: Teams = {
      ...teams,
      [contender]: {
        ...club,
        fielders: club.fielders.map((player) => (player.id === mvp.id ? mvp : player)),
      },
    };
    const stats: AccumulatedStats = { [mvp.id]: mvpLine(mvp) };
    for (const user of CLUBS.filter((key) => key !== contender)) {
      for (const offer of generateTradeOffers(withMvp, user, { outcome, seasonStats: stats }))
        assert.ok(
          !offer.give.some((player) => player.id === mvp.id),
          `${contender} offered its MVP to ${user}`,
        );
    }
    assert.ok(protectedPartnerPlayerIds(withMvp[contender], outcome, stats).has(mvp.id));
  }
});

/** A star ready for MLB: OVR far above the bar, posting age, posting service, no FA rights. */
function postingStar(player: Player): Player {
  const p = Object.fromEntries(
    Object.entries(player.p).map(([key, value]) => [key, typeof value === 'number' ? 110 : value]),
  ) as Player['p'];
  return { ...player, p, age: 26, serviceYears: 7, contractYears: 1, faExercisedAt: undefined };
}

test('a CPU club that posts a star takes the transfer fee into its reserve', () =>
  withSeed(21, () => {
    const teams = withTeamContractDefaults(initTeams());
    const star = postingStar(teams.hawks.fielders[0]!);
    const league: Teams = {
      ...teams,
      hawks: {
        ...teams.hawks,
        fielders: teams.hawks.fielders.map((player) => (player.id === star.id ? star : player)),
      },
    };
    const reserveBefore = financeOf(league.hawks).reserve ?? 0;
    // Every draw says yes: whoever can go, goes.
    configureRandom(
      () => 0,
      () => 1_700_000_000_000,
    );
    const result = resolveMlbDepartures(league, { year: 2026, consentWithheldBy: null });
    const posted = result.departures.filter(
      (entry) => entry.teamKey === 'hawks' && entry.route === 'posting',
    );
    assert.ok(
      posted.some((entry) => entry.player.id === star.id),
      'the star was posted',
    );
    const fees = posted.reduce((total, entry) => total + postingFee(entry.player), 0);
    assert.equal(financeOf(result.teams.hawks).reserve ?? 0, reserveBefore + fees);
  }));

test('a one-off cost paid from the budget does not lower the budgets after it', () => {
  const teams = withTeamContractDefaults(initTeams());
  const outcome: SeasonOutcome = {
    standings: Object.fromEntries(
      CLUBS.map((key) => [key, { w: 70, l: 70, d: 3, g: 143 } as StandingRecord]),
    ) as Record<TeamKey, StandingRecord>,
  };
  // A club with no reserve and its facilities two levels up: the upkeep comes out of the
  // budget every year.
  const facilities: ClubFacilitiesMap = {
    ...(Object.fromEntries(
      CLUBS.map((key) => [key, defaultClubFacilities(teams[key])]),
    ) as ClubFacilitiesMap),
    giants: { scouting: 3, farm: 3, medical: 3 },
  };
  let league: Teams = {
    ...teams,
    giants: { ...teams.giants, finance: { ...financeOf(teams.giants), reserve: 0 } },
  };
  const upkeep = facilityUpkeep(facilities.giants);
  assert.ok(upkeep > 0);
  let revenue = 0;
  for (let year = 0; year < 25; year += 1) {
    league = updateTeamFinances(league, outcome);
    revenue = financeOf(league.giants).revenue;
    // No reserve carried over: what is unused goes nowhere, and the upkeep is all budget.
    league = {
      ...league,
      giants: { ...league.giants, finance: { ...financeOf(league.giants), reserve: 0 } },
    };
    league = payFacilityUpkeep(league, facilities).teams;
  }
  const budget = financeOf(league.giants).budget;
  // Settled at the revenue less one year's upkeep (before: less upkeep / 0.38).
  assert.ok(
    Math.abs(budget - (revenue - upkeep)) <= baseBudget('giants') * 0.01,
    `budget ${budget}, revenue ${revenue}, upkeep ${upkeep}`,
  );
  assert.ok(defaultClubFacilities(league.giants));
});

test('the winter plans on next season’s payroll, with the 契約更改 to come', () =>
  withSeed(22, () => {
    const teams = withTeamContractDefaults(initTeams());
    // Two players whose contracts ran out this season, one of them after a fine season.
    const [first, second] = teams.carp.fielders;
    const expired: Teams = {
      ...teams,
      carp: {
        ...teams.carp,
        fielders: teams.carp.fielders.map((player) =>
          player.id === first!.id || player.id === second!.id
            ? { ...player, contractYears: 0, salary: 300 }
            : player,
        ),
      },
    };
    const stats: AccumulatedStats = { [first!.id]: mvpLine(first!) };
    const projected = projectRenewals(expired, stats);
    const estimate = (id: string) =>
      projected.carp.fielders.find((player) => player.id === id)!.renewalEstimate;
    assert.ok((estimate(first!.id) ?? 0) > 300, 'a raise is expected');
    assert.ok(estimate(second!.id) != null);
    assert.ok(teamPayroll(projected.carp) > teamPayroll(expired.carp), 'the payroll counts it');

    const renewed = renewContracts(projected, stats);
    for (const player of [...renewed.carp.pitchers, ...renewed.carp.fielders])
      assert.equal(player.renewalEstimate, undefined, 'gone once renewed');
    const signed = renewed.carp.fielders.find((player) => player.id === first!.id)!;
    assert.equal(salaryOf(signed), estimate(first!.id), 'the estimate is what he signs for');
  }));

test('金銭補償 moves money from one club to the other, none is made', () =>
  withSeed(23, () => {
    const teams = withTeamContractDefaults(initTeams());
    const freeAgent: Player = {
      ...teams.tigers.pitchers[0]!,
      faFrom: 'tigers',
      faRank: 'A',
      salary: 29000,
      ask: 4200,
    };
    const amount = monetaryCompensation(freeAgent);
    assert.ok(Math.abs(amount - 29000 * 0.8) <= 500, `${amount}: 80% of the old salary`);
    const total = (league: Teams) =>
      CLUBS.reduce((sum, key) => {
        const finance = financeOf(league[key]);
        return sum + finance.budget + (finance.reserve ?? 0);
      }, 0);
    const poor: Teams = {
      ...teams,
      hawks: { ...teams.hawks, finance: { ...financeOf(teams.hawks), reserve: 1000 } },
    };
    const paid = payMonetaryCompensation(poor, 'tigers', 'hawks', freeAgent);
    assert.equal(total(paid), total(poor), 'what one club pays, the other receives');
    assert.equal(financeOf(paid.hawks).reserve, 0);
    assert.equal(financeOf(paid.hawks).spentFromBudget, amount - 1000);
    assert.equal(financeOf(paid.tigers).compensation, amount);
  }));

test('no CPU club signs a veteran whose 金銭補償 it could not pay', () =>
  withSeed(24, () => {
    const teams = withTeamContractDefaults(initTeams());
    const veteran: Player = {
      ...teams.tigers.fielders[0]!,
      age: 37,
      faFrom: 'tigers',
      faRank: 'A',
      salary: 29000,
      ask: 4200,
    };
    // Every club has room for his salary, none for the compensation on top of it.
    const roomFor = (team: Team): Team => ({
      ...team,
      finance: { ...financeOf(team), reserve: 0, budget: teamPayroll(team) + 6000 },
    });
    const league = Object.fromEntries(
      CLUBS.map((key) => [key, roomFor(teams[key])]),
    ) as unknown as Teams;
    assert.ok(compensationCost(veteran, 'hawks') > 6000);
    assert.equal(compensationCost(veteran, 'tigers'), 0, 'his own club owes nothing');
    const result = cpuAutoSignMarket(league, [veteran], 'fa', null);
    for (const key of CLUBS.filter((key) => key !== 'tigers'))
      assert.ok(
        !result.teams[key].fielders.some((player) => player.id === veteran.id),
        `${key} signed him`,
      );
  }));

test("the user's club is never extended behind the user's back", () =>
  withSeed(25, () => {
    const teams = withTeamContractDefaults(initTeams());
    // Every club's best players hold FA rights and their contracts are up.
    const ripe = (team: Team): Team => ({
      ...team,
      fielders: team.fielders.map((player) => ({
        ...player,
        serviceYears: 9,
        contractYears: 0,
        faExercisedAt: undefined,
      })),
    });
    const league = Object.fromEntries(
      CLUBS.map((key) => [key, ripe(teams[key])]),
    ) as unknown as Teams;
    // Nobody declares (the first draw is high), and every extension draw says yes.
    let draw = 0;
    configureRandom(
      () => (draw++ % 2 === 0 ? 0.999 : 0),
      () => 1_700_000_000_000,
    );
    const result = declareFreeAgents(league, { userTeam: 'giants' });
    const extended = (key: TeamKey) =>
      result.teams[key].fielders.filter((player) => (player.contractYears ?? 0) > 0).length;
    assert.equal(extended('giants'), 0);
    assert.ok(CLUBS.some((key) => key !== 'giants' && extended(key) > 0));
  }));

test('a CPU club keeps the players it took this winter when it trims its roster', () =>
  withSeed(26, () => {
    const teams = withTeamContractDefaults(initTeams());
    const opening = roster(teams.lions).map((player) => player.id);
    // Six weak arms join this winter; the club must then cut six pitchers.
    const joined = teams.lions.pitchers.slice(0, 6).map((player, index) => ({
      ...player,
      id: `${player.id}-joined-${index}`,
      age: 30,
      p: { ...player.p, vel: 120, ctrl: 20, stam: 20, nobi: 20, fld: 20 },
    }));
    const league: Teams = {
      ...teams,
      lions: { ...teams.lions, pitchers: [...teams.lions.pitchers, ...joined] },
    };
    const target = teams.lions.pitchers.length;
    const result = finalizeCpuRosters(league, {
      targetPitchers: target,
      targetFielders: teams.lions.fielders.length,
      openingRosters: { lions: opening },
    });
    const kept = new Set(result.teams.lions.pitchers.map((player) => player.id));
    for (const player of joined) assert.ok(kept.has(player.id), `${player.id} was cut`);
  }));

test('a CPU club signs a player in the winter only if it has room for him after the draft', () =>
  withSeed(27, () => {
    const lions = withTeamContractDefaults(initTeams()).lions;
    const openingRosters = { lions: roster(lions).map((player) => player.id) };
    const base = lions.pitchers[0];
    // Since 7a each pitch's 制球 counts toward the walks and moves with the overall 制球,
    // so the pitches carry the pitcher's own.
    const pitchesAt = (ctl: number) => base.p.pitches?.map((pitch) => ({ ...pitch, ctl }));
    const veteran: Player = {
      ...base,
      id: 'market-veteran',
      age: 35,
      p: { ...base.p, vel: 120, ctrl: 20, stam: 20, nobi: 20, fld: 20, pitches: pitchesAt(20) },
    };
    const ace: Player = {
      ...base,
      id: 'market-ace',
      age: 28,
      p: { ...base.p, vel: 158, ctrl: 90, stam: 90, nobi: 90, fld: 80, pitches: pitchesAt(90) },
    };
    // Two places left on the staff and three pitchers to draft: a signing costs a player.
    const full = winterRosterRoom({
      targetPitchers: lions.pitchers.length + 2,
      openingRosters,
    });
    assert.equal(full(lions, veteran), false);
    assert.equal(full(lions, ace), true);
    // With room after the draft, the club may sign him all the same.
    const open = winterRosterRoom({
      targetPitchers: lions.pitchers.length + 10,
      openingRosters,
    });
    assert.equal(open(lions, veteran), true);
    // A club with no room does not bid.
    const market = [{ ...veteran, tk: 'FA' as const, ask: 500, askYears: 1 }];
    const teams = withTeamContractDefaults(initTeams());
    const result = cpuAutoSignMarket(teams, market, 'fa', null, undefined, undefined, {
      hasRoom: () => false,
    });
    assert.equal(result.remaining.length, 1);
  }));

test("a club's own declared free agents count as its players when the winter's cuts come", () => {
  const teams = withTeamContractDefaults(initTeams());
  const declared = { ...teams.lions.fielders[0], faFrom: 'lions' as const };
  const without: Teams = {
    ...teams,
    lions: {
      ...teams.lions,
      fielders: teams.lions.fielders.filter((player) => player.id !== declared.id),
    },
  };
  assert.ok(rosterIdsByTeam(without, [declared]).lions.includes(declared.id));
  assert.ok(!rosterIdsByTeam(without, [declared]).hawks.includes(declared.id));
});
