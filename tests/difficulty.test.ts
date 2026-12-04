// 難易度: the owner, the market and the rival clubs at やさしい, ふつう and きびしい. ふつう is
// the game as it was; a save from before difficulty plays at ふつう.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, PACIFIC } from '../src/data';
import {
  applyCpuWinterDevelopment,
  assignAllActiveRosters,
  configureRandom,
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  DIFFICULTY_RULES,
  difficultyRules,
  evaluateSeason,
  generateSchedule,
  genForeignMarket,
  initSettledTeams,
  initTeams,
  isDifficulty,
  openOffseason,
  resetRandom,
  rivalOffers,
  seasonExpectation,
  seededRandom,
  suitorCount,
  teamStrength,
  userScoutingPower,
  type NegotiationContext,
  type SeasonOutcome,
  type StandingRecord,
  type TeamKey,
} from '../src/engine';
import { migrateSaveData } from '../src/state/storage';

test('ふつう is the default, and every level has its rules', () => {
  assert.equal(DEFAULT_DIFFICULTY, 'normal');
  assert.deepEqual([...DIFFICULTIES], ['easy', 'normal', 'hard']);
  assert.equal(difficultyRules(undefined), DIFFICULTY_RULES.normal);
  for (const level of DIFFICULTIES) {
    const rules = DIFFICULTY_RULES[level];
    assert.ok(rules.label.length > 0 && rules.summary.length > 0);
    assert.ok(rules.points.length > 0);
  }
  // ふつう changes nothing the game did before difficulty.
  const normal = DIFFICULTY_RULES.normal;
  assert.equal(normal.trustGainScale, 1);
  assert.equal(normal.trustLossScale, 1);
  assert.equal(normal.budgetBias, 0);
  assert.equal(normal.goalShift, 0);
  assert.equal(normal.faCompetition, 'normal');
  assert.equal(normal.scoutingShift, 0);
  assert.equal(normal.cpuWinterTraining, true);
  assert.ok(isDifficulty('hard'));
  assert.ok(!isDifficulty('nightmare'));
  assert.ok(!isDifficulty(undefined));
});

test('the owner asks one place lower at やさしい and one place higher at きびしい', () => {
  configureRandom(
    () => 0.42,
    () => 1_700_000_000_000,
  );
  try {
    const teams = assignAllActiveRosters(initTeams());
    const ranked = [...CENTRAL].sort((a, b) => teamStrength(teams[b]) - teamStrength(teams[a]));
    // The goal for each place the roster ranks (優勝, CS, CS, Aクラス, 4位以上, 最下位脱出).
    const goalOf = (place: number) => seasonExpectation(teams, ranked[place - 1]!, 2026);
    const labels = [1, 2, 3, 4, 5, 6].map((place) => goalOf(place).label);
    ranked.forEach((team, index) => {
      const place = index + 1;
      const normal = seasonExpectation(teams, team, 2026);
      assert.deepEqual(seasonExpectation(teams, team, 2026, 'normal'), normal);
      const easy = seasonExpectation(teams, team, 2026, 'easy');
      const hard = seasonExpectation(teams, team, 2026, 'hard');
      // The goal one place lower or higher, never past first or last place.
      assert.equal(easy.label, labels[Math.min(6, place + 1) - 1]);
      assert.equal(hard.label, labels[Math.max(1, place - 1) - 1]);
      assert.ok(easy.targetRank >= normal.targetRank);
      assert.ok(hard.targetRank <= normal.targetRank);
      // The rank the roster has is the same whatever the level.
      assert.equal(easy.strengthRank, place);
      assert.equal(hard.strengthRank, place);
    });
    // The favourite is asked for less than the pennant at やさしい; the second for it at きびしい.
    assert.equal(seasonExpectation(teams, ranked[0]!, 2026, 'easy').targetRank, 3);
    assert.equal(seasonExpectation(teams, ranked[1]!, 2026, 'hard').label, 'リーグ優勝');
  } finally {
    resetRandom();
  }
});

test('trust and budget move more kindly at やさしい and more harshly at きびしい', () => {
  const expectation = { year: 2026, targetRank: 3, label: 'CS進出', strengthRank: 3 };
  const season = (difficulty: 'easy' | 'normal' | 'hard', finalRank: number) =>
    evaluateSeason(
      { trust: 50, expectation, history: [], difficulty },
      expectation,
      finalRank,
      'none',
    );
  // A bad year (D, -15 at ふつう).
  assert.equal(season('normal', 6).trustAfter, 35);
  assert.equal(season('easy', 6).trustAfter, 41);
  assert.equal(season('hard', 6).trustAfter, 31);
  // A good year (A, +8 at ふつう).
  assert.equal(season('normal', 1).trustAfter, 58);
  assert.equal(season('easy', 1).trustAfter, 60);
  assert.equal(season('hard', 1).trustAfter, 56);
  // The budget decision leans one point each way.
  assert.equal(season('normal', 3).budgetChange, 0);
  assert.equal(season('easy', 3).budgetChange, 0.01);
  assert.equal(season('hard', 3).budgetChange, -0.01);
  assert.equal(season('hard', 6).budgetChange, -0.05);
  // A save from before difficulty grades as ふつう.
  assert.deepEqual(
    evaluateSeason({ trust: 50, expectation, history: [] }, expectation, 6, 'none'),
    season('normal', 6),
  );
});

