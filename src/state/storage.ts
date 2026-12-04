import { migrateArticleArchive, type ArticleArchive } from '../narrative/protocol';
import { migrateNarrativeEventsLenient } from '../narrative/ledger';
import type { NarrativeEvent, NarrativeEventLedger } from '../narrative/types';
import { CENTRAL, PACIFIC, TINFO } from '../data';
import {
  GAME_FEAT_LABEL,
  POSTSEASON_HONOR_IDS,
  POSTSEASON_SERIES_ORDER,
  REGULAR_SEASON_HONOR_IDS,
  calcStandings,
  createBatterStats,
  createPitcherStats,
  dedupeAchievements,
  ensureAllTeamsJerseyNumbers,
  ensureCatcherAttributes,
  estimatedRuns,
  estimatedRunsAllowed,
  ensureSpecialLevels,
  MONTHLY_MVP_PERIODS,
  foldGamesIntoMvpPeriods,
  isDifficulty,
  normalizeClubFacilitiesMap,
  pruneFinishedMvpPeriods,
  settleSeries,
  syncSpecialsFromLevels,
  withTeamContractDefaults,
} from '../engine';
import type {
  ManagerRecord,
  ManagerSeason,
  ManagerTenure,
  MidTermGoal,
  MidTermGoalKind,
  AccumulatedStats,
  AchievementEvent,
  AchievementFeatPrevious,
  PostseasonSeriesOutcome,
  StreakEntry,
  StreakLedger,
  AllStarRecord,
  ClubCoachingStaff,
  ClubFacilities,
  ClubFacilitiesMap,
  FarmLedger,
  FarmLine,
  FarmStats,
  CoachAppointment,
  CoachRole,
  GameBoxScore,
  GamePlayLog,
  GameSummary,
  MonthlyMvpPeriod,
  MonthlyMvpRecord,
  MvpPeriodAggregate,
  MvpPeriodTotals,
  PeriodBatterAgg,
  PeriodPitcherAgg,
  Player,
  PlayerStats,
  PostseasonSeries,
  PostseasonSeriesId,
  PostseasonState,
  RetiredJerseyRecord,
  ScheduleGame,
  SeasonHonorId,
  SeasonHonorRecord,
  SeasonTitleRecord,
  StandingRecord,
  TeamKey,
  Teams,
  TeamStatLine,
  YearlyPlayerRecords,
} from '../engine';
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
  tombstoneArchiveChunk,
  writeArchiveChunk,
} from './worldArchive';
import type { ArchiveChunkRef, WorldArchiveIndex } from './worldArchive';
import { canCompress, gunzipText, gzipText, isGzip } from './compression';
import { migrateClubChoices } from './clubChoicesMigration';
import { normalizeTeamTactics, type TeamTactics } from '../engine/tactics';
import {
  OFFSEASON_PHASES,
  type DraftProgressSnapshot,
  type OffseasonOpening,
  type OffseasonProgress,
} from './offseasonProgress';
import type { TradeOffer } from './offseason';
import type { TradeInquiryLog } from './tradeProposal';
import { migrateAllStarHistory, seasonAllStar } from './allStarStorage';

export const LEGACY_SAVE_KEY = 'npb_sim_v3_restored';
/** Set once the legacy single-slot save has been considered for slot 1, so clearing slot 1
 * later can never resurrect it. The legacy data itself is left untouched. */
export const LEGACY_MIGRATED_KEY = 'npb_sim_v3_legacy_migrated';
export const ACTIVE_SAVE_SLOT_KEY = 'npb_sim_v3_active_slot';
export const SAVE_SLOTS = [1, 2, 3] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];
export const SAVE_KEY = (slot: SaveSlot): string => `npb_sim_v3_slot_${slot}`;
export const SAVE_STORAGE_VERSION = WORLD_STORAGE_VERSION;
/** Unreadable slot roots are preserved here instead of being overwritten. */
export const quarantineSaveKey = (slot: SaveSlot, timestamp: number): string =>
  `npb_sim_v3_slot_${slot}_quarantine_${timestamp}`;

export interface SeasonState {
  year: number;
  schedule: ScheduleGame[];
}

export interface Notice {
  id: string;
  title: string;
  body: string;
  tone?: 'good' | 'warn' | 'info';
  date?: string;
  kind?: 'system' | 'awakening' | 'growth' | 'game' | 'achievement' | 'race';
  playerId?: string;
  teamKey?: TeamKey;
  gameId?: string;
}

/** 記録ペース notices announced in one season, by notice id: each player, metric and year is
 * announced once, even after its notice was dismissed or pushed out of the list. */
export interface AnnouncedPace {
  year: number;
  ids: string[];
}

export interface ChampionLineupEntry {
  playerId: string;
  playerName: string;
  pos: string;
  isPitcher: boolean;
}

export interface ChampionRecord {
  year: number;
  champion: TeamKey;
  runnerUp?: TeamKey | null;
  keyBatters?: string[];
  keyPitchers?: string[];
  /** The champion's starting lineup at the moment of winning, for the archive viewer. */
  lineup?: ChampionLineupEntry[];
  /** The champion's season batting/pitching aggregate, frozen at the moment of winning. */
  teamStats?: TeamStatLine;
  /** The champion's regular-season record, frozen at the moment of winning. */
  record?: { w: number; l: number; d: number };
  /** The year's 交流戦 winner and its interleague record. Missing on older years. */
  interleague?: { champion: TeamKey; w: number; l: number; d: number };
  /** Honors nobody qualified for that year (沢村賞 該当者なし). Missing on older years. */
  vacantHonors?: SeasonHonorId[];
  /** Every series of the year's postseason, for next season's rivalries (雪辱戦). Missing
   * on older years. */
  series?: PostseasonSeriesOutcome[];
}

export interface PitcherPlan {
  rotationOrder: string[];
  closerPriority: string[];
}

export const createEmptyPitcherPlan = (): PitcherPlan => ({
  rotationOrder: [],
  closerPriority: [],
});

export interface GameSaveData {
  worldId?: string;
  narrativeArticles?: ArticleArchive;
  teams: Teams;
  playerTeam: TeamKey | null;
  viewTeam: TeamKey | null;
  season: SeasonState;
  rotN: Record<TeamKey, number>;
  lineup: Player[];
  pitcherPlan: PitcherPlan;
  /** 作戦方針 for the user's club. Missing on saves before it: the standard setting. */
  tactics?: TeamTactics;
  standings: Record<TeamKey, StandingRecord>;
  accumulated: AccumulatedStats;
  leagueAccumulated: AccumulatedStats;
  careerAccumulated: AccumulatedStats;
  leagueCareerAccumulated: AccumulatedStats;
  yearlyStats: YearlyPlayerRecords;
  retiredPlayers: Player[];
  /** Players currently in MLB, who may return. Missing on saves before free agency. */
  overseasPlayers?: Player[];
  notices: Notice[];
  championHistory: ChampionRecord[];
  awardHistory: SeasonTitleRecord[];
  achievementHistory: AchievementEvent[];
  /** MVP, 新人王, ベストナイン, ゴールデングラブ. Missing on saves before honors. */
  honorHistory?: SeasonHonorRecord[];
  /** Each year's All-Star game. Missing on saves from before it: no All-Star history. */
  allStarHistory?: AllStarRecord[];
  gameSummaries?: Record<string, GameSummary>;
  gameBoxScores?: Record<string, GameBoxScore>;
  /** Play-by-play of the user's latest games; part of the current state, never archived. */
  recentPlayLogs?: Record<string, GamePlayLog>;
  /** Missing on saves before owner goals and manager evaluations. */
  manager?: ManagerRecord;
  /** Missing on saves before 推し選手. */
  favorites?: string[];
  /** User's club coaching staff appointed from retired alumni (#10). */
  coachingStaff?: ClubCoachingStaff;
  /** Retired jersey numbers honored across clubs (#9). */
  retiredNumbers?: RetiredJerseyRecord[];
  /** Trade inquiries (打診) made today, per club. */
  tradeInquiries?: TradeInquiryLog;
  /** Club front-office & infrastructure levels (scouting, farm, medical). */
  clubFacilities?: ClubFacilitiesMap;
  /** Monthly MVP awards history across seasons. */
  monthlyMvpHistory?: MonthlyMvpRecord[];
  /** The open monthly-MVP periods' running totals, from every game played (CPU games too).
   * Missing on older saves: rebuilt from the box scores the save kept. */
  mvpPeriodStats?: MvpPeriodAggregate;
  /** When each club's 一軍 was last reviewed. Missing on older saves: every club is then
   * reviewed at its next game, as it was after any load before. */
  rosterReviewDates?: Partial<Record<TeamKey, string>>;
  /** This season's farm games (二軍成績). */
  farm?: FarmLedger;
  /** This season's streaks (連続試合安打, 連続無失点...). */
  streaks?: StreakLedger;
  /** Missing on saves before it; rebuilt from the season's pace notices still listed. */
  announcedPace?: AnnouncedPace;
  narrativeEvents?: NarrativeEventLedger;
  /** Narrative events that failed validation, kept verbatim instead of blocking the save. */
  narrativeQuarantine?: unknown[];
  /** This October's postseason as far as it has been played. Missing outside it and on
   * saves from before it was kept. */
  postseason?: PostseasonState;
  /** The interactive offseason's progress. Missing outside it and on older saves. */
  offseason?: OffseasonProgress;
  ts?: number;
  uiVersion?: number;
}

