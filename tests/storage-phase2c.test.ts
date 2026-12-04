// Saves that stay small and fast, and say when they fail: box scores of old seasons
// trimmed to the memorable games, game months gzipped, a compact gzipped export, the
// game's own state saved without re-migrating it, autosaves coalesced to the newest, a
// failure told apart by its cause, and one tab at a time writing the saves.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  generateSchedule,
  initTeams,
  recommendedLineup,
  resetRandom,
} from '../src/engine';
import type { GameBoxScore } from '../src/engine';
import { createAutosaveQueue } from '../src/state/autosaveQueue';
import { FULL_BOX_SCORE_SEASONS, retainedBoxScores } from '../src/state/boxScoreRetention';
import { canCompress, isGzip, isPacked, packText, unpackText } from '../src/state/compression';
import { applySkip, initialState, type RuntimeState } from '../src/state/runtime';
import {
  SAVE_KEY,
  classifySaveError,
  exportSaveData,
  exportSaveFile,
  importSaveBytes,
  importSaveData,
  loadGameFromSlot,
  migrateSaveData,
  saveGameToSlot,
  trySaveGameToSlot,
  type GameSaveData,
  type SaveOutcome,
  type StorageBackend,
} from '../src/state/storage';
import { claimWriteAccess, type LockManagerLike, type WriteAccess } from '../src/state/tabLock';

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

function createBackend() {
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
}

/** A save with a week of real games in it (box scores, summaries, stats). */
function playedSave(): GameSaveData {
  configureRandom(mulberry32(5501), () => Date.UTC(2026, 0, 1));
  try {
    const teams = assignAllActiveRosters(initTeams());
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const state: RuntimeState = {
      ...initialState,
      worldId: 'phase2c-world',
      loading: false,
      screen: 'season',
      teams,
      playerTeam: 'giants',
      viewTeam: 'giants',
      lineup: recommendedLineup(teams.giants),
      season: { year: 2026, schedule },
      standings: calcStandings(schedule),
    };
    const played = applySkip(state, 'week');
    const save = migrateSaveData(played);
    assert.ok(save);
    assert.ok(Object.keys(save.gameBoxScores ?? {}).length > 0, 'the week left box scores');
    return save;
  } finally {
    resetRandom();
  }
}

test('large text is stored gzipped and reads back as it was; small text is left alone', async () => {
  assert.ok(canCompress(), 'Node has CompressionStream');
  const text = JSON.stringify(
    Array.from({ length: 400 }, (_, index) => ({ index, name: `選手${index}`, h: index % 7 })),
  );
  const packed = await packText(text);
  assert.ok(isPacked(packed));
  assert.ok(packed.length < text.length / 3, `${packed.length} of ${text.length}`);
  assert.equal(await unpackText(packed), text);
  assert.equal(await packText('{"small":true}'), '{"small":true}');
  assert.equal(await unpackText('{"plain":1}'), '{"plain":1}');
});

test('game months are stored compressed and load back exactly', async () => {
  const save = playedSave();
  const { values, backend } = createBackend();
  assert.equal(await saveGameToSlot(save, 1, backend), true);
  const root = JSON.parse(values.get(SAVE_KEY(1))!) as {
    archive: { gameMonths: Record<string, { key: string }> };
  };
  const months = Object.values(root.archive.gameMonths);
  assert.ok(months.length > 0);
  assert.ok(
    months.every((ref) => isPacked(values.get(ref.key)!)),
    'every month is packed',
  );
  const loaded = await loadGameFromSlot(1, backend);
  assert.deepEqual(loaded?.gameBoxScores, save.gameBoxScores);
  assert.deepEqual(loaded?.gameSummaries, save.gameSummaries);

  // A damaged packed chunk is caught, not loaded as something else.
  const [first] = months;
  values.set(first!.key, `${values.get(first!.key)!.slice(0, 40)}AAAA`);
  await assert.rejects(() => loadGameFromSlot(1, backend));
});

test('the game’s own state saves the same without being migrated again', async () => {
  const save = playedSave();
  const plain = createBackend();
  const trusted = createBackend();
  assert.equal(await saveGameToSlot(save, 1, plain.backend), true);
  assert.equal(await saveGameToSlot(save, 1, trusted.backend, { trusted: true }), true);
  const strip = (data: GameSaveData | null) => ({ ...data, ts: 0 });
  assert.deepEqual(
    strip(await loadGameFromSlot(1, trusted.backend)),
    strip(await loadGameFromSlot(1, plain.backend)),
  );
  // Same chunks, same keys.
  const archiveKeys = (values: Map<string, string>) =>
    [...values.keys()].filter((key) => key !== SAVE_KEY(1)).sort();
  assert.deepEqual(archiveKeys(trusted.values), archiveKeys(plain.values));
});

