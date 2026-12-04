import assert from 'node:assert/strict';
import test from 'node:test';

import { FINANCE_BALANCE } from '../src/data';
import {
  accrueServiceTime,
  calcOVR,
  committedPayroll,
  configureRandom,
  CONTRACT_EXTENSION_BALANCE,
  createBatterStats,
  declareFreeAgents,
  extensionBudget,
  extensionDemand,
  extensionEligible,
  extensionOfferSalary,
  extensionStatus,
  formatManYen,
  generateSchedule,
  initTeams,
  isForeignPlayer,
  marketSalary,
  openOffseason,
  reductionLimit,
  renewalFloorSalary,
  renewalSalary,
  renewContracts,
  resetRandom,
  respondToExtension,
  roundSalary,
  teamPayroll,
  withTeamContractDefaults,
  type BatterStats,
  type Player,
  type Team,
  type TeamKey,
  type Teams,
} from '../src/engine';
import {
  loadGameFromSlot,
  migrateSaveData,
  migrateTeamsSpecialSchema,
  saveGameToSlot,
  type StorageBackend,
} from '../src/state/storage';
import {
  budgetAllowanceText,
  demandMoodText,
  extensionFactorLabel,
  OVER_BUDGET_TEXT,
} from '../src/components/widgets/contractExtensionModel';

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

const ovr = (player: Player) => calcOVR(player, player.isP ? undefined : player.pos);
const YEAR = 2027;
const OWN: TeamKey = 'giants';

function freshTeams(seed = 21): Teams {
  configureRandom(mulberry32(seed), () => 1_700_000_000_000);
  try {
    return withTeamContractDefaults(initTeams());
  } finally {
    resetRandom();
  }
}

/** A Japanese regular in the last year of his contract, one season short of FA rights. */
function finalYear(player: Player, overrides: Partial<Player> = {}): Player {
  const prepared: Player = {
    ...player,
    age: 28,
    draftOrigin: '大卒',
    serviceYears: 6,
    faExercisedAt: undefined,
    contractYears: 1,
    ...overrides,
  };
  // Paid like a player one season before free agency: below his market value.
  return { ...prepared, salary: overrides.salary ?? roundSalary(marketSalary(prepared) * 0.85) };
}

function withPlayer(team: Team, player: Player): Team {
  const swap = (players: Player[]) =>
    players.map((candidate) => (candidate.id === player.id ? player : candidate));
  return { ...team, pitchers: swap(team.pitchers), fielders: swap(team.fielders) };
}

/** A club with plenty of budget room, so only the factors under test move the demand. */
function richClub(team: Team): Team {
  return { ...team, finance: { budget: teamPayroll(team) + 300000, revenue: 300000 } };
}

function setup(pick: (players: Player[]) => Player, overrides: Partial<Player> = {}) {
  const teams = freshTeams();
  const domestic = teams[OWN].fielders.filter((player) => !isForeignPlayer(player));
  const player = finalYear(pick(domestic), overrides);
  const team = richClub(withPlayer(teams[OWN], player));
  return { teams: { ...teams, [OWN]: team }, team, player };
}

const ordinary = (players: Player[]) =>
  players.find((player) => ovr(player) >= 55 && ovr(player) < 75) ?? players[0]!;
const best = (players: Player[]) => [...players].sort((a, b) => ovr(b) - ovr(a))[0]!;

const offer = (team: Team, player: Player, years: number, percent: number, winPct = 0.5) =>
  respondToExtension(team, player, { years, percent }, { year: YEAR, winPct });

test('only an own Japanese player in his final year, with FA rights by the winter, is eligible', () => {
  const { player } = setup(ordinary);
  assert.equal(extensionEligible(player), true);
  assert.equal(extensionStatus(player, YEAR), 'open');
  assert.equal(extensionEligible({ ...player, contractYears: 2 }), false);
  assert.equal(extensionEligible({ ...player, serviceYears: 5 }), false);
  assert.equal(
    extensionEligible({
      ...player,
      foreignProfile: {
        origin: 'アメリカ',
        arrivalYear: 2025,
        contractYearsRemaining: 1,
        npbSeasons: 2,
        adaptationFactor: 1,
      },
    }),
    false,
  );
});