export interface SaveSlotSummary {
  slot: SaveSlot;
  exists: boolean;
  playerTeam: TeamKey | null;
  year: number | null;
  updatedAt: number | null;
}

export interface StorageBackend {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** Optional hard delete. Backends without it can only be tombstoned with `''`. */
  remove?(key: string): Promise<void>;
}

interface WindowWithStorage extends Window {
  storage?: {
    get(key: string): Promise<{ value?: string | null } | null>;
    set(key: string, value: string): Promise<void>;
    delete?(key: string): Promise<unknown>;
  };
}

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

interface PersistedSaveV4 {
  storageVersion: typeof WORLD_STORAGE_VERSION;
  uiVersion: 2;
  worldId: string;
  current: GameSaveData;
  archive: WorldArchiveIndex;
  ts: number;
}

const INDEXED_DB_NAME = 'pennant-sim';
const INDEXED_DB_STORE = 'save-data';
const RETIRED_PLAYER_BUCKET_COUNT = 64;

// The canonical list of team keys lives once in data/teams.ts (CENTRAL/PACIFIC);
// deriving it here avoids a second hand-maintained copy that could drift out of sync.
const teamKeys: TeamKey[] = [...CENTRAL, ...PACIFIC];

export const createEmptyRotations = (): Record<TeamKey, number> =>
  Object.fromEntries(teamKeys.map((teamKey) => [teamKey, 0])) as Record<TeamKey, number>;

const hostStorage: StorageBackend = {
  async get(key) {
    if (typeof window === 'undefined') throw new Error('Host storage is unavailable');
    const enhancedWindow = window as WindowWithStorage;
    if (!enhancedWindow.storage?.get) throw new Error('Host storage is unavailable');
    const result = await enhancedWindow.storage.get(key);
    return result?.value ?? null;
  },
  async set(key, value) {
    if (typeof window === 'undefined') throw new Error('Host storage is unavailable');
    const enhancedWindow = window as WindowWithStorage;
    if (!enhancedWindow.storage?.set) throw new Error('Host storage is unavailable');
    await enhancedWindow.storage.set(key, value);
  },
  async remove(key) {
    if (typeof window === 'undefined') throw new Error('Host storage is unavailable');
    const enhancedWindow = window as WindowWithStorage;
    if (!enhancedWindow.storage?.delete) throw new Error('Host storage cannot delete keys');
    await enhancedWindow.storage.delete(key);
  },
};

const localStorageBackend: StorageBackend = {
  async get(key) {
    if (typeof window === 'undefined') throw new Error('Local storage is unavailable');
    return window.localStorage?.getItem(key) ?? null;
  },
  async set(key, value) {
    if (typeof window === 'undefined') throw new Error('Local storage is unavailable');
    window.localStorage.setItem(key, value);
  },
  async remove(key) {
    if (typeof window === 'undefined') throw new Error('Local storage is unavailable');
    window.localStorage.removeItem(key);
  },
};

function openSaveDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const request = indexedDB.open(INDEXED_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(INDEXED_DB_STORE)) {
        database.createObjectStore(INDEXED_DB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
  });
}

/**
 * One connection for the page's lifetime: opening one per read made a load of a long save
 * (hundreds of chunks) open and close the database hundreds of times. It is dropped when
 * the browser closes it or another page upgrades the database, and reopened on next use.
 */
let saveDatabase: Promise<IDBDatabase> | null = null;
function connectSaveDatabase(): Promise<IDBDatabase> {
  if (!saveDatabase) {
    const opening = openSaveDatabase().then(
      (database) => {
        const forget = () => {
          if (saveDatabase === opening) saveDatabase = null;
        };
        database.onversionchange = () => {
          database.close();
          forget();
        };
        database.onclose = forget;
        return database;
      },
      (error: unknown) => {
        saveDatabase = null;
        throw error;
      },
    );
    saveDatabase = opening;
  }
  return saveDatabase;
}

/** A transaction on the shared connection; a connection closed under it is reopened once. */
async function withSaveStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const database = await connectSaveDatabase();
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(INDEXED_DB_STORE, mode);
    } catch (error) {
      // InvalidStateError: the connection is closing. Open a fresh one and try again.
      saveDatabase = null;
      if (attempt > 0) throw error;
      continue;
    }
    return run(transaction.objectStore(INDEXED_DB_STORE), transaction);
  }
}

const settle = (transaction: IDBTransaction, action: string) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error(`IndexedDB ${action} could not be completed`));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error(`IndexedDB ${action} was aborted`));
  });

const indexedDbStorage: StorageBackend = {
  get(key) {
    return withSaveStore(
      'readonly',
      (store) =>
        new Promise<string | null>((resolve, reject) => {
          const request = store.get(key);
          request.onsuccess = () =>
            resolve(typeof request.result === 'string' ? request.result : null);
          request.onerror = () =>
            reject(request.error ?? new Error('IndexedDB read could not be completed'));
        }),
    );
  },
  set(key, value) {
    return withSaveStore('readwrite', (store, transaction) => {
      const done = settle(transaction, 'write');
      store.put(value, key);
      return done;
    });
  },
  remove(key) {
    return withSaveStore('readwrite', (store, transaction) => {
      const done = settle(transaction, 'delete');
      store.delete(key);
      return done;
    });
  },
};

/**
 * Try durable browser stores in order. IndexedDB is the primary store for large
 * multi-season saves. The host API and localStorage remain readable fallbacks for
 * existing saves and restricted browser environments.
 */
export function createResilientStorageBackend(backends: StorageBackend[]): StorageBackend {
  return {
    async get(key) {
      for (const backend of backends) {
        try {
          const value = await backend.get(key);
          if (value !== null) return value;
        } catch {
          // A blocked/unavailable backend must not hide a valid save in the next store.
        }
      }
      return null;
    },
    async set(key, value) {
      // The first store's failure is the one worth reporting (a full disk, say); the later
      // stores' are usually only "not available here".
      let firstError: unknown = null;
      for (const [index, backend] of backends.entries()) {
        try {
          await backend.set(key, value);
        } catch (error) {
          firstError ??= error;
          continue;
        }
        // `get` prefers earlier stores, so an older value left there would shadow this write
        // (e.g. a save root pointing at chunks that are about to be cleaned up). Clear it, or
        // fail the write so the caller keeps its previous, still-consistent state.
        await removeFrom(backends.slice(0, index), key);
        return;
      }
      throw firstError ?? new Error('No storage backend available');
    },
    async remove(key) {
      await removeFrom(backends, key);
    },
  };
}

/** Delete `key` from every store that still holds it. Unreachable stores hold nothing readable. */
async function removeFrom(backends: StorageBackend[], key: string): Promise<void> {
  for (const backend of backends) {
    let existing: string | null;
    try {
      existing = await backend.get(key);
    } catch {
      continue;
    }
    if (existing === null) continue;
    if (!backend.remove) throw new Error(`Storage backend cannot delete ${key}.`);
    await backend.remove(key);
  }
}

/**
 * localStorage holds about 5MB, less than a new world's first save, so it is no place to
 * fall back to: a save that did not fit IndexedDB failed there as well, later and more
 * confusingly. It stays readable (and clearable) for saves an older build left in it.
 */
const legacyLocalStorage: StorageBackend = {
  get: localStorageBackend.get,
  remove: localStorageBackend.remove,
  async set() {
    throw new Error('localStorage is read-only: saves are written to IndexedDB');
  },
};

const browserStorage = createResilientStorageBackend([
  indexedDbStorage,
  hostStorage,
  legacyLocalStorage,
]);

let persistenceRequestStarted = false;

/** Best-effort protection against browser eviction. Capacity is still browser/device limited. */
export async function requestPersistentBrowserStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return null;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

function requestPersistenceOnce(): void {
  if (persistenceRequestStarted) return;
  persistenceRequestStarted = true;
  void requestPersistentBrowserStorage();
}

const isSaveSlot = (value: number): value is SaveSlot => SAVE_SLOTS.includes(value as SaveSlot);

export async function getActiveSaveSlot(
  backend: StorageBackend = browserStorage,
): Promise<SaveSlot> {
  const raw = await backend.get(ACTIVE_SAVE_SLOT_KEY);
  const parsed = Number.parseInt(raw ?? '', 10);
  return isSaveSlot(parsed) ? parsed : 1;
}

export async function setActiveSaveSlot(
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
): Promise<void> {
  await backend.set(ACTIVE_SAVE_SLOT_KEY, String(slot));
}

