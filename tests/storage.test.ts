import assert from 'node:assert/strict';
import test from 'node:test';

import { PS, TINFO } from '../src/data';
import {
  configureRandom,
  estimatedRuns,
  generateSchedule,
  initTeams,
  resetRandom,
} from '../src/engine';
import {
  ACTIVE_SAVE_SLOT_KEY,
  LEGACY_SAVE_KEY,
  SAVE_KEY,
  LEGACY_MIGRATED_KEY,
  clearSaveSlot,
  createResilientStorageBackend,
  exportSaveData,
  importSaveData,
  listSaveSlots,
  loadGame,
  loadGameFromSlot,
  migrateSaveData,
  saveGame,
  saveGameToSlot,
  setActiveSaveSlot,
  type GameSaveData,
  type StorageBackend,
} from '../src/state/storage';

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

const createBackend = () => {
  const values = new Map<string, string>();
  const backend: StorageBackend = {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
  return { values, backend };
};

function createSave(playerTeam: 'giants' | 'tigers', year: number): GameSaveData {
  const teams = initTeams(),
    migrated = migrateSaveData({
      teams,
      playerTeam,
      viewTeam: playerTeam,
      season: { year, schedule: generateSchedule(year, { rainoutRate: 0, maxRainouts: 0 }) },
      lineup: [],
    });
  assert.ok(migrated);
  return migrated;
}

test('legacy single save is copied to slot 1 without deleting the old key', async () => {
  configureRandom(mulberry32(7), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const legacyPlayer = {
      ...teams.giants.fielders[0],
      specialLevels: undefined,
      specials: [PS[0]],
    };
    const legacyGiants = { ...teams.giants };
    delete (legacyGiants as Partial<typeof teams.giants>).park;
    teams.giants = {
      ...legacyGiants,
      fielders: [legacyPlayer, ...teams.giants.fielders.slice(1)],
    } as typeof teams.giants;

    const legacyRaw = JSON.stringify({
      teams,
      playerTeam: 'giants',
      season: { year: 2026, schedule: [] },
      lineup: [],
    });
    const { values, backend } = createBackend();
    values.set(LEGACY_SAVE_KEY, legacyRaw);

    const loaded = await loadGame(backend);
    assert.ok(loaded);
    assert.equal(SAVE_KEY(1), 'npb_sim_v3_slot_1');
    assert.equal(values.get(LEGACY_SAVE_KEY), legacyRaw);
    assert.ok(values.has(SAVE_KEY(1)));
    assert.equal(loaded.teams.giants.fielders[0].specialLevels?.[PS[0].id], 1);
    assert.deepEqual(loaded.teams.giants.park, TINFO.giants.park);
    assert.equal(loaded.viewTeam, 'giants');
    assert.equal(loaded.uiVersion, 2);
    assert.deepEqual(loaded.gameSummaries, {});
    assert.deepEqual(loaded.gameBoxScores, {});
    assert.deepEqual(loaded.awardHistory, []);
  } finally {
    resetRandom();
  }
});

test('save slots are independent and active-slot save/load uses the selected key', async () => {
  configureRandom(mulberry32(9), () => Date.UTC(2026, 0, 1));
  try {
    const giantsSave = createSave('giants', 2026),
      tigersSave = createSave('tigers', 2031),
      { values, backend } = createBackend();

    assert.equal(await saveGameToSlot(giantsSave, 1, backend), true);
    assert.equal(await saveGameToSlot(tigersSave, 2, backend), true);
    assert.ok(values.has(SAVE_KEY(1)));
    assert.ok(values.has(SAVE_KEY(2)));

    const slotOne = await loadGameFromSlot(1, backend),
      slotTwo = await loadGameFromSlot(2, backend);
    assert.equal(slotOne?.playerTeam, 'giants');
    assert.equal(slotOne?.season.year, 2026);
    assert.equal(slotTwo?.playerTeam, 'tigers');
    assert.equal(slotTwo?.season.year, 2031);

    await setActiveSaveSlot(2, backend);
    assert.equal(values.get(ACTIVE_SAVE_SLOT_KEY), '2');
    const active = await loadGame(backend);
    assert.equal(active?.playerTeam, 'tigers');

    const updated = { ...tigersSave, season: { ...tigersSave.season, year: 2032 } };
    assert.equal(await saveGame(updated, backend), true);
    assert.equal((await loadGameFromSlot(2, backend))?.season.year, 2032);
    assert.equal((await loadGameFromSlot(1, backend))?.season.year, 2026);

    const summaries = await listSaveSlots(backend);
    assert.deepEqual(
      summaries.map(({ slot, exists, playerTeam, year }) => ({ slot, exists, playerTeam, year })),
      [
        { slot: 1, exists: true, playerTeam: 'giants', year: 2026 },
        { slot: 2, exists: true, playerTeam: 'tigers', year: 2032 },
        { slot: 3, exists: false, playerTeam: null, year: null },
      ],
    );
  } finally {
    resetRandom();
  }
});

test('clearSaveSlot wipes only the targeted slot, leaving others and the active-slot pointer untouched', async () => {
  configureRandom(mulberry32(21), () => Date.UTC(2026, 0, 1));
  try {
    const giantsSave = createSave('giants', 2026),
      tigersSave = createSave('tigers', 2031),
      { backend } = createBackend();

    assert.equal(await saveGameToSlot(giantsSave, 1, backend), true);
    assert.equal(await saveGameToSlot(tigersSave, 2, backend), true);
    await setActiveSaveSlot(2, backend);

    assert.equal(await clearSaveSlot(1, backend), true);

    assert.equal(await loadGameFromSlot(1, backend), null, '初期化した枠は空として扱われる');
    assert.equal(
      (await loadGameFromSlot(2, backend))?.playerTeam,
      'tigers',
      '初期化していない枠は影響を受けない',
    );

    const summaries = await listSaveSlots(backend);
    assert.deepEqual(
      summaries.map(({ slot, exists }) => ({ slot, exists })),
      [
        { slot: 1, exists: false },
        { slot: 2, exists: true },
        { slot: 3, exists: false },
      ],
    );

    // Clearing a slot never changes which slot is active - only its contents.
    assert.equal((await loadGame(backend))?.playerTeam, 'tigers');
  } finally {
    resetRandom();
  }
});

test('large-save quota failures fall through to the next durable backend', async () => {
  const fallbackValues = new Map<string, string>();
  const quotaLimited: StorageBackend = {
    async get() {
      return null;
    },
    async set() {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    },
  };
  const fallback: StorageBackend = {
    async get(key) {
      return fallbackValues.get(key) ?? null;
    },
    async set(key, value) {
      fallbackValues.set(key, value);
    },
  };
  const backend = createResilientStorageBackend([quotaLimited, fallback]);

  await backend.set('large-save', 'x'.repeat(6_000_000));

  assert.equal((await backend.get('large-save'))?.length, 6_000_000);
});

test('export and import preserve save data including schedule metadata', async () => {
  configureRandom(mulberry32(13), () => Date.UTC(2026, 0, 1));
  try {
    const original = createSave('giants', 2028),
      firstGame = original.season.schedule[0];
    original.season.schedule[0] = {
      ...firstGame,
      date: '2028-04-03',
      originalDate: firstGame.date,
      postponedFrom: firstGame.date,
      doubleHeaderGame: 2,
    };

    const serialized = exportSaveData(original),
      imported = importSaveData(serialized);
    assert.ok(imported);
    assert.equal(imported.playerTeam, 'giants');
    assert.equal(imported.season.year, 2028);
    assert.equal(imported.season.schedule[0].postponedFrom, firstGame.date);
    assert.equal(imported.season.schedule[0].doubleHeaderGame, 2);

    const { backend } = createBackend();
    assert.equal(await saveGameToSlot(imported, 3, backend), true);
    const roundTripped = await loadGameFromSlot(3, backend);
    assert.equal(roundTripped?.season.year, 2028);
    assert.equal(roundTripped?.season.schedule[0].doubleHeaderGame, 2);
  } finally {
    resetRandom();
  }
});

test('新しい成績フィールドを持たない旧セーブが0で補完され、NaNを生まない', () => {
  configureRandom(mulberry32(9182), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    // A stat line written before 失点/死球/併殺打/失策 existed on BatterStats.
    const legacyBatter = {
      type: 'bat',
      name: '旧打者',
      g: 100,
      pa: 400,
      ab: 360,
      h: 108,
      s: 70,
      d: 25,
      t: 3,
      hr: 10,
      bb: 32,
      k: 60,
      rbi: 55,
      sb: 8,
      cs: 3,
      bnt: 4,
      sf: 4,
    };
    const legacyPitcher = {
      type: 'pit',
      name: '旧投手',
      g: 25,
      gs: 25,
      w: 12,
      l: 8,
      sv: 0,
      hld: 0,
      bs: 0,
      ip3: 480,
      h: 150,
      bb: 40,
      k: 130,
      er: 55,
      pc: 2400,
    };
    const migrated = migrateSaveData({
      teams,
      playerTeam: 'giants',
      viewTeam: 'giants',
      season: { year: 2026, schedule: generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }) },
      lineup: [],
      accumulated: { b1: legacyBatter, p1: legacyPitcher },
      leagueAccumulated: { b1: legacyBatter },
      careerAccumulated: { b1: legacyBatter },
      leagueCareerAccumulated: { b1: legacyBatter },
      yearlyStats: {
        '2025': [
          {
            playerId: 'b1',
            playerName: '旧打者',
            year: 2025,
            age: 28,
            teamKey: 'giants',
            teamName: '読売ジャイアンツ',
            teamAbbreviation: 'G',
            isPitcher: false,
            ovr: 70,
            params: {},
            stats: legacyBatter,
          },
        ],
      },
    });
    assert.ok(migrated);

    const batter = migrated.accumulated.b1;
    assert.equal(batter?.type, 'bat');
    if (batter?.type !== 'bat') return;
    assert.equal(batter.h, 108, '既存の値は保持される');
    assert.equal(batter.r, 0, '得点が0で補完される');
    assert.equal(batter.hbp, 0, '死球が0で補完される');
    assert.equal(batter.gdp, 0, '併殺打が0で補完される');
    assert.equal(batter.e, 0, '失策が0で補完される');

    const pitcher = migrated.accumulated.p1;
    assert.equal(pitcher?.type, 'pit');
    if (pitcher?.type !== 'pit') return;
    assert.equal(pitcher.er, 55, '既存の値は保持される');
    assert.equal(pitcher.r, 0);
    assert.equal(pitcher.hbp, 0);
    assert.equal(pitcher.hr, 0);
    assert.equal(pitcher.bf, 0);

    // Year-by-year records embed a frozen copy and need the same normalization.
    const yearly = migrated.yearlyStats['2025']?.[0]?.stats;
    assert.equal(yearly?.type, 'bat');
    if (yearly?.type !== 'bat') return;
    assert.equal(yearly.hbp, 0, '年度別成績の新フィールドも補完される');
    // A season line with home runs and no runs cannot come from live play (a home run is a
    // run): it is a generated season from before runs were kept, and gets their estimate.
    assert.equal(yearly.r, estimatedRuns(yearly));
    assert.ok(yearly.r >= yearly.hr);

    // Every numeric field must be finite, or arithmetic downstream turns into NaN.
    for (const map of [
      migrated.accumulated,
      migrated.leagueAccumulated,
      migrated.careerAccumulated,
      migrated.leagueCareerAccumulated,
    ]) {
      for (const line of Object.values(map)) {
        for (const [key, value] of Object.entries(line)) {
          if (typeof value === 'number') {
            assert.ok(Number.isFinite(value), `${line.name}.${key} が有限値である`);
          }
        }
      }
    }
  } finally {
    resetRandom();
  }
});

