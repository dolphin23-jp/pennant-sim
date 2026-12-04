import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_DIFFICULTY,
  INITIAL_TRUST,
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  createFictionalLeagueHistory,
  ensureAllTeamsJerseyNumbers,
  generateSchedule,
  initAllClubFacilities,
  initSettledWorld,
  initTeams,
  midTermGoalFor,
  recommendedLineup,
  registerExistingNames,
  resetRandom,
  seasonExpectation,
} from '../src/engine';
import {
  SAVE_KEY,
  migrateSaveData,
  saveGameToSlot,
  type GameSaveData,
  type StorageBackend,
} from '../src/state/storage';

/*
 * Size budgets for the first save of a new game. A new world's first save is already
 * several megabytes (twenty generated seasons of history, every club's roster), the root is
 * rewritten on every autosave, and browsers cap a site's storage, so growth here should be
 * a decision rather than an accident. Each budget is about 20% above what the save measured
 * when the budget was set (noted beside it); raise it deliberately when the save is meant to
 * grow. Sizes are UTF-8 bytes of every value the save writes.
 */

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

/** Budgets in UTF-8 bytes, each about 20% above the size measured when it was set. */
const BUDGET = {
  /** Measured 777,112 bytes: all of it the root, as a bare league has no history to archive. */
  bare: 935_000,
  /** Measured 6,884,008 bytes in all, 2,765,059 of them the root. */
  openingTotal: 8_300_000,
  openingRoot: 3_320_000,
};

function assertWithin(size: number, budget: number, what: string): void {
  assert.ok(
    size <= budget,
    `${what} is ${size.toLocaleString('en')} bytes, over its budget of ${budget.toLocaleString('en')}`,
  );
}

/** What one save to an empty slot writes, in UTF-8 bytes. */
async function firstSaveSize(save: GameSaveData): Promise<{ total: number; root: number }> {
  const values = new Map<string, string>();
  const backend: StorageBackend = {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
  assert.equal(await saveGameToSlot(save, 1, backend, { trusted: true }), true);
  let total = 0;
  for (const value of values.values()) total += Buffer.byteLength(value, 'utf8');
  return { total, root: Buffer.byteLength(values.get(SAVE_KEY(1)) ?? '', 'utf8') };
}

/** The opening world as a new game builds it (GameProvider's newWorld and chooseTeam). */
function openingSave(): GameSaveData {
  const world = initSettledWorld();
  const history = createFictionalLeagueHistory(world.teams, {
    endYear: 2025,
    seasons: 20,
    seed: 20261204,
    legendsPerTeam: 2,
  });
  registerExistingNames(history.teams);
  const teams = ensureAllTeamsJerseyNumbers(assignAllActiveRosters(history.teams), []);
  const schedule = generateSchedule(2026);
  const save = migrateSaveData({
    worldId: 'size-budget-world',
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    lineup: recommendedLineup(teams.giants),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    careerAccumulated: history.careerStats,
    leagueCareerAccumulated: history.careerStats,
    yearlyStats: history.yearlyStats,
    retiredPlayers: history.retiredPlayers,
    overseasPlayers: world.overseas,
    championHistory: history.championHistory,
    achievementHistory: history.feats,
    clubFacilities: initAllClubFacilities(teams),
    monthlyMvpHistory: [],
    manager: {
      trust: INITIAL_TRUST,
      expectation: seasonExpectation(teams, 'giants', 2026, DEFAULT_DIFFICULTY),
      history: [],
      difficulty: DEFAULT_DIFFICULTY,
      tenures: [{ teamKey: 'giants', fromYear: 2026 }],
      midTerm: midTermGoalFor(teams, 'giants', 2026),
    },
    notices: [],
  });
  assert.ok(save);
  return save;
}

test('a bare league (as the storage tests build one) saves within its budget', async () => {
  configureRandom(mulberry32(20261204), () => Date.UTC(2026, 0, 1));
  try {
    const save = migrateSaveData({
      worldId: 'size-budget-bare',
      teams: initTeams(),
      playerTeam: 'giants',
      viewTeam: 'giants',
      season: { year: 2026, schedule: generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }) },
      lineup: [],
    });
    assert.ok(save);
    const size = await firstSaveSize(save);
    assertWithin(size.total, BUDGET.bare, 'the first save of a bare league');
  } finally {
    resetRandom();
  }
});

test("a new game's opening world saves within its budget", async () => {
  configureRandom(mulberry32(20261204), () => Date.UTC(2026, 0, 1));
  try {
    const size = await firstSaveSize(openingSave());
    assertWithin(size.total, BUDGET.openingTotal, "the first save of a new game's world");
    assertWithin(size.root, BUDGET.openingRoot, 'its root, rewritten on every autosave');
  } finally {
    resetRandom();
  }
});
