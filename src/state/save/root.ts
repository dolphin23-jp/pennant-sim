/**
 * A v4 slot root: the small current-state envelope and the index of the immutable archive
 * chunks that hold the rest of the world. Saving writes the chunks first and the root last.
 */
import { WORLD_ARCHIVE_SCHEMA_VERSION, WORLD_STORAGE_VERSION } from '../worldArchive';
import type { ArchiveChunkRef, WorldArchiveIndex } from '../worldArchive';
import type { GameSaveData } from './types';

export interface PersistedSaveV4 {
  storageVersion: typeof WORLD_STORAGE_VERSION;
  uiVersion: 2;
  worldId: string;
  current: GameSaveData;
  archive: WorldArchiveIndex;
  ts: number;
}

function isArchiveRef(value: unknown): value is ArchiveChunkRef {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<ArchiveChunkRef>;
  return typeof raw.key === 'string' && typeof raw.revision === 'string';
}

function parseArchiveRefMap(value: unknown): Record<string, ArchiveChunkRef> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const refs: Record<string, ArchiveChunkRef> = {};
  for (const [key, candidate] of Object.entries(value)) {
    if (!isArchiveRef(candidate)) return null;
    refs[key] = candidate;
  }
  return refs;
}

export function parsePersistedSaveV4(value: unknown): PersistedSaveV4 | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<PersistedSaveV4> & { archive?: Partial<WorldArchiveIndex> };
  if (
    raw.storageVersion !== WORLD_STORAGE_VERSION ||
    raw.uiVersion !== 2 ||
    typeof raw.worldId !== 'string' ||
    !raw.current ||
    typeof raw.current !== 'object' ||
    !raw.archive ||
    raw.archive.schemaVersion !== WORLD_ARCHIVE_SCHEMA_VERSION ||
    typeof raw.ts !== 'number'
  ) {
    return null;
  }
  const seasons = parseArchiveRefMap(raw.archive.seasons);
  const retiredPlayerBuckets = parseArchiveRefMap(raw.archive.retiredPlayerBuckets);
  const articleYears = parseArchiveRefMap(raw.archive.articleYears ?? {}) ?? {};
  const gameMonths = parseArchiveRefMap(raw.archive.gameMonths ?? {});
  if (!seasons || !retiredPlayerBuckets || !gameMonths) return null;
  return {
    storageVersion: WORLD_STORAGE_VERSION,
    uiVersion: 2,
    worldId: raw.worldId,
    current: raw.current as GameSaveData,
    archive: {
      schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
      seasons,
      retiredPlayerBuckets,
      ...(Object.keys(articleYears).length ? { articleYears } : {}),
      ...(Object.keys(gameMonths).length ? { gameMonths } : {}),
    },
    ts: raw.ts,
  };
}

export function parseJson(raw: string): unknown {
  return JSON.parse(raw) as unknown;
}

export function allArchiveRefs(archive: WorldArchiveIndex): ArchiveChunkRef[] {
  return [
    ...Object.values(archive.seasons),
    ...Object.values(archive.gameMonths ?? {}),
    ...Object.values(archive.retiredPlayerBuckets),
    ...Object.values(archive.articleYears ?? {}),
  ];
}