test('loadGameFromSlot throws on corrupted data instead of silently returning null', async () => {
  const { values, backend } = createBackend();
  // A slot that holds unparsable garbage, distinct from a slot with nothing in it at all.
  values.set(SAVE_KEY(1), 'this is not valid save JSON {{{');

  await assert.rejects(() => loadGameFromSlot(1, backend));
  // An empty slot is still a legitimate, non-throwing null (a new player).
  assert.equal(await loadGameFromSlot(2, backend), null);
});

test('migrateSaveData rejects malformed team keys, standings, rotations, and history entries', () => {
  configureRandom(mulberry32(20260726), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const migrated = migrateSaveData({
      teams,
      playerTeam: 'not_a_real_team',
      viewTeam: 'also_bogus',
      season: { year: 2026, schedule: [] },
      lineup: [],
      // A corrupted/hand-edited standings blob missing required numeric fields.
      standings: 'corrupt',
      // Negative/non-integer counters should not survive into rotN.
      rotN: { giants: -5, tigers: 'x', dragons: 3.5, carp: 2 },
      // Only well-formed entries should survive; the rest are dropped, not crashed on.
      retiredPlayers: [
        { id: 'r1', name: '引退太郎', age: 40, isP: false, p: {}, pot: {} },
        {},
        null,
      ],
      championHistory: [
        { year: 2020, champion: 'giants', runnerUp: 'tigers' },
        { year: 2019, champion: 'not_a_team' },
        'garbage',
      ],
    });
    assert.ok(migrated);
    assert.equal(migrated.playerTeam, null, '不正なチームキーはnullへ落ちる');
    assert.equal(migrated.viewTeam, null, '不正なチームキーはnullへ落ちる');
    assert.equal(Object.keys(migrated.standings).length, 12, '全12球団分の順位表を生成し直す');
    assert.ok(Object.values(migrated.standings).every((record) => typeof record.w === 'number'));
    assert.equal(migrated.rotN.giants, 0, '負の値は既定値へ落ちる');
    assert.equal(migrated.rotN.tigers, 0, '非数値は既定値へ落ちる');
    assert.equal(migrated.rotN.dragons, 0, '非整数は既定値へ落ちる');
    assert.equal(migrated.rotN.carp, 2, '正しい値は保持される');
    assert.equal(migrated.retiredPlayers.length, 1, '形の壊れたPlayerは除外される');
    assert.equal(migrated.championHistory.length, 1, '不正なチームキーの記録は除外される');
    assert.equal(migrated.championHistory[0]?.champion, 'giants');
  } finally {
    resetRandom();
  }
});