export function migrateTeamsSpecialSchema(teams: Teams | null | undefined): Teams | null {
  if (!teams) return null;
  const migrated = { ...teams };
  // Saves from before salaries and FA rights get estimated contracts and a budget.
  const needsContracts = teamKeys.some((teamKey) => teams[teamKey] && !teams[teamKey].finance);
  for (const teamKey of teamKeys) {
    const team = migrated[teamKey];
    if (!team) continue;
    migrated[teamKey] = {
      ...team,
      park: team.park ?? TINFO[teamKey].park,
      pitchers: (team.pitchers ?? []).map((player) =>
        migrateClubChoices(
          syncSpecialsFromLevels({ ...player, specialLevels: ensureSpecialLevels(player) }),
        ),
      ),
      fielders: (team.fielders ?? []).map((player) =>
        migrateClubChoices(
          ensureCatcherAttributes(
            syncSpecialsFromLevels({ ...player, specialLevels: ensureSpecialLevels(player) }),
          ),
        ),
      ),
    };
  }
  return needsContracts ? withTeamContractDefaults(migrated) : migrated;
}

const migrateSchedule = (schedule: ScheduleGame[] | undefined): ScheduleGame[] =>
  Array.isArray(schedule)
    ? schedule.map((game) => ({
        ...game,
        originalDate: game.originalDate ?? game.date,
        postponedFrom: game.postponedFrom ?? null,
        doubleHeaderGame:
          game.doubleHeaderGame === 1 || game.doubleHeaderGame === 2 ? game.doubleHeaderGame : null,
      }))
    : [];

const migratePitcherPlan = (plan: PitcherPlan | undefined): PitcherPlan => ({
  rotationOrder: Array.isArray(plan?.rotationOrder)
    ? plan.rotationOrder.filter((id): id is string => typeof id === 'string')
    : [],
  closerPriority: Array.isArray(plan?.closerPriority)
    ? plan.closerPriority.filter((id): id is string => typeof id === 'string')
    : [],
});

/** Normalize stat lines so fields added after a save was written come back as zero. */
function migrateStatLine(value: unknown): PlayerStats | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const line = value as Record<string, unknown>;
  const name = typeof line.name === 'string' ? line.name : '';
  if (line.type !== 'bat' && line.type !== 'pit') return null;
  const base = line.type === 'pit' ? createPitcherStats(name) : createBatterStats(name);
  const merged = { ...base } as unknown as Record<string, unknown>;
  for (const [key, entry] of Object.entries(line)) {
    if (key === 'type' || key === 'name') continue;
    if (typeof entry === 'number' && Number.isFinite(entry)) merged[key] = entry;
  }
  return merged as unknown as PlayerStats;
}

function migrateAccumulatedStats(value: unknown): AccumulatedStats {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const output: AccumulatedStats = {};
  for (const [playerId, line] of Object.entries(value)) {
    const migrated = migrateStatLine(line);
    if (migrated) output[playerId] = migrated;
  }
  return output;
}

function migrateYearlyStats(value: unknown): YearlyPlayerRecords {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const output: YearlyPlayerRecords = {};
  for (const [year, entries] of Object.entries(value)) {
    if (!Array.isArray(entries)) continue;
    output[year] = entries.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const record = entry as Record<string, unknown>;
      if (
        typeof record.playerId !== 'string' ||
        typeof record.playerName !== 'string' ||
        typeof record.year !== 'number' ||
        typeof record.age !== 'number' ||
        typeof record.teamKey !== 'string' ||
        !teamKeys.includes(record.teamKey as TeamKey) ||
        typeof record.teamName !== 'string' ||
        typeof record.teamAbbreviation !== 'string' ||
        typeof record.isPitcher !== 'boolean' ||
        typeof record.ovr !== 'number' ||
        !record.params ||
        typeof record.params !== 'object' ||
        !record.stats ||
        typeof record.stats !== 'object'
      ) {
        return [];
      }
      const stats = migrateStatLine(record.stats);
      if (!stats) return [];
      return [{ ...record, stats } as unknown as YearlyPlayerRecords[string][number]];
    });
  }
  return output;
}

/**
 * The generated pre-game history once left runs out of its seasons: batting lines with home
 * runs and no runs, pitching lines with earned runs and no runs allowed. Live play can produce
 * neither (a home run is a run; earned runs are runs), so only those generated seasons match.
 * They get the generator's own estimate, without randomness (estimatedRuns from the rest of the
 * batting line, estimatedRunsAllowed from earned runs), and each player's career lines take
 * the same difference, so career and season totals stay in step. A line it has filled in no
 * longer matches, so running it again changes nothing.
 */
export function withEstimatedRunsForGeneratedSeasons<
  T extends Pick<GameSaveData, 'yearlyStats' | 'careerAccumulated' | 'leagueCareerAccumulated'>,
>(data: T): T {
  const added = new Map<string, { type: PlayerStats['type']; runs: number }>();
  let yearlyStats: YearlyPlayerRecords | null = null;
  for (const [year, records] of Object.entries(data.yearlyStats)) {
    let changed: YearlyPlayerRecords[string] | null = null;
    records.forEach((record, index) => {
      const stats = record.stats;
      const runs =
        stats.type === 'bat'
          ? stats.r < stats.hr
            ? estimatedRuns(stats)
            : null
          : stats.r < stats.er
            ? estimatedRunsAllowed(stats.er)
            : null;
      if (runs === null || runs === stats.r) return;
      changed ??= [...records];
      changed[index] = { ...record, stats: { ...stats, r: runs } };
      const entry = added.get(record.playerId) ?? { type: stats.type, runs: 0 };
      if (entry.type === stats.type) entry.runs += runs - stats.r;
      added.set(record.playerId, entry);
    });
    if (changed) (yearlyStats ??= { ...data.yearlyStats })[year] = changed;
  }
  if (!yearlyStats) return data;
  const withRuns = (careers: AccumulatedStats): AccumulatedStats => {
    const next = { ...careers };
    for (const [playerId, entry] of added) {
      const line = next[playerId];
      if (line && line.type === entry.type) next[playerId] = { ...line, r: line.r + entry.runs };
    }
    return next;
  };
  return {
    ...data,
    yearlyStats,
    careerAccumulated: withRuns(data.careerAccumulated),
    leagueCareerAccumulated: withRuns(data.leagueCareerAccumulated),
  };
}

function migrateNotices(value: unknown): Notice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap<Notice>((candidate, index) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<Notice>;
    if (typeof raw.title !== 'string' || typeof raw.body !== 'string') return [];
    const tone =
      raw.tone === 'good' || raw.tone === 'warn' || raw.tone === 'info' ? raw.tone : undefined;
    const kind =
      raw.kind === 'system' ||
      raw.kind === 'awakening' ||
      raw.kind === 'growth' ||
      raw.kind === 'game' ||
      raw.kind === 'achievement' ||
      raw.kind === 'race'
        ? raw.kind
        : 'system';
    const teamKey =
      typeof raw.teamKey === 'string' && teamKeys.includes(raw.teamKey as TeamKey)
        ? (raw.teamKey as TeamKey)
        : undefined;
    const date = typeof raw.date === 'string' ? raw.date : undefined;
    return [
      {
        id:
          typeof raw.id === 'string' && raw.id.length > 0
            ? raw.id
            : `legacy:${index}:${date ?? 'unknown'}:${raw.title}`,
        title: raw.title,
        body: raw.body,
        tone,
        date,
        kind,
        playerId: typeof raw.playerId === 'string' ? raw.playerId : undefined,
        teamKey,
        gameId: typeof raw.gameId === 'string' ? raw.gameId : undefined,
      },
    ];
  });
}

function migrateAwardHistory(value: unknown): SeasonTitleRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<SeasonTitleRecord>;
    if (
      typeof raw.year !== 'number' ||
      (raw.league !== 'central' && raw.league !== 'pacific') ||
      typeof raw.titleId !== 'string' ||
      typeof raw.titleLabel !== 'string' ||
      typeof raw.playerId !== 'string' ||
      typeof raw.playerName !== 'string' ||
      typeof raw.teamKey !== 'string' ||
      !teamKeys.includes(raw.teamKey as TeamKey) ||
      typeof raw.value !== 'number' ||
      typeof raw.displayValue !== 'string'
    ) {
      return [];
    }
    return [raw as SeasonTitleRecord];
  });
}

const HONOR_IDS = new Set<string>([...REGULAR_SEASON_HONOR_IDS, ...POSTSEASON_HONOR_IDS]);

function migrateHonorHistory(value: unknown): SeasonHonorRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<SeasonHonorRecord>;
    if (
      typeof raw.year !== 'number' ||
      (raw.league !== 'central' && raw.league !== 'pacific') ||
      !HONOR_IDS.has(String(raw.honorId)) ||
      (raw.position != null && typeof raw.position !== 'string') ||
      typeof raw.playerId !== 'string' ||
      typeof raw.playerName !== 'string' ||
      !teamKeys.includes(raw.teamKey as TeamKey) ||
      typeof raw.summary !== 'string'
    )
      return [];
    return [raw as SeasonHonorRecord];
  });
}

