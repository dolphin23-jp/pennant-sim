/**
 * Save Architecture v4: the world's history is split into immutable, content-addressed
 * chunks (a season, a month of games, a bucket of retired players), so an autosave rewrites
 * only what changed and commits by writing the small root last.
 */
import { migrateArticleArchive, type ArticleArchive } from '../../narrative/protocol';
import { migrateNarrativeEventsLenient } from '../../narrative/ledger';
import type { NarrativeEvent, NarrativeEventLedger } from '../../narrative/types';
import type {
  AccumulatedStats,
  AchievementEvent,
  AllStarRecord,
  GameBoxScore,
  GameSummary,
  Player,
  PlayerStats,
  SeasonHonorRecord,
  SeasonTitleRecord,
  YearlyPlayerRecords,
} from '../../engine';
import {
  WORLD_ARCHIVE_SCHEMA_VERSION,
  WORLD_STORAGE_VERSION,
  contentRevision,
  createEmptyWorldArchiveIndex,
  createWorldId,
  gameMonthArchiveKey,
  readArchiveChunk,
  retiredPlayerArchiveKey,
  seasonArchiveKey,
  writeArchiveChunk,
} from '../worldArchive';
import type { ArchiveChunkRef, WorldArchiveIndex } from '../worldArchive';
import { seasonAllStar } from '../allStarStorage';
import { SAVE_KEY, quarantineSaveKey } from './types';
import type { ChampionRecord, GameSaveData, SaveSlot, StorageBackend } from './types';
import { mergedNarrative, migrateSaveData } from './migrate';
import {
  migrateAchievementHistory,
  migrateAwardHistory,
  migrateChampionHistory,
  migrateHonorHistory,
  migrateYearlyStats,
  withEstimatedRunsForGeneratedSeasons,
} from './migrate/history';
import {
  isValidPlayerShape,
  migrateGameBoxScores,
  migrateGameSummaries,
  migrateStatLine,
} from './migrate/shapes';
import { allArchiveRefs, parseJson, parsePersistedSaveV4, type PersistedSaveV4 } from './root';
import { cleanUpAfterCommit, rememberUncommittedChunk } from './cleanup';

interface SeasonArchiveChunk {
  /** Optional on pre-ledger v4 chunks; empty years preserve their original revision. */
  narrativeEvents?: NarrativeEvent[];
  schemaVersion: typeof WORLD_ARCHIVE_SCHEMA_VERSION;
  year: number;
  yearlyStats: YearlyPlayerRecords[string];
  championHistory: ChampionRecord[];
  awardHistory: SeasonTitleRecord[];
  achievementHistory: AchievementEvent[];
  /** Written only for years that have honors, so older chunks keep their revisions. */
  honorHistory?: SeasonHonorRecord[];
  /** Written only for years with an All-Star game, likewise. */
  allStar?: AllStarRecord;
  /** Only on chunks written before games moved to month chunks; read, never written. */
  gameSummaries?: Record<string, GameSummary>;
  gameBoxScores?: Record<string, GameBoxScore>;
  /** Load-time only: events in this chunk that failed validation. Never written. */
  rejectedNarrativeEvents?: unknown[];
}

interface GameMonthArchiveChunk {
  schemaVersion: typeof WORLD_ARCHIVE_SCHEMA_VERSION;
  /** `YYYY-MM` of the games' dates. */
  month: string;
  gameSummaries: Record<string, GameSummary>;
  gameBoxScores: Record<string, GameBoxScore>;
}

interface RetiredPlayerArchiveEntry {
  order: number;
  player: Player;
  careerStats?: PlayerStats;
  leagueCareerStats?: PlayerStats;
}

interface RetiredPlayerArchiveChunk {
  schemaVersion: typeof WORLD_ARCHIVE_SCHEMA_VERSION;
  bucket: number;
  entries: RetiredPlayerArchiveEntry[];
}

const RETIRED_PLAYER_BUCKET_COUNT = 64;

