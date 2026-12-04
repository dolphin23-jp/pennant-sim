import 'fake-indexeddb/auto';

import assert from 'node:assert/strict';
import test from 'node:test';

import { TINFO } from '../src/data';
import { calcOVR, createBatterStats, generateSchedule, initTeams } from '../src/engine';
import type { GameSummary } from '../src/engine';
import {
  SAVE_KEY,
  SAVE_STORAGE_VERSION,
  clearSaveSlot,
  createResilientStorageBackend,
  loadGameFromSlot,
  migrateSaveData,
  quarantineSaveKey,
  saveGameToSlot,
  type GameSaveData,
  type SaveSlot,
  type StorageBackend,
} from '../src/state/storage';
import { browserStorage } from '../src/state/save/backends';

/*
 * The saves below go through the game's own default store: in Node there is no window, so
 * the host and localStorage stores are unreachable and every key lands in (fake) IndexedDB,
 * as it does in a browser. What is stored is read back with the raw IndexedDB API rather
 * than through the save code, so the checks do not trust what they check.
 */

const DATABASE = 'pennant-sim';
const STORE = 'save-data';

async function stored(): Promise<Map<string, string>> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readonly');
      const keys = transaction.objectStore(STORE).getAllKeys();
      const values = transaction.objectStore(STORE).getAll();
      transaction.oncomplete = () =>
        resolve(
          new Map(keys.result.map((key, index) => [String(key), String(values.result[index])])),
        );
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

interface StoredRoot {
  storageVersion: number;
  worldId: string;
  archive: Record<string, Record<string, { key: string; revision: string }> | number>;
}

const rootOf = (values: Map<string, string>, slot: SaveSlot): StoredRoot =>
  JSON.parse(values.get(SAVE_KEY(slot)) ?? '{}') as StoredRoot;

/** Every chunk key the slot's root names. */
function namedChunks(root: StoredRoot): Set<string> {
  return new Set(
    Object.values(root.archive).flatMap((refs) =>
      typeof refs === 'object' ? Object.values(refs).map((ref) => ref.key) : [],
    ),
  );
}

/** Every chunk key stored for the slot, referenced or not. */
const storedChunks = (values: Map<string, string>, slot: SaveSlot): Set<string> =>
  new Set([...values.keys()].filter((key) => key.startsWith(`npb_sim_v4_slot_${slot}_`)));

function summary(gameId: string, date: string): GameSummary {
  return {
    gameId,
    date,
    homeKey: 'giants',
    awayKey: 'tigers',
    homeScore: 3,
    awayScore: 2,
    innings: [],
  } as unknown as GameSummary;
}

function createSave(worldId: string): GameSaveData {
  const save = migrateSaveData({
    worldId,
    teams: initTeams(),
    playerTeam: 'giants',
    viewTeam: 'giants',
    season: { year: 2028, schedule: generateSchedule(2028, { rainoutRate: 0, maxRainouts: 0 }) },
    lineup: [],
  });
  assert.ok(save);
  for (const year of [2026, 2027]) addArchivedYear(save, year);
  save.retiredPlayers = [save.teams.giants.fielders[3]!];
  // Enough April games for the month chunk to be stored gzipped.
  save.gameSummaries = Object.fromEntries(
    Array.from({ length: 40 }, (_, index) => {
      const id = `g-apr-${index}`;
      return [id, summary(id, `2028-04-${String((index % 28) + 1).padStart(2, '0')}`)];
    }),
  );
  return save;
}

function addArchivedYear(save: GameSaveData, year: number): void {
  const player = save.teams.giants.fielders[0]!;
  const stats = createBatterStats(player.name);
  stats.g = 120;
  stats.ab = 450;
  stats.h = 130;
  save.yearlyStats[String(year)] = [
    {
      playerId: player.id,
      playerName: player.name,
      year,
      age: 25,
      teamKey: 'giants',
      teamName: TINFO.giants.n,
      teamAbbreviation: TINFO.giants.ab,
      isPitcher: false,
      ovr: calcOVR(player),
      params: { ...player.p },
      stats,
    },
  ];
  save.achievementHistory.push(achievement(save, year, `${year}`));
}

function achievement(save: GameSaveData, year: number, suffix: string) {
  const player = save.teams.giants.fielders[0]!;
  return {
    id: `achievement-${suffix}`,
    kind: 'milestone' as const,
    playerId: player.id,
    playerName: player.name,
    teamKey: 'giants' as const,
    metricLabel: '安打',
    value: 1000 + save.achievementHistory.length,
    previousValue: null,
    previousHolderName: null,
    year,
    date: `${year}-09-01`,
  };
}

