/**
 * The save slots as the game uses them: save, load, list, clear, export and import, each
 * slot's writes queued so they land in order.
 */
import { canCompress, gunzipText, gzipText, isGzip } from '../compression';
import { tombstoneArchiveChunk } from '../worldArchive';
import {
  LEGACY_MIGRATED_KEY,
  LEGACY_SAVE_KEY,
  SAVE_KEY,
  SAVE_SLOTS,
  type GameSaveData,
  type SaveSlot,
  type SaveSlotSummary,
  type StorageBackend,
} from './types';
import { browserStorage, getActiveSaveSlot, requestPersistenceOnce } from './backends';
import { migrateSaveData } from './migrate';
import { allArchiveRefs, parseJson, parsePersistedSaveV4 } from './root';
import { loadPersistedSaveV4, persistGameV4, rememberRoot, type PersistOptions } from './archive';
import { cleanUpAfterCommit } from './cleanup';

/** The whole save as one JSON document, compact (an indented export was twice the size). */
export function exportSaveData(data: GameSaveData): string {
  const migrated = migrateSaveData(data);
  if (!migrated) throw new Error('Save data could not be exported.');
  return `${JSON.stringify({ ...migrated, uiVersion: 2 })}\n`;
}

/** The export file: gzipped JSON (`.json.gz`) where the browser can compress, else JSON. */
export async function exportSaveFile(
  data: GameSaveData,
  baseName: string,
): Promise<{ blob: Blob; fileName: string }> {
  const json = exportSaveData(data);
  if (!canCompress())
    return { blob: new Blob([json], { type: 'application/json' }), fileName: `${baseName}.json` };
  return {
    blob: new Blob([(await gzipText(json)) as BlobPart], { type: 'application/gzip' }),
    fileName: `${baseName}.json.gz`,
  };
}

/** The `uiVersion` an export carries; a larger one was written by a newer build. */
export const EXPORT_UI_VERSION = 2;

/** Why an export file could not be read (8c), so the player is told in words. */
export type SaveImportFailure = 'not-a-save' | 'damaged' | 'newer';

export type SaveReadResult =
  { ok: true; data: GameSaveData } | { ok: false; reason: SaveImportFailure };