function yearFromDate(date: string, fallback: number): number {
  const match = /^(\d{4})/.exec(date);
  const parsed = match ? Number.parseInt(match[1], 10) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

function emptySeasonArchive(year: number): SeasonArchiveChunk {
  return {
    schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
    year,
    yearlyStats: [],
    championHistory: [],
    awardHistory: [],
    achievementHistory: [],
  };
}

function buildSeasonArchives(data: GameSaveData): Map<number, SeasonArchiveChunk> {
  const chunks = new Map<number, SeasonArchiveChunk>();
  const getChunk = (year: number): SeasonArchiveChunk => {
    const existing = chunks.get(year);
    if (existing) return existing;
    const created = emptySeasonArchive(year);
    chunks.set(year, created);
    return created;
  };

  for (const [yearKey, entries] of Object.entries(data.yearlyStats)) {
    const year = Number.parseInt(yearKey, 10);
    if (Number.isFinite(year) && entries.length) getChunk(year).yearlyStats = entries;
  }
  for (const record of data.championHistory) getChunk(record.year).championHistory.push(record);
  for (const record of data.awardHistory) getChunk(record.year).awardHistory.push(record);
  for (const event of data.achievementHistory) getChunk(event.year).achievementHistory.push(event);
  for (const honor of data.honorHistory ?? []) {
    const chunk = getChunk(honor.year);
    chunk.honorHistory = [...(chunk.honorHistory ?? []), honor];
  }
  for (const record of data.allStarHistory ?? []) getChunk(record.year).allStar = record;
  for (const [year, events] of Object.entries(data.narrativeEvents ?? {})) {
    if (events.length) getChunk(Number(year)).narrativeEvents = events;
  }
  return chunks;
}

function monthFromDate(date: string, fallbackYear: number): string {
  const match = /^(\d{4})-(\d{2})/.exec(date);
  return match ? `${match[1]}-${match[2]}` : `${yearFromDate(date, fallbackYear)}-00`;
}

/** Games are the bulk of a season; grouping them by month keeps each autosave's rewrite to
 * the month being played instead of the whole season so far. */
function buildGameMonthArchives(data: GameSaveData): Map<string, GameMonthArchiveChunk> {
  const chunks = new Map<string, GameMonthArchiveChunk>();
  const getChunk = (month: string): GameMonthArchiveChunk => {
    let chunk = chunks.get(month);
    if (!chunk) {
      chunk = {
        schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
        month,
        gameSummaries: {},
        gameBoxScores: {},
      };
      chunks.set(month, chunk);
    }
    return chunk;
  };
  for (const [gameId, summary] of Object.entries(data.gameSummaries ?? {}))
    getChunk(monthFromDate(summary.date, data.season.year)).gameSummaries[gameId] = summary;
  for (const [gameId, boxScore] of Object.entries(data.gameBoxScores ?? {}))
    getChunk(monthFromDate(boxScore.date, data.season.year)).gameBoxScores[gameId] = boxScore;
  return chunks;
}

function retiredBucket(playerId: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < playerId.length; index += 1) {
    hash ^= playerId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % RETIRED_PLAYER_BUCKET_COUNT;
}

function buildRetiredPlayerArchives(data: GameSaveData): Map<number, RetiredPlayerArchiveChunk> {
  const chunks = new Map<number, RetiredPlayerArchiveChunk>();
  data.retiredPlayers.forEach((player, order) => {
    const bucket = retiredBucket(player.id);
    let chunk = chunks.get(bucket);
    if (!chunk) {
      chunk = { schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION, bucket, entries: [] };
      chunks.set(bucket, chunk);
    }
    chunk.entries.push({
      order,
      player,
      careerStats: data.careerAccumulated[player.id],
      leagueCareerStats: data.leagueCareerAccumulated[player.id],
    });
  });
  return chunks;
}

function currentStateWithoutArchive(data: GameSaveData, timestamp: number): GameSaveData {
  const retiredIds = new Set(data.retiredPlayers.map((player) => player.id));
  const activeCareer = Object.fromEntries(
    Object.entries(data.careerAccumulated).filter(([playerId]) => !retiredIds.has(playerId)),
  ) as AccumulatedStats;
  const activeLeagueCareer = Object.fromEntries(
    Object.entries(data.leagueCareerAccumulated).filter(([playerId]) => !retiredIds.has(playerId)),
  ) as AccumulatedStats;

  return {
    ...data,
    careerAccumulated: activeCareer,
    leagueCareerAccumulated: activeLeagueCareer,
    yearlyStats: {},
    retiredPlayers: [],
    championHistory: [],
    awardHistory: [],
    achievementHistory: [],
    honorHistory: [],
    allStarHistory: [],
    gameSummaries: {},
    gameBoxScores: {},
    narrativeEvents: {},
    narrativeArticles: {},
    ts: timestamp,
    uiVersion: 2,
  };
}

function readableLegacyRoot(parsed: unknown): boolean {
  if (parsed === null || typeof parsed !== 'object') return false;
  try {
    return migrateSaveData(parsed) !== null;
  } catch {
    return false;
  }
}

function migrateSeasonArchive(value: unknown, expectedYear: number): SeasonArchiveChunk | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<SeasonArchiveChunk>;
  if (raw.schemaVersion !== WORLD_ARCHIVE_SCHEMA_VERSION || raw.year !== expectedYear) return null;
  const yearly = migrateYearlyStats({ [String(expectedYear)]: raw.yearlyStats ?? [] });
  return {
    schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
    year: expectedYear,
    yearlyStats: yearly[String(expectedYear)] ?? [],
    championHistory: migrateChampionHistory(raw.championHistory),
    awardHistory: migrateAwardHistory(raw.awardHistory),
    achievementHistory: migrateAchievementHistory(raw.achievementHistory),
    ...(raw.honorHistory === undefined
      ? {}
      : { honorHistory: migrateHonorHistory(raw.honorHistory) }),
    ...seasonAllStar(raw.allStar, expectedYear),
    gameSummaries: migrateGameSummaries(raw.gameSummaries),
    gameBoxScores: migrateGameBoxScores(raw.gameBoxScores),
    ...(raw.narrativeEvents === undefined ? {} : seasonNarrativeEvents(raw, expectedYear)),
  };
}