test('the required share: 95% of market value, moved by the declaration factors', () => {
  const { team, player } = setup(ordinary);
  const preferred = extensionDemand(team, player, 0.5, 4).preferredYears;
  assert.equal(preferred, 4, 'a 28-year-old wants the longest deal');
  const base = extensionDemand(team, player, 0.5, preferred);
  assert.equal(base.requiredPercent, CONTRACT_EXTENSION_BALANCE.baseRequiredPercent);
  assert.deepEqual(base.factors, []);

  assert.equal(extensionDemand(team, player, 0.44, 4).requiredPercent, 105, 'losing club');
  assert.equal(extensionDemand(team, player, 0.45, 4).requiredPercent, 95, 'not yet losing');
  assert.equal(extensionDemand(team, player, 0.5, 2).requiredPercent, 101, 'two years short');

  const veteran = { ...player, age: 34 };
  const veteranDemand = extensionDemand(team, veteran, 0.5, 2);
  assert.equal(veteranDemand.preferredYears, 2);
  assert.equal(veteranDemand.requiredPercent, 85);

  const tight = { ...team, finance: { budget: teamPayroll(team), revenue: 0 } };
  assert.equal(extensionDemand(tight, player, 0.5, 4).requiredPercent, 100, 'tight budget');

  const star = setup(best);
  assert.ok(ovr(star.player) >= 80, 'the best regular is a star');
  const starDemand = extensionDemand(star.team, star.player, 0.5, 4);
  assert.ok(starDemand.factors.some((factor) => factor.id === 'star'));
});

test('boundaries: accept at the required share, consider within 8 points, refuse below', () => {
  const { team, player } = setup(ordinary);
  const accepted = offer(team, player, 4, 95);
  assert.equal(accepted.response, 'accept');
  assert.deepEqual(accepted.player.extension, {
    years: 4,
    salary: extensionOfferSalary(player, 95),
    agreedYear: YEAR,
  });
  assert.equal(extensionStatus(accepted.player, YEAR), 'agreed');

  for (const percent of [94, 87]) {
    const considered = offer(team, player, 4, percent);
    assert.equal(considered.response, 'consider', `${percent}%`);
    assert.equal(considered.player, player, 'a considered offer changes nothing');
  }
  const refused = offer(team, player, 4, 86);
  assert.equal(refused.response, 'refuse');
  assert.equal(refused.player.extensionRefusedYear, YEAR);
  assert.equal(refused.player.extension, undefined);
});

test('the answer is deterministic and draws no random numbers', () => {
  const { team, player } = setup(ordinary);
  configureRandom(
    () => {
      throw new Error('respondToExtension must not draw');
    },
    () => 0,
  );
  try {
    const first = offer(team, player, 3, 100);
    const second = offer(team, player, 3, 100);
    assert.deepEqual(first, second);
  } finally {
    resetRandom();
  }
});

test('a refusal locks negotiation for the rest of the season', () => {
  const { team, player } = setup(ordinary);
  const refused = offer(team, player, 4, 80).player;
  assert.equal(extensionStatus(refused, YEAR), 'refused');
  const retry = offer(team, refused, 4, 130);
  assert.equal(retry.response, 'unavailable');
  assert.equal(retry.player, refused);
  // The lock belongs to the season: the winter clears it with the contract.
  const [cleared] = accrueServiceTime({ ...freshTeams(), [OWN]: withPlayer(team, refused) }, {})[
    OWN
  ].fielders.filter((candidate) => candidate.id === player.id);
  assert.equal(cleared?.extensionRefusedYear, undefined);
});

test('an offer the budget cannot carry is refused by the club before the player answers', () => {
  const { team, player } = setup(ordinary);
  // Payroll already uses the whole budget, overspend allowance included.
  const fullBudget = Math.ceil(teamPayroll(team) / (1 + FINANCE_BALANCE.overspendAllowance));
  const atBudget: Team = { ...team, finance: { budget: fullBudget, revenue: 0 } };
  const salary = extensionOfferSalary(player, 130);
  assert.ok(salary > (player.salary ?? 0));
  const budget = extensionBudget(atBudget, player, salary);
  assert.equal(budget.affordable, false);
  assert.ok(budget.roomAfter < budget.roomBefore);
  const result = offer(atBudget, player, 4, 130);
  assert.equal(result.response, 'overBudget');
  assert.equal(result.player, player, 'no lock: the club, not the player, said no');
  // A pay cut always fits the budget the current salary already fits.
  assert.equal(extensionBudget(atBudget, player, (player.salary ?? 0) - 100).affordable, true);
});

test('the offer form says when an over-budget offer is still within the allowance', () => {
  const budget = 300_000;
  const allowance = budget * FINANCE_BALANCE.overspendAllowance;
  const line = (roomAfter: number, affordable: boolean) =>
    budgetAllowanceText({ budget, roomBefore: 1_000, roomAfter, affordable });
  assert.equal(line(500, true), null, 'under budget: nothing to explain');
  // Over budget but inside the 3%: the button allows it, and so does the text.
  const within = line(-allowance / 2, true);
  assert.match(
    within ?? '',
    /^予算の3%（[^）]+）以内の超過は認められるため、この条件で提示できます。$/,
  );
  const beyond = line(-allowance * 2, false);
  assert.match(beyond ?? '', /を上回るため、この条件は提示できません。$/);
  assert.match(OVER_BUDGET_TEXT, /予算の103%/);
});

