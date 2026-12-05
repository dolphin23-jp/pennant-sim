/**
 * The save's shapes and storage keys, shared by every other save module. Nothing here
 * reads or writes storage.
 */
import { CENTRAL, PACIFIC } from '../../data';
import type {
  AccumulatedStats,
  AchievementEvent,
  AllStarRecord,
  ClubCoachingStaff,
  ClubFacilitiesMap,
  FarmLedger,
  GameBoxScore,
  GamePlayLog,
  GameSummary,
  ManagerRecord,
  MonthlyMvpRecord,
  MvpPeriodAggregate,
  Player,
  PostseasonSeriesOutcome,
  PostseasonState,
  RandomState,
  RetiredJerseyRecord,
  ScheduleGame,
  SeasonHonorId,
  SeasonHonorRecord,
  SeasonTitleRecord,
  StandingRecord,
  StreakLedger,
  TeamKey,
  Teams,
  TeamStatLine,
  YearlyPlayerRecords,
} from '../../engine';
import type { TeamTactics } from '../../engine/tactics';
import type { ArticleArchive } from '../../narrative/protocol';
import type { NarrativeEventLedger } from '../../narrative/types';
import type { MatchupLedger } from '../matchups';
import type { OffseasonProgress } from '../offseasonProgress';
import type { TradeInquiryLog } from '../tradeProposal';
import { WORLD_STORAGE_VERSION } from '../worldArchive';

export const LEGACY_SAVE_KEY = 'npb_sim_v3_restored';
/** Set once the legacy single-slot save has been considered for slot 1, so clearing slot 1
 * later can never resurrect it. The legacy data itself is left untouched. */
export const LEGACY_MIGRATED_KEY = 'npb_sim_v3_legacy_migrated';
export const ACTIVE_SAVE_SLOT_KEY = 'npb_sim_v3_active_slot';
export const SAVE_SLOTS = [1, 2, 3] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];
export const SAVE_KEY = (slot: SaveSlot): string => `npb_sim_v3_slot_${slot}`;
export const SAVE_STORAGE_VERSION = WORLD_STORAGE_VERSION;
/** Every quarantine copy of a slot's root starts with this; the rest is its timestamp. */
export const quarantineKeyPrefix = (slot: SaveSlot): string =>
  `npb_sim_v3_slot_${slot}_quarantine_`;
/** Unreadable slot roots are preserved here instead of being overwritten. */
export const quarantineSaveKey = (slot: SaveSlot, timestamp: number): string =>
  `${quarantineKeyPrefix(slot)}${timestamp}`;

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
  /** The lineup the user chose, when a starter who is hurt is kept to return (see
   * lineupFromPlan). Missing on saves before it: the lineup is the plan. */
  lineupPlan?: Player[];
  /** Whether a starter back from injury takes their slot back. Missing: yes. */
  lineupAutoRestore?: boolean;
  /** おまかせ進行 runs the club's facilities and coaching staff too. Missing: yes. */
  autoFrontOffice?: boolean;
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
  /** Where the game's random stream has got to. Missing on saves before it: a loaded game
   * then starts a fresh stream. */
  rng?: RandomState;
  /** Missing on saves before it; rebuilt from the season's pace notices still listed. */
  announcedPace?: AnnouncedPace;
  /** This season's batter-by-pitcher plate appearances in the user's games. Missing on saves
   * before it: the at-bat card then counts from the next game on. */
  matchups?: MatchupLedger;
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
  /** Which of the ratings changes in save/migrate/ratings.ts the save already has. Missing
   * (0) on saves from before the first. */
  ratingsRevision?: number;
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
  /** Optional listing of every stored key that starts with `prefix` (none where the store is
   * unavailable; it throws where it cannot tell). Only housekeeping needs it: pruning old
   * quarantine copies and deleting chunks no save took up are skipped without it. */
  keys?(prefix: string): Promise<string[]>;
}

// The canonical list of team keys lives once in data/teams.ts (CENTRAL/PACIFIC);
// deriving it here avoids a second hand-maintained copy that could drift out of sync.
export const teamKeys: TeamKey[] = [...CENTRAL, ...PACIFIC];

export const createEmptyRotations = (): Record<TeamKey, number> =>
  Object.fromEntries(teamKeys.map((teamKey) => [teamKey, 0])) as Record<TeamKey, number>;