function seasonNarrativeEvents(
  raw: Partial<SeasonArchiveChunk>,
  year: number,
): Pick<SeasonArchiveChunk, 'narrativeEvents' | 'rejectedNarrativeEvents'> {
  const { ledger, rejected } = migrateNarrativeEventsLenient({
    [String(year)]: raw.narrativeEvents,
  });
  return {
    narrativeEvents: ledger[String(year)] ?? [],
    ...(rejected.length ? { rejectedNarrativeEvents: rejected } : {}),
  };
}

function migrateGameMonthArchive(
  value: unknown,
  expectedMonth: string,
): GameMonthArchiveChunk | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<GameMonthArchiveChunk>;
  if (raw.schemaVersion !== WORLD_ARCHIVE_SCHEMA_VERSION || raw.month !== expectedMonth)
    return null;
  return {
    schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
    month: expectedMonth,
    gameSummaries: migrateGameSummaries(raw.gameSummaries),
    gameBoxScores: migrateGameBoxScores(raw.gameBoxScores),
  };
}

function migrateRetiredPlayerArchive(
  value: unknown,
  expectedBucket: number,
): RetiredPlayerArchiveChunk | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<RetiredPlayerArchiveChunk>;
  if (
    raw.schemaVersion !== WORLD_ARCHIVE_SCHEMA_VERSION ||
    raw.bucket !== expectedBucket ||
    !Array.isArray(raw.entries)
  ) {
    return null;
  }
  const entries = raw.entries.flatMap<RetiredPlayerArchiveEntry>((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const entry = candidate as Partial<RetiredPlayerArchiveEntry>;
    if (typeof entry.order !== 'number' || !isValidPlayerShape(entry.player)) return [];
    const careerStats = migrateStatLine(entry.careerStats);
    const leagueCareerStats = migrateStatLine(entry.leagueCareerStats);
    return [
      {
        order: entry.order,
        player: entry.player,
        careerStats: careerStats ?? undefined,
        leagueCareerStats: leagueCareerStats ?? undefined,
      },
    ];
  });
  return { schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION, bucket: expectedBucket, entries };
}

/**
 * Object references that make up a chunk. State updates are immutable, so while every
 * reference is unchanged the chunk's content is unchanged, and serializing and hashing it
 * again (the dominant autosave cost once decades of history accumulate) can be skipped.
 * Array lengths are included so moving an element between arrays is still a change.
 */
