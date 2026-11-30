import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  generateSchedule,
  initTeams,
  resetRandom,
  type AchievementEvent,
  type SeasonHonorRecord,
} from '../src/engine/index.ts';
import {
  exportSaveData,
  importSaveData,
  loadGameFromSlot,
  migrateSaveData,
  saveGameToSlot,
  type ChampionRecord,
  type GameSaveData,
  type StorageBackend,
} from '../src/state/storage.ts';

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

const createBackend = (): StorageBackend => {
  const values = new Map<string, string>();
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
};

const feat: AchievementEvent = {
  id: 'feat:g-2026-05-01-1:pit-1:combinedNoHitter',
  kind: 'feat',
  playerId: 'pit-1',
  playerName: '佐藤 隆',
  teamKey: 'giants',
  metricLabel: '継投ノーヒットノーラン',
  value: 1,
  previousValue: null,
  previousHolderName: null,
  year: 2026,
  date: '2026-05-01',
  feat: {
    type: 'combinedNoHitter',
    gameId: 'g-2026-05-01-1',
    opponentKey: 'tigers',
    postseason: false,
    occurrence: 1,
    playerCount: 1,
    pitcherNames: ['佐藤 隆', '田中 悠'],
  },
};

const record = (value: number, date: string): AchievementEvent => ({
  id: 'careerRecord:pit-7:k:2351',
  kind: 'careerRecord',
  playerId: 'pit-7',
  playerName: '島田 拓也',
  teamKey: 'giants',
  metricLabel: '奪三振',
  value,
  previousValue: 2351,
  previousHolderName: '金子 誠',
  year: 2026,
  date,
});

const honor = (honorId: SeasonHonorRecord['honorId']): SeasonHonorRecord => ({
  year: 2026,
  league: 'central',
  honorId,
  playerId: `p-${honorId}`,
  playerName: '受賞者',
  teamKey: 'giants',
  summary: '.320 30本 100打点',
});

const champion: ChampionRecord = {
  year: 2026,
  champion: 'giants',
  runnerUp: 'hawks',
  interleague: { champion: 'hawks', w: 13, l: 5, d: 0 },
  vacantHonors: ['sawamura'],
};

function createSave(): GameSaveData {
  const migrated = migrateSaveData({
    teams: initTeams(),
    playerTeam: 'giants',
    viewTeam: 'giants',
    season: { year: 2027, schedule: generateSchedule(2027, { rainoutRate: 0, maxRainouts: 0 }) },
    lineup: [],
  });
  assert.ok(migrated);
  return {
    ...migrated,
    // An older save appended the record once per skip that extended it.
    achievementHistory: [feat, record(2376, '2026-07-01'), record(2408, '2026-08-01')],
    honorHistory: [
      honor('mvp'),
      honor('tripleCrown'),
      honor('pitchingTripleCrown'),
      honor('sawamura'),
      honor('japanSeriesMvp'),
      honor('climaxMvp'),
    ],
    championHistory: [champion],
  };
}

test('feats, the new honors and the year record survive a save and load', async () => {
  configureRandom(mulberry32(20261130), () => Date.UTC(2026, 0, 1));
  try {
    const backend = createBackend();
    assert.equal(await saveGameToSlot(createSave(), 1, backend), true);
    const loaded = await loadGameFromSlot(1, backend);
    assert.ok(loaded);
    assert.deepEqual(loaded.achievementHistory[0], feat, "'feat' and its details are kept");
    assert.equal(loaded.achievementHistory.length, 2, 'the duplicated record loads as one entry');
    assert.equal(loaded.achievementHistory[1]?.value, 2408);
    assert.equal(loaded.achievementHistory[1]?.previousValue, 2351);
    assert.deepEqual(
      loaded.honorHistory?.map((entry) => entry.honorId),
      ['mvp', 'tripleCrown', 'pitchingTripleCrown', 'sawamura', 'japanSeriesMvp', 'climaxMvp'],
    );
    const year = loaded.championHistory.find((entry) => entry.year === 2026);
    assert.deepEqual(year?.interleague, champion.interleague);
    assert.deepEqual(year?.vacantHonors, ['sawamura']);

    // Export/import goes through the same migration.
    const imported = importSaveData(exportSaveData(loaded));
    assert.deepEqual(imported?.achievementHistory, loaded.achievementHistory);
    assert.deepEqual(imported?.championHistory, loaded.championHistory);
  } finally {
    resetRandom();
  }
});

test('older year records and achievements load without the new fields', () => {
  const migrated = migrateSaveData({
    teams: initTeams(),
    playerTeam: 'giants',
    viewTeam: 'giants',
    season: { year: 2027, schedule: [] },
    lineup: [],
    championHistory: [{ year: 2026, champion: 'giants' }],
    achievementHistory: [{ ...record(2376, '2026-07-01'), feat: undefined }],
    honorHistory: [{ ...honor('mvp') }, { ...honor('mvp'), honorId: 'madeUpAward' }],
  });
  assert.ok(migrated);
  assert.equal(migrated.championHistory[0]?.interleague, undefined);
  assert.equal(migrated.championHistory[0]?.vacantHonors, undefined);
  assert.equal(migrated.achievementHistory[0]?.feat, undefined);
  assert.deepEqual(
    migrated.honorHistory?.map((entry) => entry.honorId),
    ['mvp'],
    'unknown honors are still dropped',
  );
});

test('announced pace notices survive a save; older saves start from the list', async () => {
  configureRandom(mulberry32(20261201), () => Date.UTC(2026, 0, 1));
  try {
    const backend = createBackend();
    const announcedPace = { year: 2027, ids: ['pace:2027:p1:hr', 'pace:2027:p2:w'] };
    assert.equal(await saveGameToSlot({ ...createSave(), announcedPace }, 1, backend), true);
    const loaded = await loadGameFromSlot(1, backend);
    assert.deepEqual(loaded?.announcedPace, announcedPace);
    assert.deepEqual(importSaveData(exportSaveData(loaded!))?.announcedPace, announcedPace);

    const legacy = (extra: Record<string, unknown>) =>
      migrateSaveData({
        teams: initTeams(),
        playerTeam: 'giants',
        viewTeam: 'giants',
        season: { year: 2027, schedule: [] },
        lineup: [],
        notices: [
          { id: 'pace:2027:p3:h', title: '記録ペース', body: '' },
          { id: 'pace:2026:p4:h', title: '前年の記録ペース', body: '' },
          { id: 'game:g-1', title: '試合', body: '' },
        ],
        ...extra,
      })?.announcedPace;
    // Saved before the field: this season's pace notices still listed count as announced.
    assert.deepEqual(legacy({}), { year: 2027, ids: ['pace:2027:p3:h'] });
    // A malformed value is rebuilt the same way; stray ids are dropped.
    assert.deepEqual(legacy({ announcedPace: { year: 'soon', ids: 'x' } }), {
      year: 2027,
      ids: ['pace:2027:p3:h'],
    });
    assert.deepEqual(legacy({ announcedPace: { year: 2027, ids: ['a', 3, 'a'] } }), {
      year: 2027,
      ids: ['a'],
    });
  } finally {
    resetRandom();
  }
});