const GRADES = ['S', 'A', 'B', 'C', 'D'];

const MID_TERM_KINDS: readonly MidTermGoalKind[] = [
  'climax',
  'pennant',
  'japanSeries',
  'homegrownCore',
  'youthCore',
];

function migrateManager(value: unknown): ManagerRecord | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<ManagerRecord>;
  if (typeof raw.trust !== 'number' || !Number.isFinite(raw.trust)) return undefined;
  const expectation =
    raw.expectation &&
    typeof raw.expectation.year === 'number' &&
    typeof raw.expectation.targetRank === 'number' &&
    typeof raw.expectation.label === 'string'
      ? raw.expectation
      : null;
  const history = Array.isArray(raw.history)
    ? raw.history.filter(
        (season: ManagerSeason) =>
          season &&
          typeof season.year === 'number' &&
          typeof season.finalRank === 'number' &&
          GRADES.includes(season.grade),
      )
    : [];
  const isClub = (key: unknown): key is TeamKey =>
    typeof key === 'string' && (CENTRAL as readonly string[]).concat(PACIFIC).includes(key);
  const tenures = Array.isArray(raw.tenures)
    ? raw.tenures.filter(
        (tenure: ManagerTenure) =>
          tenure &&
          isClub(tenure.teamKey) &&
          typeof tenure.fromYear === 'number' &&
          (tenure.toYear === undefined || typeof tenure.toYear === 'number'),
      )
    : [];
  const dismissal =
    raw.dismissal &&
    typeof raw.dismissal.year === 'number' &&
    isClub(raw.dismissal.teamKey) &&
    Array.isArray(raw.dismissal.offers)
      ? { ...raw.dismissal, offers: raw.dismissal.offers.filter(isClub) }
      : null;
  const isPlan = (plan: unknown): plan is MidTermGoal => {
    const candidate = plan as Partial<MidTermGoal> | null;
    return Boolean(
      candidate &&
      MID_TERM_KINDS.includes(candidate.kind as MidTermGoalKind) &&
      isClub(candidate.teamKey) &&
      typeof candidate.fromYear === 'number' &&
      typeof candidate.toYear === 'number',
    );
  };
  const midTermHistory = Array.isArray(raw.midTermHistory) ? raw.midTermHistory.filter(isPlan) : [];
  return {
    trust: Math.max(0, Math.min(100, raw.trust)),
    expectation,
    history,
    ...(isDifficulty(raw.difficulty) ? { difficulty: raw.difficulty } : {}),
    ...(tenures.length ? { tenures } : {}),
    ...(dismissal && dismissal.offers.length ? { dismissal } : {}),
    ...(isPlan(raw.midTerm) ? { midTerm: raw.midTerm } : {}),
    ...(midTermHistory.length ? { midTermHistory } : {}),
    ...(typeof raw.difficultyChangedYear === 'number'
      ? { difficultyChangedYear: raw.difficultyChangedYear }
      : {}),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** One series of a stored postseason; wins and the winner are recomputed from its games. */
function migratePostseasonSeries(
  value: unknown,
  id: PostseasonSeriesId,
  year: number,
): PostseasonSeries | null {
  if (!isRecord(value) || !Array.isArray(value.games)) return null;
  const { first, second, bestOf, startDate, advantage } = value;
  if (!isValidTeamKey(first) || !isValidTeamKey(second) || first === second) return null;
  if (typeof bestOf !== 'number' || bestOf < 1 || typeof startDate !== 'string') return null;
  const rawGames = value.games as unknown[];
  const boxes = migrateGameBoxScores(
    Object.fromEntries(
      rawGames.flatMap((game) =>
        isRecord(game) && typeof game.id === 'string' ? [[game.id, game.box]] : [],
      ),
    ),
  );
  const games: PostseasonSeries['games'] = [];
  for (const game of rawGames) {
    if (!isRecord(game) || typeof game.id !== 'string' || !boxes[game.id]) return null;
    const { home, away, homeScore, awayScore } = game;
    if (!isValidTeamKey(home) || !isValidTeamKey(away)) return null;
    if (typeof homeScore !== 'number' || typeof awayScore !== 'number') return null;
    if (typeof game.game !== 'number' || typeof game.date !== 'string') return null;
    games.push({
      id: game.id,
      game: game.game,
      date: game.date,
      home,
      away,
      homeScore,
      awayScore,
      winner: homeScore === awayScore ? null : homeScore > awayScore ? home : away,
      box: boxes[game.id]!,
    });
  }
  const events = Array.isArray(value.narrativeEvents) ? value.narrativeEvents : [];
  return settleSeries({
    id,
    first,
    second,
    bestOf,
    advantage: typeof advantage === 'number' ? advantage : 0,
    startDate,
    games,
    narrativeEvents: migrateNarrativeEventsLenient({ [year]: events }).ledger[year] ?? [],
    firstWins: 0,
    secondWins: 0,
    winner: null,
    finished: false,
  });
}

/** A postseason in progress; anything unreadable starts the postseason over instead. */
function migratePostseasonState(value: unknown): PostseasonState | undefined {
  if (!isRecord(value) || typeof value.year !== 'number' || !Number.isInteger(value.year))
    return undefined;
  const year = value.year;
  const seeds = (candidate: unknown) =>
    Array.isArray(candidate) &&
    candidate.length === 3 &&
    candidate.every(isValidTeamKey) &&
    new Set(candidate).size === 3
      ? (candidate as [TeamKey, TeamKey, TeamKey])
      : null;
  const central = seeds(value.central);
  const pacific = seeds(value.pacific);
  if (!central || !pacific || !isRecord(value.series)) return undefined;
  const series: PostseasonState['series'] = {};
  for (const id of POSTSEASON_SERIES_ORDER) {
    const entry = value.series[id];
    if (entry === undefined || entry === null) continue;
    const migrated = migratePostseasonSeries(entry, id, year);
    if (!migrated) return undefined;
    series[id] = migrated;
  }
  if (!series.centralFirst || !series.pacificFirst) return undefined;
  return { year, central, pacific, series };
}

const isNarrativeEventShape = (value: unknown): value is NarrativeEvent =>
  isRecord(value) && typeof value.type === 'string' && typeof value.id === 'string';

function migrateTradeOffers(value: unknown): TradeOffer[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((offer: unknown) => {
    if (!isRecord(offer) || typeof offer.id !== 'string' || !isValidTeamKey(offer.fromTeam))
      return [];
    if (!Array.isArray(offer.give) || !Array.isArray(offer.receive)) return [];
    const give = migratePlayerArray(offer.give);
    const receive = migratePlayerArray(offer.receive);
    if (give.length !== offer.give.length || receive.length !== offer.receive.length) return [];
    return [
      {
        ...offer,
        give,
        receive,
        cash: typeof offer.cash === 'number' ? offer.cash : 0,
        summary: typeof offer.summary === 'string' ? offer.summary : '',
      } as TradeOffer,
    ];
  });
}

function migrateTrades(value: unknown): OffseasonProgress['trades'] {
  const trades = isRecord(value) ? value : {};
  return {
    open: migrateTradeOffers(trades.open),
    accepted: migrateTradeOffers(trades.accepted),
    withdrawn: migrateTradeOffers(trades.withdrawn),
  };
}

function migrateDraftPicks(value: unknown): DraftProgressSnapshot['picks'] {
  return migratePlayerArray(value).filter((pick) => {
    const raw = pick as Partial<DraftProgressSnapshot['picks'][number]>;
    return isValidTeamKey(raw.teamKey) && typeof raw.round === 'number';
  }) as DraftProgressSnapshot['picks'];
}

function migrateDraftSnapshot(value: unknown): DraftProgressSnapshot | null {
  if (!isRecord(value) || typeof value.round !== 'number' || typeof value.waves !== 'number')
    return null;
  const initialProspects = migratePlayerArray(value.initialProspects);
  if (!initialProspects.length) return null;
  const bids = Array.isArray(value.bids)
    ? value.bids.filter(
        (bid: unknown) =>
          isRecord(bid) &&
          typeof bid.prospectId === 'string' &&
          typeof bid.wave === 'number' &&
          isValidTeamKey(bid.winner) &&
          Array.isArray(bid.bidders),
      )
    : [];
  const lottery =
    isRecord(value.lottery) && typeof value.lottery.headline === 'string'
      ? (value.lottery as unknown as DraftProgressSnapshot['lottery'])
      : null;
  const order = Array.isArray(value.order) ? value.order.filter(isValidTeamKey) : [];
  const validOrder =
    order.length === teamKeys.length && new Set(order).size === teamKeys.length ? order : undefined;
  return {
    round: value.round,
    ...(validOrder ? { order: validOrder } : {}),
    initialProspects,
    prospects: migratePlayerArray(value.prospects),
    picks: migrateDraftPicks(value.picks),
    pendingFirstRoundTeams: Array.isArray(value.pendingFirstRoundTeams)
      ? value.pendingFirstRoundTeams.filter(isValidTeamKey)
      : [],
    bids: bids as unknown as DraftProgressSnapshot['bids'],
    waves: value.waves,
    lottery,
    finished: Array.isArray(value.finished) ? migrateDraftPicks(value.finished) : null,
  };
}

/** The offseason's saved progress; anything unreadable reopens the winter instead. */
function migrateOffseasonProgress(value: unknown): OffseasonProgress | undefined {
  if (!isRecord(value) || typeof value.year !== 'number' || !Number.isInteger(value.year))
    return undefined;
  const phase = value.phase as OffseasonProgress['phase'];
  if (!OFFSEASON_PHASES.includes(phase)) return undefined;
  const teams = migrateTeamsSpecialSchema(value.teams as Teams | undefined);
  const opening = value.opening;
  if (!teams || !isRecord(opening) || typeof opening.eventCount !== 'number') return undefined;
  const events = Array.isArray(value.events) ? value.events.filter(isNarrativeEventShape) : [];
  const signed = isRecord(value.signed) ? value.signed : {};
  const migratedOpening: OffseasonOpening = {
    growthPlayers: migratePlayerArray(opening.growthPlayers),
    developmentNotices: migrateNotices(opening.developmentNotices),
    eventCount: Math.max(0, Math.min(events.length, opening.eventCount)),
    exits: migratePlayerArray(opening.exits),
  };
  return {
    year: value.year,
    phase,
    opening: migratedOpening,
    teams,
    faMarket: migratePlayerArray(value.faMarket),
    foreignMarket: migratePlayerArray(value.foreignMarket),
    overseas: migratePlayerArray(value.overseas),
    retired: migratePlayerArray(value.retired),
    events,
    signed: { fa: migratePlayerArray(signed.fa), foreign: migratePlayerArray(signed.foreign) },
    trades: migrateTrades(value.trades),
    released: migratePlayerArray(value.released),
    draft: value.draft ? migrateDraftSnapshot(value.draft) : null,
    mentorshipLogs: Array.isArray(value.mentorshipLogs)
      ? (value.mentorshipLogs.filter(
          (m: unknown) =>
            isRecord(m) &&
            typeof m.mentorId === 'string' &&
            typeof m.mentorName === 'string' &&
            typeof m.apprenticeId === 'string' &&
            typeof m.apprenticeName === 'string' &&
            typeof m.summary === 'string' &&
            typeof m.prose === 'string',
        ) as OffseasonProgress['mentorshipLogs'])
      : [],
    skillLabLogs: Array.isArray(value.skillLabLogs)
      ? (value.skillLabLogs.filter(
          (s: unknown) =>
            isRecord(s) &&
            typeof s.playerId === 'string' &&
            typeof s.playerName === 'string' &&
            typeof s.label === 'string' &&
            typeof s.summary === 'string' &&
            typeof s.prose === 'string',
        ) as OffseasonProgress['skillLabLogs'])
      : [],
    coachingNotes: Array.isArray(value.coachingNotes)
      ? value.coachingNotes.filter((c: unknown): c is string => typeof c === 'string')
      : [],
    refused: Array.isArray(value.refused)
      ? value.refused.filter((id: unknown): id is string => typeof id === 'string')
      : [],
    postingRequests: Array.isArray(value.postingRequests)
      ? value.postingRequests.flatMap((request: unknown) =>
          isRecord(request) && isValidPlayerShape(request.player)
            ? [
                {
                  player: request.player,
                  ...(request.decision === 'posted' || request.decision === 'refused'
                    ? { decision: request.decision }
                    : {}),
                },
              ]
            : [],
        )
      : [],
    ...(Array.isArray(value.protectedIds)
      ? {
          protectedIds: value.protectedIds.filter(
            (id: unknown): id is string => typeof id === 'string',
          ),
        }
      : {}),
    pendingCompensations: Array.isArray(value.pendingCompensations)
      ? value.pendingCompensations.flatMap((pending: unknown) =>
          isRecord(pending) &&
          isValidTeamKey(pending.formerTeam) &&
          isValidTeamKey(pending.signingTeam) &&
          isValidPlayerShape(pending.freeAgent)
            ? [
                {
                  formerTeam: pending.formerTeam,
                  signingTeam: pending.signingTeam,
                  freeAgent: pending.freeAgent,
                },
              ]
            : [],
        )
      : [],
  };
}

/** The day's trade inquiries; anything unreadable starts the day over. */
function migrateTradeInquiries(value: unknown): { tradeInquiries?: TradeInquiryLog } {
  if (!isRecord(value) || typeof value.day !== 'string' || !isRecord(value.counts)) return {};
  const counts: TradeInquiryLog['counts'] = {};
  for (const [teamKey, count] of Object.entries(value.counts))
    if (
      isValidTeamKey(teamKey) &&
      typeof count === 'number' &&
      Number.isInteger(count) &&
      count > 0
    )
      counts[teamKey] = count;
  const asked = Array.isArray(value.asked)
    ? value.asked.filter((id: unknown): id is string => typeof id === 'string')
    : [];
  return { tradeInquiries: { day: value.day, counts, asked } };
}

function migratePlayLogs(value: unknown): Record<string, GamePlayLog> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([, log]) => {
      const raw = log as Partial<GamePlayLog> | null;
      return (
        raw !== null &&
        typeof raw === 'object' &&
        typeof raw.gameId === 'string' &&
        typeof raw.date === 'string' &&
        Array.isArray(raw.halves)
      );
    }),
  ) as Record<string, GamePlayLog>;
}