const withChampion = (data: GameSaveData, keyBatter: string): GameSaveData => ({
  ...data,
  championHistory: [{ year: 2025, champion: 'giants', runnerUp: null, keyBatters: [keyBatter] }],
});

const createDeletableBackend = () => {
  const values = new Map<string, string>();
  const backend: StorageBackend = {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
    async remove(key) {
      values.delete(key);
    },
  };
  return { values, backend };
};

test('a write that falls back to a later store clears the stale copy that would shadow it', async () => {
  const primary = createDeletableBackend(),
    fallback = createDeletableBackend();
  let primaryFull = false;
  const quotaAware: StorageBackend = {
    ...primary.backend,
    async set(key, value) {
      if (primaryFull) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      await primary.backend.set(key, value);
    },
  };
  const backend = createResilientStorageBackend([quotaAware, fallback.backend]);

  const first = createSave('giants', 2026);
  assert.equal(await saveGameToSlot(first, 1, backend), true);
  primaryFull = true;
  const second = { ...first, season: { ...first.season, year: 2027 } };
  assert.equal(await saveGameToSlot(second, 1, backend), true);

  // The new root landed in the fallback store and the old root no longer shadows it.
  assert.equal(primary.values.has(SAVE_KEY(1)), false);
  assert.equal((await loadGameFromSlot(1, backend))?.season.year, 2027);
});