function seasonChunkParts(chunk: SeasonArchiveChunk): unknown[] {
  const events = chunk.narrativeEvents ?? [];
  return [
    chunk.yearlyStats.length,
    ...chunk.yearlyStats,
    chunk.championHistory.length,
    ...chunk.championHistory,
    chunk.awardHistory.length,
    ...chunk.awardHistory,
    chunk.achievementHistory.length,
    ...chunk.achievementHistory,
    chunk.honorHistory?.length ?? 0,
    ...(chunk.honorHistory ?? []),
    chunk.allStar,
    events.length,
    ...events,
  ];
}

function gameMonthChunkParts(chunk: GameMonthArchiveChunk): unknown[] {
  const summaries = Object.entries(chunk.gameSummaries).flat();
  const boxScores = Object.entries(chunk.gameBoxScores).flat();
  return [summaries.length, ...summaries, boxScores.length, ...boxScores];
}

function retiredChunkParts(chunk: RetiredPlayerArchiveChunk): unknown[] {
  return chunk.entries.flatMap((entry) => [
    entry.order,
    entry.player,
    entry.careerStats,
    entry.leagueCareerStats,
  ]);
}

/** Chunk parts from the caller's (un-migrated) data, whose references persist across saves. */
function rawChunkParts<T>(
  build: () => Map<string | number, T>,
  partsOf: (chunk: T) => unknown[],
): Map<string, unknown[]> {
  try {
    return new Map([...build()].map(([id, chunk]) => [String(id), partsOf(chunk)]));
  } catch {
    // Malformed input simply gets no cache hits; the migrated copy is still written.
    return new Map();
  }
}

interface CachedChunk {
  parts: readonly unknown[];
  key: string;
}

const chunkCaches = new WeakMap<
  StorageBackend,
  Map<SaveSlot, { worldId: string; chunks: Map<string, CachedChunk> }>
>();

/** Per backend, slot and world; switching worlds drops the old world's references. */
function chunkCacheFor(
  backend: StorageBackend,
  slot: SaveSlot,
  worldId: string,
): Map<string, CachedChunk> {
  let slots = chunkCaches.get(backend);
  if (!slots) {
    slots = new Map();
    chunkCaches.set(backend, slots);
  }
  let entry = slots.get(slot);
  if (!entry || entry.worldId !== worldId) {
    entry = { worldId, chunks: new Map() };
    slots.set(slot, entry);
  }
  return entry.chunks;
}

const sameParts = (first: readonly unknown[], second: readonly unknown[]): boolean =>
  first.length === second.length && first.every((part, index) => part === second[index]);

async function writeArchiveChunks<T>(
  kind: string,
  chunks: Array<[string, T]>,
  rawParts: Map<string, unknown[]>,
  keyFor: (id: string, revision: string) => string,
  previous: Record<string, ArchiveChunkRef>,
  cache: Map<string, CachedChunk>,
  backend: StorageBackend,
  noteWrite: (key: string) => void,
  options: { compress?: boolean } = {},
): Promise<Record<string, ArchiveChunkRef>> {
  const refs: Record<string, ArchiveChunkRef> = {};
  for (const [id, chunk] of chunks) {
    const oldRef = previous[id];
    const parts = rawParts.get(id);
    const cacheId = `${kind}:${id}`;
    const cached = cache.get(cacheId);
    // Unchanged since the save that produced the committed reference: reuse it as is.
    if (oldRef && parts && cached?.key === oldRef.key && sameParts(cached.parts, parts)) {
      refs[id] = oldRef;
      continue;
    }
    const serialized = JSON.stringify(chunk);
    const revision = contentRevision(serialized);
    let ref = oldRef;
    if (oldRef?.revision !== revision) {
      ref = { key: keyFor(id, revision), revision };
      noteWrite(ref.key);
      await writeArchiveChunk(backend, ref.key, serialized, options);
    }
    refs[id] = ref as ArchiveChunkRef;
    if (parts) cache.set(cacheId, { parts, key: (ref as ArchiveChunkRef).key });
  }
  return refs;
}

const sortedEntries = <T>(chunks: Map<string | number, T>): Array<[string, T]> =>
  [...chunks]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, chunk]) => [String(id), chunk]);