test('agreed extensions count against the budget of the next offer', () => {
  const { team, player } = setup(ordinary);
  const agreed = offer(team, player, 4, 120).player;
  const club = withPlayer(team, agreed);
  assert.equal(
    committedPayroll(club),
    teamPayroll(club) - (player.salary ?? 0) + (agreed.extension?.salary ?? 0),
  );
});

test('an invalid offer is not answered', () => {
  const { team, player } = setup(ordinary);
  assert.equal(offer(team, player, 5, 100).response, 'unavailable');
  assert.equal(offer(team, player, 1, 100).response, 'unavailable');
  assert.equal(offer(team, player, 3, 79).response, 'unavailable');
  assert.equal(offer(team, player, 3, 131).response, 'unavailable');
  assert.equal(offer(team, player, 3, 97.5).response, 'unavailable');
});

test('the extension takes effect in accrueServiceTime, before the FA declaration', () => {
  const { teams, player } = setup(ordinary);
  const declaring = { ...player, serviceYears: 7 };
  const agreed = offer(teams[OWN], declaring, 3, 110).player;
  const salary = agreed.extension?.salary ?? 0;
  const prepared = { ...teams, [OWN]: withPlayer(teams[OWN], agreed) };

  const served = accrueServiceTime(prepared, {});
  const signed = served[OWN].fielders.find((candidate) => candidate.id === player.id)!;
  assert.equal(signed.contractYears, 3);
  assert.equal(signed.salary, salary);
  assert.equal(signed.extension, undefined);

  // Every declaration roll would succeed; the extended player is not even rolled for.
  configureRandom(
    () => 0,
    () => 0,
  );
  try {
    const declared = declareFreeAgents(served).declared.map((candidate) => candidate.id);
    assert.equal(declared.includes(player.id), false);
    const control = accrueServiceTime({ ...teams, [OWN]: withPlayer(teams[OWN], declaring) }, {});
    assert.equal(
      declareFreeAgents(control).declared.some((p) => p.id === player.id),
      true,
    );
  } finally {
    resetRandom();
  }

  // Through the whole opening of the winter, then the renewals at its end.
  configureRandom(mulberry32(77), () => 1_700_000_000_000);
  try {
    const opened = openOffseason(prepared, { year: YEAR, userTeam: OWN });
    const kept = opened.teams[OWN].fielders.find((candidate) => candidate.id === player.id);
    assert.ok(kept, 'he stays with the club');
    assert.equal(kept.contractYears, 3);
    assert.equal(kept.salary, salary);
    assert.equal(
      opened.declared.some((candidate) => candidate.id === player.id),
      false,
    );
    const renewed = renewContracts(opened.teams)[OWN].fielders.find((c) => c.id === player.id);
    assert.equal(renewed?.salary, salary, 'a multi-year deal keeps its terms');
  } finally {
    resetRandom();
  }
});

/** A declining veteran in his final year, paid `multiple` times his market value. */
function overpaidVeteran(multiple: number) {
  const base = setup(ordinary, { age: 36 });
  const player = { ...base.player, salary: roundSalary(marketSalary(base.player) * multiple) };
  const team = richClub(withPlayer(base.team, player));
  return { team, player };
}

/** Every valid offer, each to the player as he is (no refusal lock carried over). */
const everyOffer = (team: Team, player: Player) =>
  Array.from({ length: 3 }, (_, index) => index + CONTRACT_EXTENSION_BALANCE.minimumYears).flatMap(
    (years) =>
      Array.from({ length: 51 }, (_, index) => index + 80).map((percent) => ({
        years,
        percent,
        result: offer(team, player, years, percent),
      })),
  );

/** The smallest whole share of market value whose offer reaches `salary`. */
const percentReaching = (player: Player, salary: number) => {
  let percent = 1;
  while (extensionOfferSalary(player, percent) < salary) percent += 1;
  return percent;
};