function isValidGameSummaryShape(value: unknown): value is GameSummary {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<GameSummary>;
  return (
    typeof raw.gameId === 'string' &&
    typeof raw.date === 'string' &&
    typeof raw.homeKey === 'string' &&
    teamKeys.includes(raw.homeKey as TeamKey) &&
    typeof raw.awayKey === 'string' &&
    teamKeys.includes(raw.awayKey as TeamKey) &&
    typeof raw.homeScore === 'number' &&
    typeof raw.awayScore === 'number' &&
    Array.isArray(raw.innings)
  );
}

function migrateGameSummaries(value: unknown): Record<string, GameSummary> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const output: Record<string, GameSummary> = {};
  for (const [gameId, candidate] of Object.entries(value as Record<string, unknown>)) {
    if (isValidGameSummaryShape(candidate)) output[gameId] = candidate;
  }
  return output;
}

function migrateGameBoxScores(value: unknown): Record<string, GameBoxScore> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const output: Record<string, GameBoxScore> = {};
  for (const [gameId, candidate] of Object.entries(value as Record<string, unknown>)) {
    if (!isValidGameSummaryShape(candidate)) continue;
    const raw = candidate as Partial<GameBoxScore>;
    if (!Array.isArray(raw.batterLines) || !Array.isArray(raw.pitcherLines)) continue;
    output[gameId] = candidate as GameBoxScore;
  }
  return output;
}

function isValidTeamKey(value: unknown): value is TeamKey {
  return typeof value === 'string' && teamKeys.includes(value as TeamKey);
}

function isValidPlayerShape(value: unknown): value is Player {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<Player>;
  return (
    typeof raw.id === 'string' &&
    typeof raw.name === 'string' &&
    typeof raw.age === 'number' &&
    typeof raw.isP === 'boolean' &&
    !!raw.p &&
    typeof raw.p === 'object' &&
    !!raw.pot &&
    typeof raw.pot === 'object'
  );
}

function migratePlayerArray(value: unknown): Player[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isValidPlayerShape);
}

function migrateChampionLineup(value: unknown): ChampionLineupEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<ChampionLineupEntry>;
    if (
      typeof raw.playerId !== 'string' ||
      typeof raw.playerName !== 'string' ||
      typeof raw.pos !== 'string' ||
      typeof raw.isPitcher !== 'boolean'
    ) {
      return [];
    }
    return [
      {
        playerId: raw.playerId,
        playerName: raw.playerName,
        pos: raw.pos,
        isPitcher: raw.isPitcher,
      },
    ];
  });
  return entries.length ? entries : undefined;
}

function migrateTeamStatLine(value: unknown): TeamStatLine | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<TeamStatLine>;
  if (
    typeof raw.avg !== 'number' ||
    typeof raw.hr !== 'number' ||
    typeof raw.sb !== 'number' ||
    typeof raw.era !== 'number' ||
    typeof raw.k !== 'number'
  ) {
    return undefined;
  }
  return { avg: raw.avg, hr: raw.hr, sb: raw.sb, era: raw.era, k: raw.k };
}