const market = (() => {
  configureRandom(seededRandom(20261204), () => 1_700_000_000_000);
  try {
    const opened = openOffseason(initSettledTeams(2030), { year: 2030, userTeam: 'giants' });
    return { teams: opened.teams, players: [...opened.freeAgentMarket, ...genForeignMarket(2031)] };
  } finally {
    resetRandom();
  }
})();

const outcome: SeasonOutcome = {
  standings: Object.fromEntries(
    [...CENTRAL, ...PACIFIC].map((teamKey, index) => [
      teamKey,
      { w: 62 + index * 2, l: 81 - index * 2, d: 0 } as StandingRecord,
    ]),
  ) as Record<TeamKey, StandingRecord>,
};

test('no club bids against the user at やさしい, and more clubs bid at きびしい', () => {
  const at = (competition: NegotiationContext['competition']): NegotiationContext => ({
    kind: 'fa',
    year: 2030,
    outcome,
    competition,
  });
  let normalRivals = 0;
  let fierceRivals = 0;
  for (const player of market.players) {
    assert.deepEqual(rivalOffers(market.teams, 'giants', player, at('none')), []);
    normalRivals += rivalOffers(market.teams, 'giants', player, at('normal')).length;
    fierceRivals += rivalOffers(market.teams, 'giants', player, at('fierce')).length;
    assert.ok(suitorCount(player, at('fierce')) >= suitorCount(player, at('normal')));
    // Leaving competition out is the market as it was.
    assert.deepEqual(
      rivalOffers(market.teams, 'giants', player, at(undefined)),
      rivalOffers(market.teams, 'giants', player, at('normal')),
    );
  }
  assert.ok(normalRivals > 0);
  assert.ok(fierceRivals > normalRivals, `${fierceRivals} <= ${normalRivals}`);
});

test('the user reads the scouting reports better at やさしい and worse at きびしい', () => {
  assert.equal(userScoutingPower(68, 'normal'), 68);
  assert.equal(userScoutingPower(68, undefined), 68);
  assert.equal(userScoutingPower(68, 'easy'), 80);
  assert.equal(userScoutingPower(68, 'hard'), 58);
  // It stays inside what a scouting department can be.
  assert.equal(userScoutingPower(95, 'easy'), 98);
  assert.equal(userScoutingPower(50, 'hard'), 45);
});

test('the CPU clubs do not train over the winter at やさしい', () => {
  configureRandom(seededRandom(77), () => 1_700_000_000_000);
  try {
    const teams = initSettledTeams(2030);
    const trained = applyCpuWinterDevelopment(teams, { year: 2030, playerTeam: 'giants' });
    const resting = applyCpuWinterDevelopment(teams, {
      year: 2030,
      playerTeam: 'giants',
      cpuClubs: false,
    });
    assert.ok(trained.camps.length > 0);
    assert.ok(trained.teams.tigers !== teams.tigers);
    assert.equal(resting.camps.length, 0);
    for (const key of [...CENTRAL, ...PACIFIC]) assert.equal(resting.teams[key], teams[key]);
    // The user's おまかせ camps still run with the CPU clubs at rest.
    const userOnly = applyCpuWinterDevelopment(teams, {
      year: 2030,
      playerTeam: 'giants',
      campsForPlayerTeam: true,
      cpuClubs: false,
    });
    assert.ok(userOnly.camps.every((camp) => camp.teamKey === 'giants'));
    assert.ok(userOnly.camps.length > 0);
  } finally {
    resetRandom();
  }
});

test('a save keeps its difficulty, and one from before difficulty has none (ふつう)', () => {
  const teams = initSettledTeams(2026);
  const base = {
    teams,
    playerTeam: 'giants' as TeamKey,
    viewTeam: 'giants' as TeamKey,
    season: { year: 2026, schedule: generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }) },
    lineup: [],
  };
  const expectation = { year: 2026, targetRank: 3, label: 'CS進出', strengthRank: 3 };
  const hard = migrateSaveData({
    ...base,
    manager: { trust: 40, expectation, history: [], difficulty: 'hard' },
  });
  assert.equal(hard?.manager?.difficulty, 'hard');
  const legacy = migrateSaveData({ ...base, manager: { trust: 40, expectation, history: [] } });
  assert.ok(legacy?.manager);
  assert.equal(legacy?.manager?.difficulty, undefined);
  const broken = migrateSaveData({
    ...base,
    manager: { trust: 40, expectation, history: [], difficulty: 'nightmare' },
  });
  assert.equal(broken?.manager?.difficulty, undefined);
});