test('a root changed behind the page’s back is read again, not taken from memory', async () => {
  const save = playedSave();
  const { values, backend } = createBackend();
  assert.equal(await saveGameToSlot(save, 1, backend, { trusted: true }), true);
  // Another writer replaces the root with a different world's whose chunks are not here.
  const foreign = JSON.parse(values.get(SAVE_KEY(1))!) as Record<string, unknown>;
  const changed = JSON.stringify({
    ...foreign,
    worldId: 'another-world',
    archive: {
      schemaVersion: 1,
      seasons: { '2020': { key: 'missing-chunk', revision: 'x' } },
      retiredPlayerBuckets: {},
    },
  });
  values.set(SAVE_KEY(1), changed);
  assert.equal(await saveGameToSlot(save, 1, backend, { trusted: true }), true);
  // That root could not be loaded, so it was set aside before being replaced.
  const quarantined = [...values.entries()].filter(([key]) => key.includes('quarantine'));
  assert.equal(quarantined.length, 1, [...values.keys()].join(','));
  assert.equal(quarantined[0]![1], changed);
});

test('the export is compact gzipped JSON, and both it and plain JSON import', async () => {
  const save = playedSave();
  const json = exportSaveData(save);
  assert.ok(!json.includes('\n  '), 'no indentation');
  const file = await exportSaveFile(save, 'pennant-sim-test');
  assert.equal(file.fileName, 'pennant-sim-test.json.gz');
  const bytes = new Uint8Array(await file.blob.arrayBuffer());
  assert.ok(isGzip(bytes));
  assert.ok(bytes.length < json.length / 4, `${bytes.length} of ${json.length}`);
  const fromGzip = await importSaveBytes(bytes);
  const fromJson = await importSaveBytes(new TextEncoder().encode(json));
  assert.deepEqual(fromGzip, importSaveData(json));
  assert.deepEqual(fromJson, importSaveData(json));
  assert.equal(await importSaveBytes(new TextEncoder().encode('not a save')), null);
});

test('a failed save says why: a full disk, no storage, or something else', async () => {
  assert.equal(classifySaveError(new DOMException('full', 'QuotaExceededError')), 'quota');
  assert.equal(classifySaveError(new Error('IndexedDB is unavailable')), 'unavailable');
  assert.equal(classifySaveError(new Error('boom')), 'other');
  const full: StorageBackend = {
    async get() {
      return null;
    },
    async set() {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    },
  };
  const outcome = await trySaveGameToSlot(playedSave(), 2, full);
  assert.equal(outcome.ok, false);
  assert.equal(!outcome.ok && outcome.kind, 'quota');
});

test('autosaves run one at a time, and a burst saves only the first and the newest', async () => {
  const started: number[] = [];
  const results: Array<[number, boolean]> = [];
  let finish: () => void = () => {};
  const queue = createAutosaveQueue<{ seq: number; slot: number | null }>(
    async (item) => {
      started.push(item.seq);
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return { ok: true } as SaveOutcome;
    },
    (seq, outcome) => results.push([seq, outcome.ok]),
    (older, newer) => ({ ...newer, slot: newer.slot ?? older.slot }),
  );
  queue.request(1, { seq: 1, slot: null });
  queue.request(2, { seq: 2, slot: 3 });
  queue.request(3, { seq: 3, slot: null });
  queue.request(4, { seq: 4, slot: null });
  await Promise.resolve();
  assert.deepEqual(started, [1]);
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(started, [1, 4], 'the waiting saves collapsed into the newest');
  const idle = queue.idle();
  finish();
  await idle;
  assert.deepEqual(results, [
    [1, true],
    [4, true],
  ]);
});