test('a fallback write fails instead of leaving a shadowing value it cannot delete', async () => {
  const primary = createBackend(),
    fallback = createBackend();
  primary.values.set('key', 'old');
  const readOnly: StorageBackend = {
    get: primary.backend.get,
    async set() {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    },
  };
  const backend = createResilientStorageBackend([readOnly, fallback.backend]);
  await assert.rejects(() => backend.set('key', 'new'));
  assert.equal(await backend.get('key'), 'old');
});

test('superseded archive chunks are deleted, not left behind as empty keys', async () => {
  const { values, backend } = createDeletableBackend();
  const data = withChampion(createSave('giants', 2026), 'first');
  assert.equal(await saveGameToSlot(data, 1, backend), true);
  const keysAfterFirst = values.size;
  assert.ok([...values.keys()].some((key) => key.includes('_season_2025_')));
  for (let index = 0; index < 5; index += 1) {
    assert.equal(await saveGameToSlot(withChampion(data, `b${index}`), 1, backend), true);
  }
  assert.ok([...values.values()].every((value) => value !== ''));
  assert.ok(values.size <= keysAfterFirst + 1);
  assert.equal((await loadGameFromSlot(1, backend))?.season.year, 2026);
});

test('clearing slot 1 never resurrects the legacy single save', async () => {
  const { values, backend } = createBackend();
  values.set(
    LEGACY_SAVE_KEY,
    JSON.stringify({
      teams: initTeams(),
      playerTeam: 'giants',
      season: { year: 2026, schedule: [] },
      lineup: [],
    }),
  );
  assert.ok(await loadGame(backend));
  assert.equal(values.get(LEGACY_MIGRATED_KEY), '1');
  assert.equal(await clearSaveSlot(1, backend), true);
  assert.equal(await loadGameFromSlot(1, backend), null);
  assert.equal((await listSaveSlots(backend))[0]?.exists, false);
  // The legacy data itself is never deleted.
  assert.ok(values.get(LEGACY_SAVE_KEY));
});

