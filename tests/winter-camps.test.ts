// Phase 3c-5: the winter training every club runs, with the same limits for all; and the
// facilities' upkeep, which keeps the clubs from all ending at the top level.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyAutoWinterCamps,
  applyClubCoachingBonus,
  applyCpuWinterDevelopment,
  applyMentorshipPair,
  applySkillLabChallenge,
  availableSkillLabOptions,
  autoMentorshipPairs,
  autoSkillLabPlan,
  configureRandom,
  cpuAutoUpgradeFacilities,
  facilityUpkeep,
  initAllClubFacilities,
  initTeams,
  mentorshipBlock,
  payFacilityUpkeep,
  resetRandom,
  SKILL_LAB_LIMITS,
  skillLabBlock,
  standardCoachingStaff,
  teamPayroll,
  type ClubFacilitiesMap,
  type Player,
  type Team,
  type Teams,
} from '../src/engine';
import { facilityUpkeepNotice } from '../src/state/runtime';
import { applyWinterDevelopment, winterDevelopmentNotices } from '../src/state/winterDevelopment';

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

function seededTeams(seed: number): Teams {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return initTeams();
  } finally {
    resetRandom();
  }
}

/** Run with a main RNG that counts its draws, to show a step never touches it. */
function countingDraws<T>(run: () => T): { value: T; draws: number } {
  let draws = 0;
  configureRandom(
    () => {
      draws += 1;
      return 0.5;
    },
    () => Date.UTC(2026, 0, 1),
  );
  try {
    return { value: run(), draws };
  } finally {
    resetRandom();
  }
}

function batter(overrides: Partial<Player> = {}): Player {
  return {
    id: 'lab-bat',
    name: '若葉 健太',
    age: 22,
    tk: 'giants',
    isP: false,
    pos: '遊撃手',
    positions: [{ pos: '遊撃手', apt: 100 }],
    mat: '通常',
    hand: { th: '右', bat: '左' },
    p: { cf: 58, cb: 56, pw: 60, dc: 55, sp: 68, df: 62, arm: 64, bnt: 50, stam: 65 },
    pot: { cf: 78, cb: 76, pw: 80, dc: 74, sp: 82, df: 78, arm: 76, stam: 75 },
    trainPolicy: 'balanced',
    activeRoster: false,
    ...overrides,
  };
}

const allPlayers = (team: Team): Player[] => [...team.pitchers, ...team.fielders];

function withFinance(team: Team, reserve: number, surplus: number): Team {
  return {
    ...team,
    finance: {
      budget: teamPayroll(team) + surplus,
      revenue: teamPayroll(team) + surplus,
      reserve,
    },
  };
}

test('every club pays its facilities upkeep from the reserve first', () => {
  const teams = seededTeams(3501);
  const facilities: ClubFacilitiesMap = initAllClubFacilities(teams);
  facilities.giants = { scouting: 3, farm: 2, medical: 1 };
  const rich = { ...teams, giants: withFinance(teams.giants, 20_000, 0) };
  const paid = payFacilityUpkeep(rich, facilities);
  const record = paid.records.find((entry) => entry.teamKey === 'giants');
  assert.equal(record?.paid, facilityUpkeep(facilities.giants));
  assert.equal(record?.paid, 1500 + 600);
  assert.deepEqual(record?.downgraded, []);
  assert.equal(paid.teams.giants.finance?.reserve, 20_000 - 2100);
  assert.equal(paid.teams.giants.finance?.budget, rich.giants.finance?.budget);
  assert.deepEqual(paid.facilitiesMap.giants, facilities.giants);
});

test('a club that cannot pay lets its highest department slip, one level at a time', () => {
  const teams = seededTeams(3502);
  const facilities: ClubFacilitiesMap = initAllClubFacilities(teams);
  facilities.giants = { scouting: 5, farm: 5, medical: 4 };
  const broke = { ...teams, giants: withFinance(teams.giants, 0, 0) };
  const paid = payFacilityUpkeep(broke, facilities);
  const record = paid.records.find((entry) => entry.teamKey === 'giants')!;
  assert.ok(record.downgraded.length > 0);
  // The first step takes the dearest department down: scouting on the tie at Lv5.
  assert.deepEqual(record.downgraded[0], { dept: 'scouting', from: 5, to: 4 });
  const after = paid.facilitiesMap.giants;
  assert.ok(facilityUpkeep(after) <= (broke.giants.finance?.budget ?? 0) * 0.03 + 1);
  assert.equal(record.paid, facilityUpkeep(after));
  // Each step is one level, from the highest at the time.
  for (const step of record.downgraded) assert.equal(step.from - step.to, 1);

  const notice = facilityUpkeepNotice(record, 2026);
  assert.equal(notice?.tone, 'warn');
  assert.match(notice?.body ?? '', /スカウト網 Lv5→Lv4/);
});