/** The save with one more 2027 achievement: only the 2027 season chunk changes. */
const with2027Achievement = (save: GameSaveData, suffix: string): GameSaveData => ({
  ...save,
  achievementHistory: [...save.achievementHistory, achievement(save, 2027, suffix)],
});

test('a save round-trips through IndexedDB, and a later save leaves no unreferenced chunk', async () => {
  const save = createSave('idb-world');
  assert.equal(await saveGameToSlot(save, 1), true);

  const first = await stored();
  const firstRoot = rootOf(first, 1);
  assert.equal(firstRoot.storageVersion, SAVE_STORAGE_VERSION);
  assert.deepEqual(storedChunks(first, 1), namedChunks(firstRoot));
  assert.ok(
    [...storedChunks(first, 1)].some((key) => first.get(key)!.startsWith('gz1:')),
    'the April games are stored compressed',
  );

  const loaded = await loadGameFromSlot(1);
  assert.ok(loaded);
  const expected = migrateSaveData(save);
  assert.ok(expected);
  assert.deepEqual(loaded, { ...expected, ts: loaded.ts });

  const changed = with2027Achievement(loaded, 'second');
  assert.equal(await saveGameToSlot(changed, 1), true);
  const second = await stored();
  const secondRoot = rootOf(second, 1);
  const seasons = (root: StoredRoot) =>
    root.archive.seasons as Record<string, { key: string; revision: string }>;
  // 2026 did not change: the same chunk, still stored. 2027 did: a new chunk replaces it.
  assert.equal(seasons(secondRoot)['2026']!.key, seasons(firstRoot)['2026']!.key);
  assert.ok(second.has(seasons(firstRoot)['2026']!.key));
  assert.notEqual(seasons(secondRoot)['2027']!.key, seasons(firstRoot)['2027']!.key);
  assert.equal(second.has(seasons(firstRoot)['2027']!.key), false);
  assert.deepEqual(storedChunks(second, 1), namedChunks(secondRoot));

  const reloaded = await loadGameFromSlot(1);
  assert.deepEqual(
    reloaded?.achievementHistory.map((event) => event.id),
    changed.achievementHistory.map((event) => event.id),
  );

  assert.equal(await clearSaveSlot(1), true);
  const cleared = await stored();
  assert.equal(storedChunks(cleared, 1).size, 0, 'clearing deletes every chunk of the slot');
  assert.equal(await loadGameFromSlot(1), null);
});

test('chunks written by a save whose root never landed are deleted after the next commit', async (t) => {
  t.mock.method(console, 'error', () => {});
  let rootFails = false;
  // The default store, except that the slot's root write can be made to fail (a full disk).
  const flaky: StorageBackend = {
    get: (key) => browserStorage.get(key),
    async set(key, value) {
      if (rootFails && key === SAVE_KEY(2))
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      await browserStorage.set(key, value);
    },
    remove: (key) => browserStorage.remove!(key),
    keys: (prefix) => browserStorage.keys!(prefix),
  };

  const save = createSave('idb-flaky');
  assert.equal(await saveGameToSlot(save, 2, flaky), true);

  rootFails = true;
  assert.equal(await saveGameToSlot(with2027Achievement(save, 'lost'), 2, flaky), false);
  const afterFailure = await stored();
  const orphans = [...storedChunks(afterFailure, 2)].filter(
    (key) => !namedChunks(rootOf(afterFailure, 2)).has(key),
  );
  assert.equal(orphans.length, 1, 'the failed save left its new 2027 chunk behind');

  rootFails = false;
  assert.equal(await saveGameToSlot(with2027Achievement(save, 'kept'), 2, flaky), true);
  const afterCommit = await stored();
  assert.equal(afterCommit.has(orphans[0]!), false);
  assert.deepEqual(storedChunks(afterCommit, 2), namedChunks(rootOf(afterCommit, 2)));

  // A retried save writes the same content under the same key: that chunk is in use, kept.
  rootFails = true;
  const retried = with2027Achievement(save, 'retried');
  assert.equal(await saveGameToSlot(retried, 2, flaky), false);
  rootFails = false;
  assert.equal(await saveGameToSlot(retried, 2, flaky), true);
  const afterRetry = await stored();
  assert.deepEqual(storedChunks(afterRetry, 2), namedChunks(rootOf(afterRetry, 2)));
  assert.deepEqual(
    (await loadGameFromSlot(2, flaky))?.achievementHistory.map((event) => event.id),
    retried.achievementHistory.map((event) => event.id),
  );
});