test('an extension never pays a declining veteran less than his renewal could (減額制限)', () => {
  const { team, player } = overpaidVeteran(3.5);
  assert.equal(extensionEligible(player), true);
  const floor = renewalFloorSalary(player)!;
  const limit = reductionLimit(player.salary!);
  assert.equal(floor, roundSalary(player.salary! * (1 - limit)));
  // The worst renewal this winter, a dreadful season at a club over budget, pays the floor.
  const dreadful: BatterStats = {
    ...createBatterStats(player.name),
    g: 120,
    pa: 420,
    ab: 400,
    h: 40,
    s: 40,
    d: 0,
    t: 0,
    hr: 0,
    bb: 5,
    k: 150,
    rbi: 10,
    sb: 0,
    cs: 0,
    bnt: 0,
    sf: 0,
  };
  assert.equal(renewalSalary(player, dreadful, FINANCE_BALANCE.minimumRenewalFactor), floor);

  const demand = extensionDemand(team, player, 0.5, 2);
  assert.equal(demand.minimumSalary, floor);
  assert.equal(demand.requiredPercent, percentReaching(player, floor));
  assert.ok(demand.requiredPercent > CONTRACT_EXTENSION_BALANCE.maximumOfferPercent);
  const factor = demand.factors.find((entry) => entry.id === 'currentSalary');
  assert.ok(factor && factor.percent > 0, 'his current pay, not market share, sets his number');
  assert.equal(
    extensionFactorLabel(factor, demand),
    `減額制限を超える減額には応じない（${formatManYen(floor)}以上）`,
  );
  assert.equal(
    demandMoodText(demand.requiredPercent),
    '提示できる上限（市場価値の130%）でも、本人の希望に届きません。',
  );

  // No offer reaches 3.5x pay less 40%: nothing is accepted, nor held out as close.
  const answers = everyOffer(team, player);
  assert.deepEqual([...new Set(answers.map((answer) => answer.result.response))], ['refuse']);
});

test('a veteran paid above his market value signs at his floor, and not below it', () => {
  const { team, player } = overpaidVeteran(1.5);
  const floor = renewalFloorSalary(player)!;
  const years = extensionDemand(team, player, 0.5, 2).preferredYears;
  const demand = extensionDemand(team, player, 0.5, years);
  const floorPercent = percentReaching(player, floor);
  const fromFactors = demand.factors
    .filter((entry) => entry.id !== 'currentSalary')
    .reduce<number>(
      (total, entry) => total + entry.percent,
      CONTRACT_EXTENSION_BALANCE.baseRequiredPercent,
    );
  assert.ok(floorPercent > fromFactors, 'the market share alone would cut him past the limit');
  assert.ok(floorPercent <= CONTRACT_EXTENSION_BALANCE.maximumOfferPercent);
  assert.equal(demand.requiredPercent, floorPercent);

  const signed = offer(team, player, years, floorPercent);
  assert.equal(signed.response, 'accept');
  assert.ok(signed.salary >= floor);
  assert.equal(offer(team, player, years, floorPercent - 1).response, 'consider');
  for (const answer of everyOffer(team, player))
    if (answer.result.response === 'accept') assert.ok(answer.result.salary >= floor);
});

test('market value is the reference for every offer', () => {
  const { player } = setup(ordinary);
  const market = marketSalary(player);
  assert.equal(extensionOfferSalary(player, 100), market);
  assert.ok(extensionOfferSalary(player, 80) < market);
  assert.ok(extensionOfferSalary(player, 130) > market);
});

test('extension fields survive a save round trip and malformed ones are dropped', async () => {
  const values = new Map<string, string>();
  const backend: StorageBackend = {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
  const { teams, player } = setup(ordinary);
  const [other] = teams[OWN].fielders.filter((candidate) => candidate.id !== player.id);
  const agreed = { ...player, extension: { years: 3, salary: 12000, agreedYear: YEAR } };
  const refused = { ...other!, extensionRefusedYear: YEAR };
  const prepared = {
    ...teams,
    [OWN]: withPlayer(withPlayer(teams[OWN], agreed), refused),
  };
  const save = migrateSaveData({
    teams: prepared,
    playerTeam: OWN,
    viewTeam: OWN,
    season: { year: YEAR, schedule: generateSchedule(YEAR, { rainoutRate: 0, maxRainouts: 0 }) },
    lineup: [],
  });
  assert.ok(save);
  assert.equal(await saveGameToSlot(save, 1, backend), true);
  const loaded = await loadGameFromSlot(1, backend);
  const find = (id: string) => loaded?.teams[OWN].fielders.find((candidate) => candidate.id === id);
  assert.deepEqual(find(player.id)?.extension, { years: 3, salary: 12000, agreedYear: YEAR });
  assert.equal(find(other!.id)?.extensionRefusedYear, YEAR);

  const broken = migrateTeamsSpecialSchema({
    ...prepared,
    [OWN]: withPlayer(
      withPlayer(prepared[OWN], {
        ...agreed,
        extension: { years: 'three', salary: -1 } as unknown as Player['extension'],
      }),
      { ...refused, extensionRefusedYear: 'soon' as unknown as number },
    ),
  });
  const brokenAgreed = broken?.[OWN].fielders.find((candidate) => candidate.id === player.id);
  const brokenRefused = broken?.[OWN].fielders.find((candidate) => candidate.id === other!.id);
  assert.equal(brokenAgreed && 'extension' in brokenAgreed, false);
  assert.equal(brokenRefused && 'extensionRefusedYear' in brokenRefused, false);
});