test('the default facilities never slip for want of money', () => {
  const teams = seededTeams(3503);
  const broke = Object.fromEntries(
    Object.entries(teams).map(([key, team]) => [key, withFinance(team, 0, 0)]),
  ) as Teams;
  const facilities = initAllClubFacilities(broke);
  const paid = payFacilityUpkeep(broke, facilities);
  assert.ok(paid.records.every((record) => record.downgraded.length === 0));
  assert.deepEqual(paid.facilitiesMap, facilities);
});

test('a CPU club keeps two years of the higher upkeep back before it invests', () => {
  const teams = seededTeams(3504);
  const facilities: ClubFacilitiesMap = initAllClubFacilities(teams);
  for (const key of Object.keys(facilities) as Array<keyof ClubFacilitiesMap>)
    facilities[key] = { scouting: 4, farm: 4, medical: 4 };
  // Lv4 → Lv5 costs 12,000; the upkeep after it is 4,500 + 2,800 × 2 = 10,100.
  const justShort = Object.fromEntries(
    Object.entries(teams).map(([key, team]) => [key, withFinance(team, 12_000 + 20_000, 0)]),
  ) as Teams;
  const held = cpuAutoUpgradeFacilities(justShort, facilities, 'giants', 2027, 'w');
  assert.deepEqual(held.facilitiesMap, facilities);
  const enough = Object.fromEntries(
    Object.entries(teams).map(([key, team]) => [key, withFinance(team, 12_000 + 20_200, 0)]),
  ) as Teams;
  const invested = cpuAutoUpgradeFacilities(enough, facilities, 'giants', 2027, 'w');
  assert.notDeepEqual(invested.facilitiesMap, facilities);
  assert.deepEqual(invested.facilitiesMap.giants, facilities.giants);
});

test('the skill lab takes a player once a winter, three times a career, each remodel once', () => {
  const first = applySkillLabChallenge(batter(), 'powerRemodel', 2026);
  assert.ok(first);
  assert.equal(applySkillLabChallenge(first.player, 'contactRemodel', 2026), null);
  assert.equal(skillLabBlock(first.player, 2026), '今オフは実施済み');
  // The same remodel is not on the menu again.
  assert.ok(!availableSkillLabOptions(first.player).some((o) => o.kind === 'powerRemodel'));
  assert.equal(applySkillLabChallenge(first.player, 'powerRemodel', 2027), null);
  const second = applySkillLabChallenge(first.player, 'contactRemodel', 2027);
  assert.ok(second);
  const third = applySkillLabChallenge(second.player, 'eyeRemodel', 2028);
  assert.ok(third);
  assert.equal(third.player.skillLabHistory?.length, SKILL_LAB_LIMITS.careerSessions);
  assert.match(skillLabBlock(third.player, 2029) ?? '', /通算3回/);
});

test('past 28 a remodel works within the potential and does not widen it', () => {
  const young = applySkillLabChallenge(batter({ age: 24 }), 'powerRemodel', 2026)!;
  assert.ok((young.player.pot.pw ?? 0) > 80);

  const veteran = batter({ age: 31, p: { ...batter().p, pw: 78 } });
  const result = applySkillLabChallenge(veteran, 'powerRemodel', 2026)!;
  assert.equal(result.player.pot.pw, 80);
  assert.ok((result.player.p.pw ?? 0) <= 80);
  assert.ok(!result.entry.summary.includes('潜在'));
  const capped = applySkillLabChallenge(
    batter({ age: 33, p: { ...batter().p, cf: 78, cb: 76 } }),
    'contactRemodel',
    2026,
  )!;
  assert.equal(capped.player.p.cf, 78);
  assert.equal(capped.player.p.cb, 76);
});

test('an apprentice trains under a mentor once a winter, and only a young one on the same side', () => {
  const mentor = batter({
    id: 'mentor',
    age: 34,
    p: { cf: 85, cb: 84, pw: 72, dc: 82, sp: 64, df: 76, arm: 72, stam: 70 },
  });
  const apprentice = batter({ id: 'apprentice', age: 21 });
  const trained = applyMentorshipPair(mentor, apprentice, 2026);
  assert.ok(trained);
  assert.equal(mentorshipBlock(mentor, trained.apprentice, 2026), '今オフは師弟自主トレ済み');
  assert.equal(applyMentorshipPair(mentor, trained.apprentice, 2026), null);
  assert.ok(applyMentorshipPair(mentor, trained.apprentice, 2027));
  assert.match(mentorshipBlock(mentor, batter({ id: 'old', age: 26 }), 2026) ?? '', /25歳以下/);
  assert.match(
    mentorshipBlock(batter({ id: 'kid-mentor', age: 24 }), apprentice, 2026) ?? '',
    /30歳以上/,
  );
});