test('the slot a new game was started for survives a coalesced autosave', async () => {
  const saved: Array<number | null> = [];
  let finish: () => void = () => {};
  const queue = createAutosaveQueue<{ slot: number | null }>(
    async (item) => {
      saved.push(item.slot);
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return { ok: true } as SaveOutcome;
    },
    () => {},
    (older, newer) => ({ slot: newer.slot ?? older.slot }),
  );
  queue.request(1, { slot: null });
  queue.request(2, { slot: 2 });
  queue.request(3, { slot: null });
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const idle = queue.idle();
  finish();
  await idle;
  assert.deepEqual(saved, [null, 2]);
});

/** Web Locks as one browser gives them out: a lock to one holder, taken over by a steal. */
function fakeLocks(): LockManagerLike {
  let holder: { abort: (error: Error) => void; release: () => void } | null = null;
  return {
    request(_name, options, callback) {
      if (holder && options.ifAvailable) return Promise.resolve(callback(null));
      if (holder && options.steal) {
        const abort = holder.abort;
        holder = null;
        abort(Object.assign(new Error('stolen'), { name: 'AbortError' }));
      }
      return new Promise((resolve, reject) => {
        const entry = { abort: reject, release: () => resolve(undefined) };
        holder = entry;
        void Promise.resolve(callback({})).then(() => {
          if (holder === entry) holder = null;
          entry.release();
        });
      });
    },
  };
}

test('one tab writes the saves; another opens read-only until it takes over', async () => {
  const locks = fakeLocks();
  const first: WriteAccess[] = [];
  const second: WriteAccess[] = [];
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  claimWriteAccess((access) => first.push(access), { locks });
  await settle();
  claimWriteAccess((access) => second.push(access), { locks });
  await settle();
  assert.equal(first.at(-1), 'held');
  assert.equal(second.at(-1), 'elsewhere');

  claimWriteAccess((access) => second.push(access), { locks, steal: true });
  await settle();
  assert.equal(second.at(-1), 'held');
  assert.equal(first.at(-1), 'lost', 'the first tab hears it lost the saves');

  const plain: WriteAccess[] = [];
  claimWriteAccess((access) => plain.push(access), { locks: null });
  assert.deepEqual(plain, ['unsupported']);
});

function box(gameId: string, year: number, events: string[] = []): GameBoxScore {
  return {
    gameId,
    date: `${year}-05-01`,
    seasonYear: year,
    homeKey: 'giants',
    awayKey: 'tigers',
    homeScore: 3,
    awayScore: 2,
    homeHits: 8,
    awayHits: 6,
    homeErrors: 0,
    awayErrors: 1,
    innings: [],
    extraInnings: false,
    tie: false,
    walkoff: false,
    shutoutTeam: null,
    decisions: { winner: null, loser: null, save: null },
    headline: null,
    hasBoxScore: true,
    batterLines: [],
    pitcherLines: [],
    notableEvents: events.map((type) => ({ type, playerId: 'p', playerName: 'P', text: '' })),
  } as unknown as GameBoxScore;
}

test('old seasons keep only the box scores the record books remember', () => {
  const year = 2040;
  const recent = year - FULL_BOX_SCORE_SEASONS + 1;
  const boxes = {
    'g-now': box('g-now', year),
    'g-recent': box('g-recent', recent),
    'g-old': box('g-old', recent - 1),
    'g-old-nohit': box('g-old-nohit', recent - 3, ['noHitter']),
    'postseason:2030:js:1': box('postseason:2030:js:1', 2030),
    'g-old-feat': box('g-old-feat', 2031),
    'g-old-notice': box('g-old-notice', 2032),
    'g-old-article': box('g-old-article', 2033),
    'g-old-walkoff': box('g-old-walkoff', 2034, ['grandSlam']),
  };
  const kept = retainedBoxScores({
    year,
    gameBoxScores: boxes,
    achievementHistory: [{ feat: { gameId: 'g-old-feat' } } as never],
    notices: [{ id: 'n', title: 't', body: 'b', gameId: 'g-old-notice' }],
    narrativeArticles: { '2033': [{ articleId: 'game:g-old-article' } as never] },
  });
  assert.deepEqual(Object.keys(kept).sort(), [
    'g-now',
    'g-old-article',
    'g-old-feat',
    'g-old-nohit',
    'g-old-notice',
    'g-recent',
    'postseason:2030:js:1',
  ]);
  // Nothing old to drop: the same object, so the save rewrites nothing.
  const fresh = { 'g-now': boxes['g-now'], 'g-recent': boxes['g-recent'] };
  assert.equal(retainedBoxScores({ year, gameBoxScores: fresh }), fresh);
});