test('an unreadable slot root is copied aside before a new save replaces it', async () => {
  const { values, backend } = createBackend();
  const garbage = JSON.stringify({ storageVersion: 99, from: 'a newer build' });
  values.set(SAVE_KEY(1), garbage);
  await assert.rejects(() => loadGameFromSlot(1, backend));

  assert.equal(await saveGameToSlot(createSave('tigers', 2026), 1, backend), true);
  const quarantined = [...values.entries()].filter(([key]) =>
    key.startsWith('npb_sim_v3_slot_1_quarantine_'),
  );
  assert.deepEqual(
    quarantined.map(([, value]) => value),
    [garbage],
  );
  assert.equal((await loadGameFromSlot(1, backend))?.playerTeam, 'tigers');
});

test('a new world replacing a damaged one keeps the old root; replacing a healthy one frees it', async () => {
  const { values, backend } = createDeletableBackend();
  const oldWorld = { ...withChampion(createSave('giants', 2026), 'old'), worldId: 'old-world' };
  assert.equal(await saveGameToSlot(oldWorld, 1, backend), true);
  const oldChunkKeys = [...values.keys()].filter((key) => key.includes('old-world'));
  assert.ok(oldChunkKeys.length > 0);

  // Healthy old world: a deliberate overwrite, so its chunks are garbage-collected.
  assert.equal(
    await saveGameToSlot({ ...createSave('tigers', 2026), worldId: 'new-world' }, 1, backend),
    true,
  );
  assert.ok(oldChunkKeys.every((key) => !values.has(key)));

  // Damaged old world (a chunk is missing): its root is preserved before being replaced.
  values.clear();
  assert.equal(await saveGameToSlot(oldWorld, 1, backend), true);
  const damagedRoot = values.get(SAVE_KEY(1))!;
  values.delete([...values.keys()].find((key) => key.includes('old-world_season'))!);
  await assert.rejects(() => loadGameFromSlot(1, backend));
  assert.equal(
    await saveGameToSlot({ ...createSave('tigers', 2026), worldId: 'third-world' }, 1, backend),
    true,
  );
  assert.ok(
    [...values.entries()].some(
      ([key, value]) => key.startsWith('npb_sim_v3_slot_1_quarantine_') && value === damagedRoot,
    ),
  );
});