/** An export's text as a save, or why it is not one. */
export function readSaveText(serialized: string): SaveReadResult {
  let raw: unknown;
  try {
    raw = parseJson(serialized);
  } catch {
    // A JSON object cut off part way is a damaged export; any other text is not a save.
    return {
      ok: false,
      reason: serialized.trimStart().startsWith('{') ? 'damaged' : 'not-a-save',
    };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { ok: false, reason: 'not-a-save' };
  const record = raw as Record<string, unknown>;
  if (typeof record.uiVersion === 'number' && record.uiVersion > EXPORT_UI_VERSION)
    return { ok: false, reason: 'newer' };
  // Every save this game has written holds the clubs.
  if (!('teams' in record)) return { ok: false, reason: 'not-a-save' };
  try {
    const data = migrateSaveData(raw);
    return data ? { ok: true, data } : { ok: false, reason: 'damaged' };
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}

/** An export file's bytes (the gzipped export or plain JSON) as a save, or why not. */
export async function readSaveBytes(bytes: Uint8Array): Promise<SaveReadResult> {
  let text: string;
  try {
    text = isGzip(bytes)
      ? await gunzipText(bytes)
      : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // A gzip stream that ends early is a damaged export; bytes that are not text are not a save.
    return { ok: false, reason: isGzip(bytes) ? 'damaged' : 'not-a-save' };
  }
  return readSaveText(text);
}

export function importSaveData(serialized: string): GameSaveData | null {
  const read = readSaveText(serialized);
  return read.ok ? read.data : null;
}

/** An export file's save, whether it is the gzipped export or plain JSON. */
export async function importSaveBytes(bytes: Uint8Array): Promise<GameSaveData | null> {
  const read = await readSaveBytes(bytes);
  return read.ok ? read.data : null;
}

export async function migrateLegacySaveToSlotOne(
  backend: StorageBackend = browserStorage,
): Promise<boolean> {
  // Serialized with slot-1 writes so concurrent callers (load + slot listing) migrate once.
  return queueSlotWrite(backend, 1, async () => {
    if (await backend.get(LEGACY_MIGRATED_KEY)) return false;
    const legacyRaw = await backend.get(LEGACY_SAVE_KEY);
    if (!legacyRaw) return false;
    const currentSlotOne = await backend.get(SAVE_KEY(1));
    if (currentSlotOne) {
      // Slot 1 already holds a save, so the legacy one was migrated before this marker existed.
      await backend.set(LEGACY_MIGRATED_KEY, '1');
      return false;
    }
    const migrated = importSaveData(legacyRaw);
    if (!migrated) return false;
    await persistGameV4(migrated, 1, backend, migrated.ts ?? Date.now());
    await backend.set(LEGACY_MIGRATED_KEY, '1');
    return true;
  });
}

const saveQueues = new WeakMap<StorageBackend, Map<SaveSlot, Promise<unknown>>>();
async function queueSlotWrite<T>(
  backend: StorageBackend,
  slot: SaveSlot,
  write: () => Promise<T>,
): Promise<T> {
  const queues = saveQueues.get(backend) ?? new Map<SaveSlot, Promise<unknown>>();
  saveQueues.set(backend, queues);
  const pending = (queues.get(slot) ?? Promise.resolve()).catch(() => {}).then(write);
  queues.set(slot, pending);
  try {
    return await pending;
  } finally {
    if (queues.get(slot) === pending) queues.delete(slot);
  }
}

/** Why a save did not reach storage, in the terms the player can act on. */
export type SaveFailureKind = 'quota' | 'unavailable' | 'other';

export type SaveOutcome = { ok: true } | { ok: false; kind: SaveFailureKind; message: string };

/**
 * A storage error's kind: the disk (or the browser's share of it) is full, there is no
 * storage to write to at all (a private window, a blocked site), or something else.
 */
export function classifySaveError(error: unknown): SaveFailureKind {
  const name = error instanceof Error || error instanceof DOMException ? error.name : '';
  const message = error instanceof Error || error instanceof DOMException ? error.message : '';
  const code = error instanceof DOMException ? error.code : 0;
  if (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014 ||
    /quota|disk is full|no space/i.test(message)
  )
    return 'quota';
  if (name === 'SecurityError' || /unavailable|read-only|not allowed/i.test(message))
    return 'unavailable';
  return 'other';
}

export async function trySaveGameToSlot(
  data: GameSaveData,
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
  options: PersistOptions = {},
): Promise<SaveOutcome> {
  try {
    if (backend === browserStorage) requestPersistenceOnce();
    await queueSlotWrite(backend, slot, () =>
      persistGameV4(data, slot, backend, Date.now(), options),
    );
    return { ok: true };
  } catch (error) {
    console.error(error);
    return {
      ok: false,
      kind: classifySaveError(error),
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function saveGameToSlot(
  data: GameSaveData,
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
  options: PersistOptions = {},
): Promise<boolean> {
  return (await trySaveGameToSlot(data, slot, backend, options)).ok;
}

export async function clearSaveSlot(
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
): Promise<boolean> {
  return queueSlotWrite(backend, slot, async () => {
    try {
      const raw = await backend.get(SAVE_KEY(slot));
      if (raw) {
        try {
          const persisted = parsePersistedSaveV4(parseJson(raw));
          if (persisted) {
            for (const ref of allArchiveRefs(persisted.archive)) {
              try {
                await tombstoneArchiveChunk(backend, ref);
              } catch {
                // The slot itself is still cleared even if an unreachable chunk remains.
              }
            }
          }
        } catch {
          // Corrupted roots can still be cleared deliberately.
        }
      }
      rememberRoot(backend, slot, null);
      await backend.set(SAVE_KEY(slot), '');
      // An empty slot names nothing, so this page's unclaimed chunk writes go too.
      await cleanUpAfterCommit(backend, slot, new Set(), [], null);
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  });
}

/** Empty slots return null; corrupted roots or archive chunks throw instead of being overwritten silently. */
export async function loadGameFromSlot(
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
): Promise<GameSaveData | null> {
  await migrateLegacySaveToSlotOne(backend);
  const raw = await backend.get(SAVE_KEY(slot));
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = parseJson(raw);
  } catch {
    throw new Error(
      `Save data in slot ${slot} could not be read. It may be corrupted or from an incompatible version.`,
    );
  }

  const persistedV4 = parsePersistedSaveV4(parsed);
  if (persistedV4) {
    const loaded = await loadPersistedSaveV4(persistedV4, backend);
    rememberRoot(backend, slot, { raw, root: persistedV4 });
    return loaded;
  }

  const legacy = migrateSaveData(parsed);
  if (!legacy) {
    throw new Error(
      `Save data in slot ${slot} could not be read. It may be corrupted or from an incompatible version.`,
    );
  }
  return legacy;
}

export async function saveGame(
  data: GameSaveData,
  backend: StorageBackend = browserStorage,
): Promise<boolean> {
  return (await trySaveGame(data, backend)).ok;
}

/** The active slot's save, with why it failed when it did. */
export async function trySaveGame(
  data: GameSaveData,
  backend: StorageBackend = browserStorage,
  options: PersistOptions = {},
): Promise<SaveOutcome> {
  let slot: SaveSlot;
  try {
    slot = await getActiveSaveSlot(backend);
  } catch (error) {
    return {
      ok: false,
      kind: classifySaveError(error),
      message: error instanceof Error ? error.message : String(error),
    };
  }
  return trySaveGameToSlot(data, slot, backend, options);
}

export async function loadGame(
  backend: StorageBackend = browserStorage,
): Promise<GameSaveData | null> {
  await migrateLegacySaveToSlotOne(backend);
  const slot = await getActiveSaveSlot(backend);
  return loadGameFromSlot(slot, backend);
}

function slotSummaryFromRaw(slot: SaveSlot, raw: string): SaveSlotSummary {
  try {
    const parsed = parseJson(raw);
    const persisted = parsePersistedSaveV4(parsed);
    if (persisted) {
      const current = migrateSaveData(persisted.current);
      if (!current) {
        return { slot, exists: false, playerTeam: null, year: null, updatedAt: null };
      }
      return {
        slot,
        exists: true,
        playerTeam: current.playerTeam,
        year: current.season.year,
        updatedAt: persisted.ts,
      };
    }
    const legacy = migrateSaveData(parsed);
    return legacy
      ? {
          slot,
          exists: true,
          playerTeam: legacy.playerTeam,
          year: legacy.season.year,
          updatedAt: legacy.ts ?? null,
        }
      : { slot, exists: false, playerTeam: null, year: null, updatedAt: null };
  } catch {
    return { slot, exists: false, playerTeam: null, year: null, updatedAt: null };
  }
}

export async function listSaveSlots(
  backend: StorageBackend = browserStorage,
): Promise<SaveSlotSummary[]> {
  await migrateLegacySaveToSlotOne(backend);
  return Promise.all(
    SAVE_SLOTS.map(async (slot) => {
      const raw = await backend.get(SAVE_KEY(slot));
      return raw
        ? slotSummaryFromRaw(slot, raw)
        : { slot, exists: false, playerTeam: null, year: null, updatedAt: null };
    }),
  );
}

export async function importSaveToSlot(
  serialized: string,
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
): Promise<boolean> {
  const data = importSaveData(serialized);
  return data ? saveGameToSlot(data, slot, backend) : false;
}

/** Why a file was not put in a slot: the file itself, or the browser refusing the write. */
export type SaveImportOutcome = { ok: true } | { ok: false; reason: SaveImportFailure | 'storage' };

export async function importSaveFileToSlot(
  file: Blob,
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
): Promise<SaveImportOutcome> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { ok: false, reason: 'damaged' };
  }
  const read = await readSaveBytes(bytes);
  if (!read.ok) return read;
  return (await saveGameToSlot(read.data, slot, backend))
    ? { ok: true }
    : { ok: false, reason: 'storage' };
}

/** What the player reads when a file could not be loaded (8c). */
export const SAVE_IMPORT_FAILURE_MESSAGE: Readonly<Record<SaveImportFailure | 'storage', string>> =
  {
    'not-a-save':
      'このファイルはこのゲームのセーブではないため、読み込めませんでした。「書き出す」で保存したファイル（.json.gz または .json）を選んでください。',
    damaged:
      'セーブファイルが壊れているため、読み込めませんでした。ファイルが途中で切れているか、中身が欠けています。書き出し直したファイルでお試しください。',
    newer:
      'このセーブは、より新しい版のゲームで書き出されたため、この版では読み込めません。ページを再読み込みして最新の版にしてから、お試しください。',
    storage:
      'ファイルは読めましたが、ブラウザへの保存に失敗しました。保存領域の空きや、サイトデータの設定をご確認ください。',
  };

/** Hand the browser a file to download. */
function downloadBlob(blob: Blob, fileName: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  try {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Some browsers start the download after the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/** Export a save held in memory, as when storage refuses it. */
export async function downloadSaveData(data: GameSaveData, label: string): Promise<boolean> {
  try {
    const file = await exportSaveFile(data, `pennant-sim-${label}-${data.season.year}`);
    return downloadBlob(file.blob, file.fileName);
  } catch {
    return false;
  }
}

export async function downloadSaveSlot(
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
): Promise<boolean> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const data = await loadGameFromSlot(slot, backend);
  if (!data) return false;
  return downloadSaveData(data, `slot-${slot}`);
}

/** How much of the browser's storage this site uses, and its share; null where unknown. */
export async function storageUsage(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const { usage, quota } = await navigator.storage.estimate();
    return typeof usage === 'number' && typeof quota === 'number' ? { usage, quota } : null;
  } catch {
    return null;
  }
}
