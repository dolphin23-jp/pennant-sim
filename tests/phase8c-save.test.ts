// 8c 保存: a file that cannot be loaded says why (not a save, damaged, from a newer version,
// or the browser refusing the write), and a sound export still loads.
import assert from 'node:assert/strict';
import test from 'node:test';

import { initTeams } from '../src/engine';
import {
  SAVE_IMPORT_FAILURE_MESSAGE,
  exportSaveData,
  exportSaveFile,
  importSaveFileToSlot,
  migrateSaveData,
  readSaveBytes,
  readSaveText,
  type GameSaveData,
  type StorageBackend,
} from '../src/state/storage';

function smallSave(): GameSaveData {
  const save = migrateSaveData({
    teams: initTeams(),
    playerTeam: 'giants',
    viewTeam: 'giants',
    season: { year: 2026, schedule: [] },
  });
  assert.ok(save);
  return save;
}

function memory(): StorageBackend & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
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
}

test('a file that is not a save, a damaged one and a newer one are told apart', async () => {
  const json = exportSaveData(smallSave());
  const sound = readSaveText(json);
  assert.equal(sound.ok, true);

  const reason = (text: string) => {
    const read = readSaveText(text);
    return read.ok ? 'ok' : read.reason;
  };
  assert.equal(reason('メモ帳に書いた文章'), 'not-a-save');
  assert.equal(reason('[1, 2, 3]'), 'not-a-save');
  assert.equal(reason('{"name":"another app"}'), 'not-a-save');
  // Cut off part way, as a download that stopped.
  assert.equal(reason(json.slice(0, Math.floor(json.length / 2))), 'damaged');
  // Written by a build with a newer save format.
  const newer = JSON.stringify({ ...(JSON.parse(json) as object), uiVersion: 3 });
  assert.equal(reason(newer), 'newer');

  // The gzipped export: whole, cut off, and bytes that are not text at all.
  const file = await exportSaveFile(smallSave(), 'pennant-sim-test');
  const bytes = new Uint8Array(await file.blob.arrayBuffer());
  assert.equal((await readSaveBytes(bytes)).ok, true);
  const cut = await readSaveBytes(bytes.slice(0, Math.floor(bytes.length / 2)));
  assert.equal(cut.ok ? 'ok' : cut.reason, 'damaged');
  const binary = await readSaveBytes(new Uint8Array([0xc3, 0x28, 0xa0, 0xa1, 0x00, 0x80]));
  assert.equal(binary.ok ? 'ok' : binary.reason, 'not-a-save');
});

test('loading a file into a slot says why it failed, and every reason has words', async () => {
  const json = exportSaveData(smallSave());
  const blob = (text: string) => new Blob([text], { type: 'application/json' });

  const stored = memory();
  assert.deepEqual(await importSaveFileToSlot(blob(json), 2, stored), { ok: true });
  assert.ok(stored.values.size > 0, 'the save was written');

  assert.deepEqual(await importSaveFileToSlot(blob('hello'), 2, memory()), {
    ok: false,
    reason: 'not-a-save',
  });
  const refusing: StorageBackend = {
    async get() {
      return null;
    },
    async set() {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    },
  };
  assert.deepEqual(await importSaveFileToSlot(blob(json), 2, refusing), {
    ok: false,
    reason: 'storage',
  });

  for (const reason of ['not-a-save', 'damaged', 'newer', 'storage'] as const) {
    const message = SAVE_IMPORT_FAILURE_MESSAGE[reason];
    assert.ok(message.length > 20, reason);
    assert.doesNotMatch(message, /undefined|null/, reason);
  }
});