test('only the newest quarantine copies of a slot are kept, and a pruned copy takes its chunks', async () => {
  const onlyPruned = 'npb_sim_v4_slot_3_world_ghost_season_2001_a-1';
  const sharedWithKept = 'npb_sim_v4_slot_3_world_ghost_season_2002_b-2';
  const ghostRoot = JSON.stringify({
    storageVersion: SAVE_STORAGE_VERSION,
    uiVersion: 2,
    worldId: 'ghost',
    current: {},
    archive: {
      schemaVersion: 1,
      seasons: {
        '2001': { key: onlyPruned, revision: 'a-1' },
        '2002': { key: sharedWithKept, revision: 'b-2' },
      },
      retiredPlayerBuckets: {},
    },
    ts: 100,
  });
  await browserStorage.set(onlyPruned, '{"season":2001}');
  await browserStorage.set(sharedWithKept, '{"season":2002}');
  await browserStorage.set(quarantineSaveKey(3, 100), ghostRoot);
  await browserStorage.set(quarantineSaveKey(3, 200), 'not json');
  await browserStorage.set(quarantineSaveKey(3, 300), 'not json either');
  // A root this build cannot read (a newer build's) still keeps the chunks it names.
  await browserStorage.set(
    quarantineSaveKey(3, 400),
    JSON.stringify({ storageVersion: 99, chunks: [sharedWithKept] }),
  );
  await browserStorage.set('npb_sim_v3_slot_3_quarantine_notes', 'not a timestamped copy');
  await browserStorage.set(quarantineSaveKey(1, 50), 'another slot');

  // An unreadable root: the next save copies it aside, which makes five copies of slot 3.
  await browserStorage.set(SAVE_KEY(3), '{"storageVersion": 99');
  assert.equal(await saveGameToSlot(createSave('idb-quarantine'), 3), true);

  const values = await stored();
  const copies = [...values.keys()].filter((key) =>
    key.startsWith('npb_sim_v3_slot_3_quarantine_'),
  );
  const newest = copies.find((key) => values.get(key) === '{"storageVersion": 99');
  assert.ok(newest, 'the copy this save made is kept');
  assert.deepEqual(
    new Set(copies),
    new Set([
      newest,
      quarantineSaveKey(3, 400),
      quarantineSaveKey(3, 300),
      'npb_sim_v3_slot_3_quarantine_notes',
    ]),
  );
  assert.equal(values.has(onlyPruned), false, 'a pruned copy takes the chunks only it named');
  assert.ok(values.has(sharedWithKept), 'a chunk a kept copy names stays');
  assert.equal(values.get(quarantineSaveKey(1, 50)), 'another slot');
  assert.equal((await loadGameFromSlot(3))?.worldId, 'idb-quarantine');
});

test("a root copied from another slot never takes that slot's chunks with it", async () => {
  assert.equal(await saveGameToSlot(createSave('idb-original'), 1), true);
  const before = await stored();
  const originalChunks = storedChunks(before, 1);
  assert.ok(originalChunks.size > 0);

  // Slot 2's root replaced by a copy of slot 1's: it names slot 1's chunks. A new world
  // saved over it replaces a world that loads, whose chunks would normally be deleted.
  await browserStorage.set(SAVE_KEY(2), before.get(SAVE_KEY(1))!);
  assert.equal(await saveGameToSlot(createSave('idb-other'), 2), true);

  const after = await stored();
  for (const key of originalChunks) assert.ok(after.has(key), key);
  assert.equal((await loadGameFromSlot(1))?.worldId, 'idb-original');
  assert.equal((await loadGameFromSlot(2))?.worldId, 'idb-other');
});

test('the IndexedDB store lists exactly the keys under a prefix', async () => {
  await browserStorage.set('listing_a', '1');
  await browserStorage.set('listing_ab', '2');
  await browserStorage.set('listinh', '3');
  assert.deepEqual((await browserStorage.keys!('listing_a')).sort(), ['listing_a', 'listing_ab']);
  assert.deepEqual(await browserStorage.keys!('listing_x'), []);
});

test('a listing that would leave out a store that cannot list fails instead', async () => {
  const unlisted: StorageBackend = {
    async get() {
      return null;
    },
    async set() {},
  };
  await assert.rejects(() => createResilientStorageBackend([browserStorage, unlisted]).keys!(''));
});