/**
 * The root this page last wrote to each slot, as written and as parsed. The next save
 * reads the stored root again (another tab, an import, a clear can change it) but parses
 * it only when it is not this one: a long save's root is millions of characters.
 */
const writtenRoots = new WeakMap<
  StorageBackend,
  Map<SaveSlot, { raw: string; root: PersistedSaveV4 }>
>();

export function rememberRoot(
  backend: StorageBackend,
  slot: SaveSlot,
  entry: { raw: string; root: PersistedSaveV4 } | null,
): void {
  let slots = writtenRoots.get(backend);
  if (!slots) {
    slots = new Map();
    writtenRoots.set(backend, slots);
  }
  if (entry) slots.set(slot, entry);
  else slots.delete(slot);
}

export interface PersistOptions {
  /**
   * The data is the game's own state (it was loaded through migrateSaveData or made by the
   * engine), so the migration, a full copy and check of the whole world, is skipped. An
   * import or an old save is never trusted.
   */
  trusted?: boolean;
}

export async function persistGameV4(
  data: GameSaveData,
  slot: SaveSlot,
  backend: StorageBackend,
  timestamp = Date.now(),
  options: PersistOptions = {},
): Promise<void> {
  const migrated = options.trusted && data.teams ? data : migrateSaveData(data);
  if (!migrated) throw new Error('Save data could not be migrated before persistence.');

  let previous: PersistedSaveV4 | null = null;
  const quarantineKey = quarantineSaveKey(slot, timestamp);
  let quarantined = false;
  const previousRaw = await backend.get(SAVE_KEY(slot));
  const remembered = writtenRoots.get(backend)?.get(slot);
  if (previousRaw && remembered?.raw === previousRaw) {
    previous = remembered.root;
  } else if (previousRaw) {
    let parsed: unknown = null;
    try {
      parsed = parseJson(previousRaw);
      previous = parsePersistedSaveV4(parsed);
    } catch {
      previous = null;
    }
    // A root that neither this build's v4 reader nor the legacy migration understands
    // (corruption, or a save from a newer build) is copied aside before it is replaced.
    // If the copy cannot be written, the save fails rather than destroying the only copy.
    if (!previous && !readableLegacyRoot(parsed)) {
      await backend.set(quarantineKey, previousRaw);
      quarantined = true;
    }
  }

  const worldId = migrated.worldId ?? previous?.worldId ?? createWorldId();
  const previousArchive =
    previous?.worldId === worldId ? previous.archive : createEmptyWorldArchiveIndex();
  // A different world is replacing this slot. If the old world still loads, this is a
  // deliberate overwrite and its chunks become garbage. If it does not load (a missing or
  // corrupted chunk), keep its root aside so the remaining history is not orphaned for good.
  let replacedWorldRefs: ArchiveChunkRef[] = [];
  if (previous && previousRaw && previous.worldId !== worldId) {
    try {
      await loadPersistedSaveV4(previous, backend);
      replacedWorldRefs = allArchiveRefs(previous.archive);
    } catch {
      await backend.set(quarantineKey, previousRaw);
      quarantined = true;
    }
  }
  const cache = chunkCacheFor(backend, slot, worldId);
  // Each chunk is noted before it is written, so one this save leaves unreferenced (its
  // root never lands, or an optional chunk's write fails) is deleted after a later commit.
  const noteWrite = (key: string) => rememberUncommittedChunk(backend, slot, key);
  const seasons = await writeArchiveChunks(
    'season',
    sortedEntries(buildSeasonArchives(migrated)),
    rawChunkParts(() => buildSeasonArchives(data), seasonChunkParts),
    (id, revision) => seasonArchiveKey(slot, worldId, Number(id), revision),
    previousArchive.seasons,
    cache,
    backend,
    noteWrite,
  );
  const gameMonths = await writeArchiveChunks(
    'games',
    sortedEntries(buildGameMonthArchives(migrated)),
    rawChunkParts(() => buildGameMonthArchives(data), gameMonthChunkParts),
    (id, revision) => gameMonthArchiveKey(slot, worldId, id, revision),
    previousArchive.gameMonths ?? {},
    cache,
    backend,
    noteWrite,
    // Box scores are most of a save; gzip shrinks them about sevenfold.
    { compress: true },
  );
  const retiredPlayerBuckets = await writeArchiveChunks(
    'retired',
    sortedEntries(buildRetiredPlayerArchives(migrated)),
    rawChunkParts(() => buildRetiredPlayerArchives(data), retiredChunkParts),
    (id, revision) => retiredPlayerArchiveKey(slot, worldId, Number(id), revision),
    previousArchive.retiredPlayerBuckets,
    cache,
    backend,
    noteWrite,
  );
  const articleYears = { ...(previousArchive.articleYears ?? {}) };
  // Optional prose is re-read on every save (not cached) so a damaged sidecar is repaired.
  for (const [year, entries] of Object.entries(migrated.narrativeArticles ?? {})) {
    const serialized = JSON.stringify({ schemaVersion: 1, year: Number(year), entries });
    const revision = contentRevision(serialized);
    const key = `npb_sim_v4_slot_${slot}_world_${worldId}_articles_${year}_${revision}`;
    try {
      if (articleYears[year]?.revision === revision && (await backend.get(key)) === serialized)
        continue;
      noteWrite(key);
      await backend.set(key, serialized);
      articleYears[year] = { key, revision };
    } catch {
      /* Presentation storage failure must not prevent a factual save. */
    }
  }
  const archive: WorldArchiveIndex = {
    schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
    seasons,
    retiredPlayerBuckets,
    ...(Object.keys(articleYears).length ? { articleYears } : {}),
    ...(Object.keys(gameMonths).length ? { gameMonths } : {}),
  };
  const envelope: PersistedSaveV4 = {
    storageVersion: WORLD_STORAGE_VERSION,
    uiVersion: 2,
    worldId,
    current: currentStateWithoutArchive({ ...migrated, worldId }, timestamp),
    archive,
    ts: timestamp,
  };

  // Archive chunks are written first. The small current-state envelope is the commit point.
  // If that write fails, the previous envelope still references its intact immutable chunks.
  const envelopeRaw = JSON.stringify(envelope);
  rememberRoot(backend, slot, null);
  await backend.set(SAVE_KEY(slot), envelopeRaw);
  rememberRoot(backend, slot, { raw: envelopeRaw, root: envelope });

  // The new root is committed: what the replaced root named and this one does not can go.
  // The check is by key across the whole root, so a chunk it still uses (an unchanged year,
  // a retried write) is kept whichever earlier root or failed save also named it.
  await cleanUpAfterCommit(
    backend,
    slot,
    new Set(allArchiveRefs(archive).map((ref) => ref.key)),
    [...replacedWorldRefs, ...allArchiveRefs(previousArchive)],
    quarantined ? quarantineKey : null,
  );
}