function migrateChampionRecordSeries(
  value: unknown,
): { w: number; l: number; d: number } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<{ w: number; l: number; d: number }>;
  if (typeof raw.w !== 'number' || typeof raw.l !== 'number' || typeof raw.d !== 'number') {
    return undefined;
  }
  return { w: raw.w, l: raw.l, d: raw.d };
}

function migrateInterleagueRecord(value: unknown): ChampionRecord['interleague'] {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<NonNullable<ChampionRecord['interleague']>>;
  const series = migrateChampionRecordSeries(raw);
  if (!series || !isValidTeamKey(raw.champion)) return undefined;
  return { champion: raw.champion, ...series };
}

function migrateVacantHonors(value: unknown): SeasonHonorId[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = value.filter((id): id is SeasonHonorId => HONOR_IDS.has(String(id)));
  return ids.length ? ids : undefined;
}

const SERIES_IDS = new Set<string>([
  'centralFirst',
  'pacificFirst',
  'centralFinal',
  'pacificFinal',
  'japanSeries',
]);

function migrateSeriesOutcomes(value: unknown): PostseasonSeriesOutcome[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const outcomes = value.flatMap((candidate): PostseasonSeriesOutcome[] => {
    if (!isRecord(candidate)) return [];
    const { id, winner, loser, winnerWins, loserWins, advantageTo } = candidate;
    if (
      !SERIES_IDS.has(String(id)) ||
      !isValidTeamKey(winner) ||
      !isValidTeamKey(loser) ||
      typeof winnerWins !== 'number' ||
      typeof loserWins !== 'number'
    )
      return [];
    return [
      {
        id: id as PostseasonSeriesOutcome['id'],
        winner,
        loser,
        winnerWins,
        loserWins,
        ...(isValidTeamKey(advantageTo) ? { advantageTo } : {}),
      },
    ];
  });
  return outcomes.length ? outcomes : undefined;
}

function migrateChampionHistory(value: unknown): ChampionRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<ChampionRecord>;
    if (typeof raw.year !== 'number' || !isValidTeamKey(raw.champion)) return [];
    const runnerUp = isValidTeamKey(raw.runnerUp) ? raw.runnerUp : null;
    return [
      {
        year: raw.year,
        champion: raw.champion,
        runnerUp,
        keyBatters: Array.isArray(raw.keyBatters)
          ? raw.keyBatters.filter((entry): entry is string => typeof entry === 'string')
          : undefined,
        keyPitchers: Array.isArray(raw.keyPitchers)
          ? raw.keyPitchers.filter((entry): entry is string => typeof entry === 'string')
          : undefined,
        lineup: migrateChampionLineup(raw.lineup),
        teamStats: migrateTeamStatLine(raw.teamStats),
        record: migrateChampionRecordSeries(raw.record),
        interleague: migrateInterleagueRecord(raw.interleague),
        vacantHonors: migrateVacantHonors(raw.vacantHonors),
        series: migrateSeriesOutcomes(raw.series),
      },
    ];
  });
}

const FEAT_TYPES = new Set<string>(Object.keys(GAME_FEAT_LABEL));

function migrateAchievementFeat(value: unknown): AchievementEvent['feat'] | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<NonNullable<AchievementEvent['feat']>>;
  if (
    !FEAT_TYPES.has(String(raw.type)) ||
    typeof raw.gameId !== 'string' ||
    !isValidTeamKey(raw.opponentKey) ||
    typeof raw.occurrence !== 'number' ||
    typeof raw.playerCount !== 'number'
  )
    return undefined;
  const pitcherNames = Array.isArray(raw.pitcherNames)
    ? raw.pitcherNames.filter((name): name is string => typeof name === 'string')
    : undefined;
  const previous = raw.previous as Partial<AchievementFeatPrevious> | undefined;
  const validPrevious =
    previous &&
    typeof previous.playerName === 'string' &&
    isValidTeamKey(previous.teamKey) &&
    typeof previous.year === 'number' &&
    typeof previous.date === 'string'
      ? {
          playerName: previous.playerName,
          teamKey: previous.teamKey,
          year: previous.year,
          date: previous.date,
        }
      : null;
  return {
    type: raw.type as NonNullable<AchievementEvent['feat']>['type'],
    gameId: raw.gameId,
    opponentKey: raw.opponentKey,
    postseason: raw.postseason === true,
    occurrence: raw.occurrence,
    playerCount: raw.playerCount,
    ...(pitcherNames?.length ? { pitcherNames } : {}),
    ...(validPrevious ? { previous: validPrevious } : {}),
  };
}

const ACHIEVEMENT_KINDS = new Set<string>(['milestone', 'seasonRecord', 'careerRecord', 'feat']);

/** Records extended over several skips used to be appended once per skip; they load as
 * one entry each (see mergeAchievements). */
function migrateAchievementHistory(value: unknown): AchievementEvent[] {
  if (!Array.isArray(value)) return [];
  const events = value.flatMap((candidate): AchievementEvent[] => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<AchievementEvent>;
    if (
      typeof raw.id !== 'string' ||
      !ACHIEVEMENT_KINDS.has(String(raw.kind)) ||
      typeof raw.playerId !== 'string' ||
      typeof raw.playerName !== 'string' ||
      !isValidTeamKey(raw.teamKey) ||
      typeof raw.metricLabel !== 'string' ||
      typeof raw.value !== 'number' ||
      typeof raw.year !== 'number' ||
      typeof raw.date !== 'string'
    ) {
      return [];
    }
    const feat = raw.kind === 'feat' ? migrateAchievementFeat(raw.feat) : undefined;
    return [
      {
        id: raw.id,
        kind: raw.kind as AchievementEvent['kind'],
        playerId: raw.playerId,
        playerName: raw.playerName,
        teamKey: raw.teamKey,
        metricLabel: raw.metricLabel,
        value: raw.value,
        previousValue: typeof raw.previousValue === 'number' ? raw.previousValue : null,
        previousHolderName:
          typeof raw.previousHolderName === 'string' ? raw.previousHolderName : null,
        year: raw.year,
        date: raw.date,
        ...(feat ? { feat } : {}),
      },
    ];
  });
  return dedupeAchievements(events);
}

function isValidStandingRecord(value: unknown): value is StandingRecord {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<StandingRecord>;
  return (
    typeof raw.w === 'number' &&
    typeof raw.l === 'number' &&
    typeof raw.d === 'number' &&
    typeof raw.rs === 'number' &&
    typeof raw.ra === 'number' &&
    typeof raw.g === 'number'
  );
}

function migrateStandings(
  value: unknown,
  fallback: () => Record<TeamKey, StandingRecord>,
): Record<TeamKey, StandingRecord> {
  if (!value || typeof value !== 'object') return fallback();
  const raw = value as Record<string, unknown>;
  if (!teamKeys.every((teamKey) => isValidStandingRecord(raw[teamKey]))) return fallback();
  return raw as Record<TeamKey, StandingRecord>;
}

function migrateRotations(value: unknown): Record<TeamKey, number> {
  const rotations = createEmptyRotations();
  if (!value || typeof value !== 'object') return rotations;
  const raw = value as Record<string, unknown>;
  for (const teamKey of teamKeys) {
    const candidate = raw[teamKey];
    if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 0) {
      rotations[teamKey] = candidate;
    }
  }
  return rotations;
}

function mergedNarrative(
  quarantine: unknown,
  events: NarrativeEventLedger,
  rejectedEarlier: unknown[],
): Pick<GameSaveData, 'narrativeEvents' | 'narrativeQuarantine'> {
  const { ledger, rejected } = migrateNarrativeEventsLenient(events);
  const narrativeQuarantine = mergeQuarantine(quarantine, [...rejectedEarlier, ...rejected]);
  return { narrativeEvents: ledger, ...(narrativeQuarantine ? { narrativeQuarantine } : {}) };
}

function mergeQuarantine(previous: unknown, rejected: unknown[]): unknown[] | undefined {
  const merged = [...(Array.isArray(previous) ? previous : []), ...rejected];
  if (rejected.length)
    console.warn(`${rejected.length} narrative event(s) failed validation and were quarantined.`);
  return merged.length ? merged : undefined;
}

/** The season's announced pace notices; an older save starts from those still listed
 * (paceNoticeId: `pace:<year>:<player>:<metric>`). */
function migrateAnnouncedPace(value: unknown, notices: unknown, year: number): AnnouncedPace {
  const raw = value && typeof value === 'object' ? (value as Partial<AnnouncedPace>) : null;
  if (raw && Number.isInteger(raw.year) && Array.isArray(raw.ids))
    return {
      year: raw.year as number,
      ids: [...new Set(raw.ids.filter((id): id is string => typeof id === 'string'))],
    };
  const listed = Array.isArray(notices) ? notices : [];
  const ids = listed.flatMap((notice: unknown) => {
    const id = notice && typeof notice === 'object' ? (notice as { id?: unknown }).id : null;
    return typeof id === 'string' && id.startsWith(`pace:${year}:`) ? [id] : [];
  });
  return { year, ids: [...new Set(ids)] };
}