test('coaching brings players up to their potential, never past it', () => {
  const teams = seededTeams(3505);
  const staff = standardCoachingStaff(teams.giants, 2026);
  // Every rating at its potential (the pitch list is not a rating, so it has none).
  const atCeiling: Team = {
    ...teams.giants,
    pitchers: teams.giants.pitchers.map((p) => ({ ...p, pot: { ...p.p, pitches: undefined } })),
    fielders: teams.giants.fielders.map((p) => ({ ...p, pot: { ...p.p, pitches: undefined } })),
  };
  const none = applyClubCoachingBonus(atCeiling, staff, 2026);
  assert.equal(none.summaries.length, 0);
  assert.deepEqual(none.team.pitchers, atCeiling.pitchers);

  const coached = applyClubCoachingBonus(teams.giants, staff, 2026);
  assert.ok(coached.summaries.length > 0);
  const before = new Map(allPlayers(teams.giants).map((p) => [p.id, p]));
  for (const player of allPlayers(coached.team)) {
    const original = before.get(player.id)!;
    for (const [key, value] of Object.entries(player.p)) {
      if (typeof value !== 'number') continue;
      const was = original.p[key as keyof Player['p']] as number;
      if (value > was)
        assert.ok(value <= (original.pot[key as keyof Player['pot']] ?? was), `${key} past pot`);
    }
  }
});

test('every CPU club trains over the winter; the user club only under おまかせ', () => {
  const teams = seededTeams(3506);
  const { value, draws } = countingDraws(() =>
    applyCpuWinterDevelopment(teams, { year: 2026, playerTeam: 'giants' }),
  );
  assert.equal(draws, 0);
  assert.equal(value.teams.giants, teams.giants);
  assert.ok(value.camps.every((camp) => camp.teamKey !== 'giants'));
  for (const key of Object.keys(teams) as Array<keyof Teams>) {
    if (key === 'giants') continue;
    assert.notDeepEqual(value.teams[key], teams[key], `${key} did not train`);
    const camps = value.camps.filter((camp) => camp.teamKey === key);
    assert.ok(camps.filter((camp) => camp.kind === 'mentorship').length <= 2);
    assert.ok(camps.filter((camp) => camp.kind === 'skillLab').length <= 2);
  }
  // The same winter on the same rosters is the same training.
  assert.deepEqual(applyCpuWinterDevelopment(teams, { year: 2026, playerTeam: 'giants' }), value);

  const auto = applyCpuWinterDevelopment(teams, {
    year: 2026,
    playerTeam: 'giants',
    campsForPlayerTeam: true,
  });
  assert.ok(auto.camps.some((camp) => camp.teamKey === 'giants'));
  // The user's own coaches are applied by the caller, not the standard staff.
  const userCamps = applyAutoWinterCamps(teams.giants, 2026);
  assert.deepEqual(auto.teams.giants, userCamps.team);
});

test('auto camps pick veterans for the most improvable young players, and young players for the lab', () => {
  const teams = seededTeams(3507);
  for (const team of Object.values(teams)) {
    for (const { mentor, apprentice } of autoMentorshipPairs(team, 2026)) {
      assert.equal(mentorshipBlock(mentor, apprentice, 2026), null);
    }
    const plan = autoSkillLabPlan(team, 2026);
    assert.ok(plan.length <= 2);
    for (const { player, optionId } of plan) {
      assert.ok(player.age <= SKILL_LAB_LIMITS.potentialExpansionMaxAge);
      assert.ok(availableSkillLabOptions(player).some((option) => option.id === optionId));
    }
  }
  // A second pass in the same winter finds nobody left to train.
  const once = applyAutoWinterCamps(teams.lions, 2026);
  const twice = applyAutoWinterCamps(once.team, 2026);
  assert.ok(
    twice.camps.every((camp) =>
      once.camps.every((first) => first.playerId !== camp.playerId || first.kind !== camp.kind),
    ),
  );
});

test('the shared winter step gives the user notices for the camps おまかせ ran', () => {
  const teams = seededTeams(3508);
  const input = { year: 2026, seasonStats: {}, playerTeam: 'giants' as const, autoCamps: true };
  const developed = applyWinterDevelopment(teams, input);
  const notices = winterDevelopmentNotices(developed, input);
  const own = developed.camps.filter((camp) => camp.teamKey === 'giants');
  assert.ok(own.length > 0);
  assert.equal(notices.camps.length, own.length);
  assert.ok(notices.camps.every((notice) => notice.body.includes('おまかせ')));
  const manual = applyWinterDevelopment(teams, { ...input, autoCamps: false });
  assert.equal(winterDevelopmentNotices(manual, input).camps.length, 0);
});