export async function loadPersistedSaveV4(
  persisted: PersistedSaveV4,
  backend: StorageBackend,
): Promise<GameSaveData> {
  const current = migrateSaveData(persisted.current);
  if (!current) throw new Error('Current-state portion of the save is unreadable.');

  const narrativeEvents: NarrativeEventLedger = { ...current.narrativeEvents };
  const narrativeArticles: ArticleArchive = { ...current.narrativeArticles };
  for (const [year, ref] of Object.entries(persisted.archive.articleYears ?? {})) {
    try {
      const chunk = JSON.parse(await readArchiveChunk(backend, ref)) as {
        schemaVersion: number;
        year: number;
        entries: unknown;
      };
      if (chunk.schemaVersion === 1 && String(chunk.year) === year)
        Object.assign(narrativeArticles, migrateArticleArchive({ [year]: chunk.entries }));
    } catch {
      /* Lost optional prose falls back to canonical facts. */
    }
  }
  const yearlyStats: YearlyPlayerRecords = {};
  const championHistory: ChampionRecord[] = [];
  const awardHistory: SeasonTitleRecord[] = [];
  const achievementHistory: AchievementEvent[] = [];
  const honorHistory: SeasonHonorRecord[] = [];
  const allStarHistory: AllStarRecord[] = [...(current.allStarHistory ?? [])];
  const gameSummaries: Record<string, GameSummary> = {};
  const gameBoxScores: Record<string, GameBoxScore> = {};
  const rejectedEvents: unknown[] = [];

  // Every chunk is asked for at once (one connection, many requests) and used in order.
  const readInOrder = (
    refs: Record<string, ArchiveChunkRef>,
    order: (a: string, b: string) => number,
  ) => {
    const ids = Object.keys(refs).sort(order);
    return Promise.all(ids.map((id) => readArchiveChunk(backend, refs[id]!))).then((raws) =>
      ids.map((id, index) => [id, raws[index]!] as const),
    );
  };
  const byNumber = (a: string, b: string) => Number(a) - Number(b);
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const [seasonRaws, monthRaws, retiredRaws] = await Promise.all([
    readInOrder(persisted.archive.seasons, byNumber),
    readInOrder(persisted.archive.gameMonths ?? {}, byText),
    readInOrder(persisted.archive.retiredPlayerBuckets, byNumber),
  ]);

  for (const [yearKey, raw] of seasonRaws) {
    const year = Number.parseInt(yearKey, 10);
    const chunk = migrateSeasonArchive(parseJson(raw), year);
    if (!chunk) throw new Error(`Season archive ${yearKey} is corrupted or incompatible.`);
    if (chunk.yearlyStats.length) yearlyStats[yearKey] = chunk.yearlyStats;
    championHistory.push(...chunk.championHistory);
    awardHistory.push(...chunk.awardHistory);
    achievementHistory.push(...chunk.achievementHistory);
    honorHistory.push(...(chunk.honorHistory ?? []));
    if (chunk.allStar && !allStarHistory.some((record) => record.year === chunk.allStar?.year))
      allStarHistory.push(chunk.allStar);
    Object.assign(gameSummaries, chunk.gameSummaries);
    Object.assign(gameBoxScores, chunk.gameBoxScores);
    if (chunk.rejectedNarrativeEvents) rejectedEvents.push(...chunk.rejectedNarrativeEvents);
    if (chunk.narrativeEvents?.length) {
      narrativeEvents[yearKey] = [...(narrativeEvents[yearKey] ?? []), ...chunk.narrativeEvents];
    }
  }

  // Games written after the month split; older saves carried them in the season chunks above.
  for (const [month, raw] of monthRaws) {
    const chunk = migrateGameMonthArchive(parseJson(raw), month);
    if (!chunk) throw new Error(`Game archive ${month} is corrupted or incompatible.`);
    Object.assign(gameSummaries, chunk.gameSummaries);
    Object.assign(gameBoxScores, chunk.gameBoxScores);
  }

  const retiredEntries: RetiredPlayerArchiveEntry[] = [];
  for (const [bucketKey, raw] of retiredRaws) {
    const bucket = Number.parseInt(bucketKey, 10);
    const chunk = migrateRetiredPlayerArchive(parseJson(raw), bucket);
    if (!chunk) throw new Error(`Retired-player archive bucket ${bucketKey} is corrupted.`);
    retiredEntries.push(...chunk.entries);
  }
  retiredEntries.sort((a, b) => a.order - b.order);

  const careerAccumulated = { ...current.careerAccumulated };
  const leagueCareerAccumulated = { ...current.leagueCareerAccumulated };
  for (const entry of retiredEntries) {
    if (entry.careerStats) careerAccumulated[entry.player.id] = entry.careerStats;
    if (entry.leagueCareerStats) leagueCareerAccumulated[entry.player.id] = entry.leagueCareerStats;
  }

  // The season archives and the retired players' careers are only together here, so this is
  // where generated seasons from before runs were kept get theirs.
  return withEstimatedRunsForGeneratedSeasons({
    ...current,
    worldId: current.worldId ?? persisted.worldId,
    narrativeArticles,
    careerAccumulated,
    leagueCareerAccumulated,
    yearlyStats,
    retiredPlayers: retiredEntries.map((entry) => entry.player),
    championHistory,
    awardHistory,
    achievementHistory,
    honorHistory,
    allStarHistory: allStarHistory.sort((first, second) => first.year - second.year),
    gameSummaries,
    gameBoxScores,
    ...mergedNarrative(current.narrativeQuarantine, narrativeEvents, rejectedEvents),
    ts: persisted.ts,
    uiVersion: 2,
  });
}