const VALID_COACH_ROLES = new Set<CoachRole>(['batting', 'pitching', 'farm']);

function migrateCoachingStaff(value: unknown): ClubCoachingStaff | undefined {
  if (!isRecord(value)) return undefined;
  const out: ClubCoachingStaff = {};
  for (const role of ['batting', 'pitching', 'farm'] as CoachRole[]) {
    const raw = value[role];
    if (!isRecord(raw)) continue;
    if (
      VALID_COACH_ROLES.has(raw.role as CoachRole) &&
      typeof raw.playerId === 'string' &&
      typeof raw.name === 'string' &&
      typeof raw.appointedYear === 'number' &&
      typeof raw.specialtyLabel === 'string' &&
      Array.isArray(raw.focusParams) &&
      typeof raw.description === 'string'
    ) {
      out[role] = {
        role,
        playerId: raw.playerId,
        name: raw.name,
        appointedYear: raw.appointedYear,
        ...(typeof raw.formerJerseyNumber === 'number'
          ? { formerJerseyNumber: raw.formerJerseyNumber }
          : {}),
        specialtyLabel: raw.specialtyLabel,
        focusParams: raw.focusParams as CoachAppointment['focusParams'],
        boostLevel:
          raw.boostLevel === 3 || raw.boostLevel === 2 || raw.boostLevel === 1 ? raw.boostLevel : 2,
        description: raw.description,
      };
    }
  }
  return Object.keys(out).length ? out : undefined;
}

function migrateRetiredNumbers(value: unknown): RetiredJerseyRecord[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const records = value.flatMap((candidate): RetiredJerseyRecord[] => {
    if (!isRecord(candidate)) return [];
    if (
      !isValidTeamKey(candidate.teamKey) ||
      typeof candidate.number !== 'number' ||
      typeof candidate.playerId !== 'string' ||
      typeof candidate.playerName !== 'string' ||
      typeof candidate.honoredYear !== 'number' ||
      typeof candidate.careerLine !== 'string' ||
      typeof candidate.reason !== 'string'
    ) {
      return [];
    }
    return [
      {
        teamKey: candidate.teamKey,
        number: candidate.number,
        playerId: candidate.playerId,
        playerName: candidate.playerName,
        isPitcher: Boolean(candidate.isPitcher),
        honoredYear: candidate.honoredYear,
        careerLine: candidate.careerLine,
        reason: candidate.reason,
      },
    ];
  });
  return records.length ? records : undefined;
}

function migrateClubFacilities(value: unknown, teams: Teams): ClubFacilitiesMap | undefined {
  if (!isRecord(value)) return undefined;
  const raw = value as Partial<Record<TeamKey, Partial<ClubFacilities>>>;
  return normalizeClubFacilitiesMap(raw, teams);
}

function migrateMonthlyMvpHistory(value: unknown): MonthlyMvpRecord[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const validPeriods = new Set<string>(MONTHLY_MVP_PERIODS);
  const records = value.flatMap((candidate): MonthlyMvpRecord[] => {
    if (!isRecord(candidate)) return [];
    if (
      typeof candidate.year !== 'number' ||
      typeof candidate.period !== 'string' ||
      !validPeriods.has(candidate.period) ||
      (candidate.league !== 'central' && candidate.league !== 'pacific') ||
      (candidate.kind !== 'bat' && candidate.kind !== 'pit') ||
      typeof candidate.playerId !== 'string' ||
      typeof candidate.playerName !== 'string' ||
      !isValidTeamKey(candidate.teamKey) ||
      typeof candidate.summary !== 'string'
    ) {
      return [];
    }
    return [
      {
        year: candidate.year,
        period: candidate.period as MonthlyMvpPeriod,
        league: candidate.league,
        kind: candidate.kind,
        playerId: candidate.playerId,
        playerName: candidate.playerName,
        teamKey: candidate.teamKey,
        summary: candidate.summary,
      },
    ];
  });
  return records.length ? records : undefined;
}

const BATTER_AGG_FIELDS = ['g', 'ab', 'h', 'd', 't', 'hr', 'rbi', 'bb', 'hbp', 'sf', 'sb'] as const;
const PITCHER_AGG_FIELDS = ['g', 'w', 'l', 'sv', 'hld', 'ip3', 'er', 'k', 'h', 'bb'] as const;

function migratePeriodLines<T extends PeriodBatterAgg | PeriodPitcherAgg>(
  value: unknown,
  fields: readonly string[],
): Record<string, T> {
  const lines: Record<string, T> = {};
  if (!isRecord(value)) return lines;
  for (const [id, candidate] of Object.entries(value)) {
    if (!isRecord(candidate)) continue;
    if (typeof candidate.playerName !== 'string' || !isValidTeamKey(candidate.teamKey)) continue;
    if (!fields.every((field) => Number.isFinite(candidate[field]))) continue;
    const line: Record<string, unknown> = {
      playerId: id,
      playerName: candidate.playerName,
      teamKey: candidate.teamKey,
    };
    for (const field of fields) line[field] = Number(candidate[field]);
    lines[id] = line as unknown as T;
  }
  return lines;
}

const FARM_BATTING_FIELDS = [
  'g',
  'pa',
  'ab',
  'h',
  'd',
  't',
  'hr',
  'r',
  'rbi',
  'bb',
  'hbp',
  'k',
  'sb',
  'sf',
] as const;
const FARM_PITCHING_FIELDS = [
  'g',
  'gs',
  'w',
  'l',
  'sv',
  'ip3',
  'bf',
  'h',
  'hr',
  'bb',
  'k',
  'r',
  'er',
] as const;
const isSaveDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The season's farm ledger; lines that do not read as one are dropped. */
function migrateFarmLedger(value: unknown): { farm?: FarmLedger } {
  if (!isRecord(value) || !isRecord(value.stats)) return {};
  const stats: FarmStats = {};
  for (const [id, raw] of Object.entries(value.stats)) {
    if (!isRecord(raw)) continue;
    const fields =
      raw.type === 'bat' ? FARM_BATTING_FIELDS : raw.type === 'pit' ? FARM_PITCHING_FIELDS : null;
    if (!fields || !fields.every((field) => Number.isFinite(raw[field]))) continue;
    const line = Object.fromEntries([
      ['type', raw.type],
      ...fields.map((field) => [field, Math.max(0, Number(raw[field]))]),
      ...(isSaveDate(raw.last) ? [['last', raw.last]] : []),
      ...(isSaveDate(raw.lastStart) ? [['lastStart', raw.lastStart]] : []),
    ]);
    stats[id] = line as unknown as FarmLine;
  }
  return { farm: { through: isSaveDate(value.through) ? value.through : null, stats } };
}

/** The season's streak ledger; entries that do not read as one are dropped. */
function migrateStreakLedger(value: unknown): { streaks?: StreakLedger } {
  if (!isRecord(value) || typeof value.year !== 'number') return {};
  const book = (raw: unknown): Record<string, StreakEntry> => {
    if (!isRecord(raw)) return {};
    const entries: Record<string, StreakEntry> = {};
    for (const [id, entry] of Object.entries(raw)) {
      if (
        !isRecord(entry) ||
        typeof entry.playerName !== 'string' ||
        !isValidTeamKey(entry.teamKey) ||
        typeof entry.count !== 'number' ||
        !(entry.count > 0) ||
        !isSaveDate(entry.since) ||
        !isSaveDate(entry.last)
      )
        continue;
      entries[id] = {
        playerName: entry.playerName,
        teamKey: entry.teamKey,
        count: entry.count,
        since: entry.since,
        last: entry.last,
      };
    }
    return entries;
  };
  return {
    streaks: {
      year: value.year,
      hitting: book(value.hitting),
      hitless: book(value.hitless),
      scoreless: book(value.scoreless),
    },
  };
}

function migrateRosterReviewDates(value: unknown): {
  rosterReviewDates?: Partial<Record<TeamKey, string>>;
} {
  if (!isRecord(value)) return {};
  const dates = Object.fromEntries(
    Object.entries(value).filter(
      ([key, date]) =>
        isValidTeamKey(key) && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date),
    ),
  ) as Partial<Record<TeamKey, string>>;
  return Object.keys(dates).length ? { rosterReviewDates: dates } : {};
}

/** The saved period totals, or (on saves before them) the ones the kept box scores give. */
function migrateMvpPeriodStats(
  value: unknown,
  year: number,
  schedule: readonly ScheduleGame[],
  boxScores: Record<string, GameBoxScore>,
): MvpPeriodAggregate {
  if (isRecord(value) && value.year === year && isRecord(value.periods)) {
    const periods: MvpPeriodAggregate['periods'] = {};
    for (const period of MONTHLY_MVP_PERIODS) {
      const totals = value.periods[period];
      if (!isRecord(totals)) continue;
      periods[period] = {
        batters: migratePeriodLines<PeriodBatterAgg>(totals.batters, BATTER_AGG_FIELDS),
        pitchers: migratePeriodLines<PeriodPitcherAgg>(totals.pitchers, PITCHER_AGG_FIELDS),
      } satisfies MvpPeriodTotals;
    }
    return { year, periods };
  }
  const kept = Object.values(boxScores).filter((box) => box.seasonYear === year);
  return pruneFinishedMvpPeriods(foldGamesIntoMvpPeriods(null, year, kept), schedule);
}

export function migrateSaveData(raw: unknown): GameSaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const legacy = raw as Partial<GameSaveData>;
  const migratedTeams = migrateTeamsSpecialSchema(legacy.teams);
  if (!migratedTeams) return null;
  const retiredNumbers = migrateRetiredNumbers(legacy.retiredNumbers);
  const coachingStaff = migrateCoachingStaff(legacy.coachingStaff);
  const teams = ensureAllTeamsJerseyNumbers(migratedTeams, retiredNumbers ?? []);
  const clubFacilities = migrateClubFacilities(legacy.clubFacilities, teams);
  const monthlyMvpHistory = migrateMonthlyMvpHistory(legacy.monthlyMvpHistory);
  const narrative = migrateNarrativeEventsLenient(legacy.narrativeEvents);
  const narrativeQuarantine = mergeQuarantine(legacy.narrativeQuarantine, narrative.rejected);

  const season: SeasonState = {
    year: Number(legacy.season?.year ?? 2026),
    schedule: migrateSchedule(legacy.season?.schedule),
  };
  const playerTeam = isValidTeamKey(legacy.playerTeam) ? legacy.playerTeam : null;
  const viewTeam = isValidTeamKey(legacy.viewTeam) ? legacy.viewTeam : playerTeam;
  const gameBoxScores = migrateGameBoxScores(legacy.gameBoxScores);

  return withEstimatedRunsForGeneratedSeasons({
    worldId:
      typeof legacy.worldId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(legacy.worldId)
        ? legacy.worldId
        : undefined,
    narrativeArticles: migrateArticleArchive(legacy.narrativeArticles),
    teams,
    playerTeam,
    viewTeam,
    season,
    rotN: migrateRotations(legacy.rotN),
    lineup: migratePlayerArray(legacy.lineup),
    pitcherPlan: migratePitcherPlan(legacy.pitcherPlan ?? createEmptyPitcherPlan()),
    tactics: normalizeTeamTactics(legacy.tactics),
    standings: migrateStandings(legacy.standings, () => calcStandings(season.schedule)),
    accumulated: migrateAccumulatedStats(legacy.accumulated),
    leagueAccumulated: migrateAccumulatedStats(legacy.leagueAccumulated),
    careerAccumulated: migrateAccumulatedStats(legacy.careerAccumulated),
    leagueCareerAccumulated: migrateAccumulatedStats(legacy.leagueCareerAccumulated),
    yearlyStats: migrateYearlyStats(legacy.yearlyStats),
    retiredPlayers: migratePlayerArray(legacy.retiredPlayers),
    overseasPlayers: migratePlayerArray(legacy.overseasPlayers),
    notices: migrateNotices(legacy.notices),
    championHistory: migrateChampionHistory(legacy.championHistory),
    awardHistory: migrateAwardHistory(legacy.awardHistory),
    achievementHistory: migrateAchievementHistory(legacy.achievementHistory),
    honorHistory: migrateHonorHistory(legacy.honorHistory),
    allStarHistory: migrateAllStarHistory(legacy.allStarHistory),
    gameSummaries: migrateGameSummaries(legacy.gameSummaries),
    gameBoxScores,
    mvpPeriodStats: migrateMvpPeriodStats(
      legacy.mvpPeriodStats,
      season.year,
      season.schedule,
      gameBoxScores,
    ),
    recentPlayLogs: migratePlayLogs(legacy.recentPlayLogs),
    ...migrateRosterReviewDates(legacy.rosterReviewDates),
    ...migrateFarmLedger(legacy.farm),
    ...migrateStreakLedger(legacy.streaks),
    manager: migrateManager(legacy.manager),
    favorites: Array.isArray(legacy.favorites)
      ? legacy.favorites.filter((id): id is string => typeof id === 'string')
      : [],
    ...(coachingStaff ? { coachingStaff } : {}),
    ...(retiredNumbers ? { retiredNumbers } : {}),
    ...migrateTradeInquiries(legacy.tradeInquiries),
    ...(clubFacilities ? { clubFacilities } : {}),
    ...(monthlyMvpHistory ? { monthlyMvpHistory } : {}),
    announcedPace: migrateAnnouncedPace(legacy.announcedPace, legacy.notices, season.year),
    narrativeEvents: narrative.ledger,
    ...(narrativeQuarantine ? { narrativeQuarantine } : {}),
    ...currentYearProgress(legacy, season.year),
    ts: legacy.ts,
    uiVersion: 2,
  });
}

/** The postseason and offseason in progress, kept only for the save's own year. */
function currentYearProgress(
  legacy: Partial<GameSaveData>,
  year: number,
): Pick<GameSaveData, 'postseason' | 'offseason'> {
  const postseason = migratePostseasonState(legacy.postseason);
  const offseason = migrateOffseasonProgress(legacy.offseason);
  return {
    ...(postseason?.year === year ? { postseason } : {}),
    ...(offseason?.year === year ? { offseason } : {}),
  };
}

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

function parsePersistedSaveV4(value: unknown): PersistedSaveV4 | null {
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

function parseJson(raw: string): unknown {
  return JSON.parse(raw) as unknown;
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

function allArchiveRefs(archive: WorldArchiveIndex): ArchiveChunkRef[] {
  return [
    ...Object.values(archive.seasons),
    ...Object.values(archive.gameMonths ?? {}),
    ...Object.values(archive.retiredPlayerBuckets),
    ...Object.values(archive.articleYears ?? {}),
  ];
}

function changedArchiveRefs(
  before: Record<string, ArchiveChunkRef>,
  after: Record<string, ArchiveChunkRef>,
): ArchiveChunkRef[] {
  return Object.entries(before).flatMap(([id, ref]) => (after[id]?.key === ref.key ? [] : [ref]));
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

function rememberRoot(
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

async function persistGameV4(
  data: GameSaveData,
  slot: SaveSlot,
  backend: StorageBackend,
  timestamp = Date.now(),
  options: PersistOptions = {},
): Promise<void> {
  const migrated = options.trusted && data.teams ? data : migrateSaveData(data);
  if (!migrated) throw new Error('Save data could not be migrated before persistence.');

  let previous: PersistedSaveV4 | null = null;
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
      await backend.set(quarantineSaveKey(slot, timestamp), previousRaw);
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
      await backend.set(quarantineSaveKey(slot, timestamp), previousRaw);
    }
  }
  const cache = chunkCacheFor(backend, slot, worldId);
  const seasons = await writeArchiveChunks(
    'season',
    sortedEntries(buildSeasonArchives(migrated)),
    rawChunkParts(() => buildSeasonArchives(data), seasonChunkParts),
    (id, revision) => seasonArchiveKey(slot, worldId, Number(id), revision),
    previousArchive.seasons,
    cache,
    backend,
  );
  const gameMonths = await writeArchiveChunks(
    'games',
    sortedEntries(buildGameMonthArchives(migrated)),
    rawChunkParts(() => buildGameMonthArchives(data), gameMonthChunkParts),
    (id, revision) => gameMonthArchiveKey(slot, worldId, id, revision),
    previousArchive.gameMonths ?? {},
    cache,
    backend,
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

  const stale = [
    ...replacedWorldRefs,
    ...changedArchiveRefs(previousArchive.seasons, seasons),
    ...changedArchiveRefs(previousArchive.gameMonths ?? {}, gameMonths),
    ...changedArchiveRefs(previousArchive.retiredPlayerBuckets, retiredPlayerBuckets),
    ...changedArchiveRefs(previousArchive.articleYears ?? {}, articleYears),
  ];
  for (const ref of stale) {
    try {
      await tombstoneArchiveChunk(backend, ref);
    } catch {
      // Cleanup failure only leaves an unreachable old revision; it must never fail a save.
    }
  }
}

async function loadPersistedSaveV4(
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

export function importSaveData(serialized: string): GameSaveData | null {
  try {
    return migrateSaveData(parseJson(serialized));
  } catch {
    return null;
  }
}

/** An export file's save, whether it is the gzipped export or plain JSON. */
export async function importSaveBytes(bytes: Uint8Array): Promise<GameSaveData | null> {
  try {
    const text = isGzip(bytes) ? await gunzipText(bytes) : new TextDecoder().decode(bytes);
    return importSaveData(text);
  } catch {
    return null;
  }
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

export async function importSaveFileToSlot(
  file: Blob,
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
): Promise<boolean> {
  const data = await importSaveBytes(new Uint8Array(await file.arrayBuffer()));
  return data ? saveGameToSlot(data, slot, backend) : false;
}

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
