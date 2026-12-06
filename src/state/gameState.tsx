import { type ArticleSnapshot, validSnapshot } from '../narrative/protocol';

import { resumeSeasonScreen } from './seasonProgress';
import type { NarrativeEvent } from '../narrative/types';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { createStore, useStoreSelector, type Store } from './store';

import { TINFO } from '../data';
import {
  advanceLineupPlan,
  planForSavedLineup,
  recommendedLineup,
  calcStandings,
  DEFAULT_DIFFICULTY,
  DIFFICULTY_RULES,
  INITIAL_TRUST,
  midTermGoalFor,
  seasonExpectation,
  generateSchedule,
  assignActiveRoster,
  rosterMoveDate,
  assignPlayerJerseyNumber,
  buildCoachAppointment,
  COACH_ROLE_LABELS,
  DEPARTMENT_LABELS,
  ensureAllTeamsJerseyNumbers,
  formatManYen,
  initAllClubFacilities,
  normalizeClubFacilitiesMap,
  registerExistingNames,
  upgradeClubFacility,
  choicesWith,
  freshSeed,
  mainRandomState,
  random,
  restoreMainRandom,
  seedMainRandom,
  seededRandom,
  withRandomSource,
  type RandomState,
} from '../engine';
import type {
  CoachRole,
  FacilityDepartment,
  ManagerChoice,
  ManagerFrequency,
  Player,
  RetiredJerseyRecord,
  Team,
  TeamKey,
  Difficulty,
  Teams,
} from '../engine';
import { DEFAULT_TEAM_TACTICS, type TeamTactics } from '../engine/tactics';
import type { AdvanceStopSettings } from './advanceStops';
import {
  autoAdvanceStopReason,
  summarizeAutoYear,
  type AutoAdvanceYear,
} from './autoAdvanceReport';
import { retainedBoxScores } from './boxScoreRetention';
import { mergeNotices } from './notices';
import { readPreference, writePreference } from './preferenceStore';
import {
  adoptBuiltWorld,
  buildOpeningWorld,
  type OpeningWorld,
  type WorldBuildStage,
} from './openingWorld';
import { buildWorld, type WorldBuild } from './worldBuilder';
import { applyTrade, type TradeOffer } from './offseason';
import type { OffseasonProgress } from './offseasonProgress';
import {
  applyPostseasonStep,
  clubPostseasonGames,
  openPostseason,
  type PostseasonStep,
} from './postseasonFlow';
import {
  createEmptyRotations,
  downloadSaveData,
  loadGame,
  RATINGS_REVISION,
  setActiveSaveSlot,
  trySaveGame,
  type GameSaveData,
  type Notice,
  type PitcherPlan,
  type SaveFailureKind,
  type SaveOutcome,
  type SaveSlot,
} from './storage';
import { createAutosaveQueue } from './autosaveQueue';
import { canWrite, claimWriteAccess, isReadOnly, type WriteAccess } from './tabLock';
import {
  countUserTradesInYear,
  MAX_USER_TRADES_PER_YEAR,
  recordInquiry,
  tradeDeadlineStatus,
} from './tradeProposal';
import {
  AUTO_ADVANCE_PHASES,
  advanceYearPhase,
  takeNewJob as takeNewJobInRuntime,
  applyOffseasonCompletion,
  applySkip,
  autoSeasonDone,
  autoSeasonNextDate,
  expectationNotice,
  midTermNotice,
  finishAutoSeason,
  initialState,
  nextAutosaveSeq,
  playAutoSeasonMonth,
  playSkipPart,
  finishSkipRun,
  skipRunDone,
  skipRunProgress,
  skipRunStillApplies,
  startAutoSeason,
  startSkipRun,
  userLineupPlan,
  withNarrativeEvents,
  type AdvanceProgress,
  type AutoSeasonRun,
  type GameScreen,
  type RuntimeState,
  type SkipProgress,
} from './runtime';
import { createSkipStopCheck, type SkipStopSettings } from './skipStops';
import {
  DIFFICULTY_CHANGE_TIMING,
  difficultyChangeIsMidSeason,
  midSeasonDifficultyCost,
} from './difficultyChange';

export type { AdvanceProgress, GameScreen, SkipProgress } from './runtime';

let reloadDisarmed = false;
/** Disarms the unsaved-change beforeunload prompt right before an intentional slot reload. */
export function prepareForReload(): void {
  reloadDisarmed = true;
}

function syncLineupWithTeam(team: Team | undefined, lineup: Player[]): Player[] {
  if (!team || !lineup.length) return lineup;
  const byId = new Map([...team.fielders, ...team.pitchers].map((player) => [player.id, player]));
  let changed = false;
  const synced = lineup.map((entry) => {
    const latest = byId.get(entry.id);
    if (!latest) return entry;
    const next: Player = {
      ...latest,
      _assignedPos: entry._isDH ? undefined : entry._assignedPos,
      _isDH: entry._isDH,
    };
    changed = true;
    return next;
  });
  return changed ? synced : lineup;
}

/** A game being managed (采配モード), from the season before it. */
interface ManagedRun {
  kind: 'season' | 'postseason';
  before: RuntimeState;
  seed: number;
  /** The user's calls so far, by moment. */
  choices: ManagerChoice[];
  /** How often the game stops for a call (settings), kept so every replay stops alike. */
  frequency: ManagerFrequency;
  gameId: string;
  /** The season with the game as played with those calls. */
  result: RuntimeState;
}

// From the game's own stream, so a reload plays a managed game from the same seed.
const newManagedSeed = (): number => Math.floor(random() * 4_294_967_296);

/** The season after the user's next game, played from `seed` with `choices`: the same
 * seed and calls always play the same game (and the same rest of the day). */
function playManagedGame(
  run: Pick<ManagedRun, 'kind' | 'before' | 'seed' | 'choices' | 'frequency'>,
): RuntimeState {
  return withRandomSource(seededRandom(run.seed), () =>
    run.kind === 'season'
      ? applySkip(run.before, 'next', false, undefined, run.choices, run.frequency)
      : applyPostseasonStep(run.before, 'nextGame', run.choices, run.frequency),
  );
}

/** Whether two lists of calls play the same game: a call left to the AI is no call. */
function sameCalls(first: readonly ManagerChoice[], second: readonly ManagerChoice[]): boolean {
  const trimmed = (list: readonly ManagerChoice[]) => {
    let end = list.length;
    while (end > 0 && list[end - 1]?.kind === 'auto') end -= 1;
    return JSON.stringify(list.slice(0, end));
  };
  return trimmed(first) === trimmed(second);
}

/** How the user's next game is played: managed (采配モード) and how often it stops. */
interface ManagedOptions {
  managed?: boolean;
  frequency?: ManagerFrequency;
}

export type WorldBuildStatus =
  { kind: 'building'; stage: WorldBuildStage } | { kind: 'failed'; message: string };

interface GameContextValue extends RuntimeState {
  recordNarrativeArticle(world: string, snapshot: ArticleSnapshot): void;
  isSeasonOver: boolean;
  debugMode: boolean;
  startNewGame(targetSlot?: SaveSlot): void;
  /** On the team select screen: make the new game's world again from `seed`. */
  reseedNewGame(seed: number): void;
  /** The world a new game will open on (kept until a club is chosen), for the team select
   * screen's cards. Only once `worldBuild` is null: until then it is still being made. */
  prepareOpeningWorld(): OpeningWorld;
  /** A new game's world while it is being made (in a worker), or why it could not be. */
  worldBuild: WorldBuildStatus | null;
  chooseTeam(teamKey: TeamKey, difficulty?: Difficulty): void;
  /** The game's difficulty from the next decision on (the season's goal stays as set). */
  setDifficulty(difficulty: Difficulty): void;
  /** A dismissed manager takes the job at one of the clubs that offered it. */
  takeNewJob(teamKey: TeamKey): void;
  /** Play the user's next game. `managed` (采配モード): the game stops at each 勝負所 of the
   * user's club for the user's call (decideManagedMoment) while it is watched; `frequency`
   * says how often (多め／ふつう／少なめ, ふつう by default). */
  simulateNextGame(
    onPlayedGameId?: (gameId: string | null) => void,
    options?: ManagedOptions,
  ): void;
  /** The game being managed, while it can still be changed; null otherwise. */
  managedGameId: string | null;
  /** The user's call at the `index`-th 勝負所 of the managed game: the game is played again
   * from its seed with the call, and the season (or bracket) updated to match. */
  decideManagedMoment(gameId: string, index: number, choice: ManagerChoice): void;
  /** The managed game is over or its viewer closed: it can no longer be changed. */
  endManagedGame(): void;
  /** Play the next games in bulk. A month or the rest of the season is played in parts,
   * painting between them (skipProgress), and applied once at the end. 8a: `stops` are the
   * 自動で止まる条件 a week, month or season skip stops at (the reason is lastSkipStop). */
  skip(
    mode: 'next' | 'week' | 'month' | 'season',
    options?: { stops?: SkipStopSettings },
  ): Promise<void>;
  /** Stop a running month or season skip after the part in progress; what was played is
   * applied. */
  cancelSkip(): void;
  /** Hand whole years to the CPU (season, postseason, offseason), painting between parts. */
  /** 8b: `stops` end the run after a year that meets one of them (the report says why). */
  advanceYears(years: number, stops?: AdvanceStopSettings): Promise<void>;
  /** Stop a running advanceYears after the year in progress. */
  cancelAdvance(): void;
  /** What the last おまかせ進行 did, year by year, until it is dismissed. */
  advanceReport: AutoAdvanceYear[] | null;
  dismissAdvanceReport(): void;
  /** Go to the postseason screen; its bracket is saved from then on. */
  openPostseason(): void;
  /** Play on in the postseason (see PostseasonStep); every game is saved as it is played. */
  playPostseason(
    step: PostseasonStep,
    onPlayedGameId?: (gameId: string | null) => void,
    options?: ManagedOptions,
  ): void;
  /** Keep the offseason's progress in the save (called after every step). */
  saveOffseasonProgress(progress: OffseasonProgress): void;
  /** Why leaving for the title could lose progress right now, or null when nothing would. */
  progressAtRisk: string | null;
  /** From the title, back to the screen it was opened from (or where a reload would resume). */
  resumeFromTitle(): void;
  saveCurrent(): Promise<boolean>;
  /** The last save that did not reach storage, until one does. */
  saveFailure: { kind: SaveFailureKind; message: string } | null;
  /** Try the save again now (after freeing space, say). */
  retrySave(): Promise<boolean>;
  /** Download the game as it stands, saved or not. */
  exportCurrent(): Promise<boolean>;
  /** Whether this tab writes the saves (see tabLock). */
  writeAccess: WriteAccess;
  /** Another tab writes the saves: games and the year do not go ahead in this one. */
  readOnly: boolean;
  /** Take the saves over from the tab that has them, and reload the latest save here. */
  takeOverSaving(): void;
  setScreen(screen: GameScreen): void;
  setViewTeam(teamKey: TeamKey): void;
  /** Save the user's lineup. A starter kept while hurt stays kept when the stand-in is left
   * at the same position (see planForSavedLineup). */
  setLineup(lineup: Player[]): void;
  /** Whether a starter back from injury takes their slot back by themselves. */
  setLineupAutoRestore(enabled: boolean): void;
  /** おまかせ進行 runs the club's facilities and coaching staff as well. */
  setAutoFrontOffice(enabled: boolean): void;
  /** Gives a hurt starter's slot to the stand-in for good. */
  releaseLineupHold(playerId: string): void;
  setPitcherPlan(plan: PitcherPlan): void;
  /** 作戦方針 for the user's club; saved at once, used from the next game. */
  setTactics(tactics: TeamTactics): void;
  /** Opens a player's detail, on the 歩み tab with 'narrative'. */
  selectPlayer(player: Player | null, tab?: 'narrative'): void;
  selectGame(gameId: string | null): void;
  /** Follow or unfollow a player (推し選手). */
  toggleFavorite(playerId: string): void;
  dismissNotice(noticeId: string): void;
  clearNotices(): void;
  /** Swap in new rosters. `autosave` persists a deliberate change made on a season screen
   * (一軍・二軍, 練習方針); interim rosters (a postseason being played) leave it off. */
  replaceTeams(teams: Teams, options?: { autosave?: boolean }): void;
  /** Overwrite one player wherever they sit in `teams`, keeping `lineup` and `selectedPlayer`
   * in sync so open cards and detail modals reflect the edit immediately. */
  updatePlayer(player: Player): void;
  /** Assign a uniform jersey number to a player on the user's club (#9). */
  assignJerseyNumber(playerId: string, newNumber: number): void;
  /** Permanently retire a legend's uniform number on a club (#9). */
  retireJerseyNumber(record: RetiredJerseyRecord): void;
  /** Appoint a retired player to the user's club coaching staff (#10). */
  appointCoach(role: CoachRole, player: Player): void;
  /** Dismiss a coach from the user's club coaching staff (#10). */
  dismissCoach(role: CoachRole): void;
  /** 8b: take back an appointment made this year: the post is vacant again, and the news of
   * it is withdrawn. Nothing changes for a coach appointed in an earlier year. */
  withdrawCoach(role: CoachRole): void;
  /** Invest club reserve/budget into scouting, farm, or medical facilities. */
  upgradeFacility(dept: FacilityDepartment): boolean;
  /** Execute an accepted in-season trade before July 31, syncing active rosters and lineups. */
  executeInSeasonTrade(offer: TradeOffer): boolean;
  /** Count a trade inquiry (打診) to `partner` on `day` (see TRADE_INQUIRY_LIMIT). */
  recordTradeInquiry(partner: TeamKey, day: string, offerId: string): void;
  toggleDebugMode(): void;
  completeOffseason(
    teams: Teams,
    developmentNotices?: Notice[],
    events?: NarrativeEvent[],
    retired?: Player[],
    overseas?: Player[],
  ): void;
}

const DEBUG_MODE_KEY = 'pennant-sim:debugMode';
const GameContext = createContext<GameContextValue | null>(null);

/** How far a running skip or おまかせ進行 has got. Kept out of the context: it changes every
 * tenth of a second while one runs, and only the progress lines read it. */
interface GameProgress {
  skip: SkipProgress | null;
  advance: AdvanceProgress | null;
}

/** The stores behind the selective hooks (useGameSelector, useSkipProgress, ...). */
interface GameStores {
  game: Store<GameContextValue | null>;
  progress: Store<GameProgress>;
}

const GameStoresContext = createContext<GameStores | null>(null);
/** The save of `state`. `rng` is where the random stream was when the state was made (taken
 * as the state is handed to the save, before anything else draws). */
function snapshotFromState(
  state: RuntimeState,
  rng: RandomState | null = mainRandomState(),
): GameSaveData | null {
  // Never persist an unfinished team-select state (`playerTeam === null`) over a save slot.
  if (!state.teams || !state.playerTeam) return null;
  return {
    worldId: state.worldId,
    narrativeArticles: state.narrativeArticles,
    teams: state.teams,
    playerTeam: state.playerTeam,
    // Which club's roster is open is where the screen is, not part of the game: a reload
    // opens the user's own club.
    viewTeam: state.playerTeam,
    season: state.season,
    rotN: state.rotN,
    lineup: state.lineup,
    lineupPlan: state.lineupPlan,
    lineupAutoRestore: state.lineupAutoRestore,
    autoFrontOffice: state.autoFrontOffice,
    pitcherPlan: state.pitcherPlan,
    tactics: state.tactics,
    standings: state.standings,
    accumulated: state.accumulated,
    leagueAccumulated: state.leagueAccumulated,
    careerAccumulated: state.careerAccumulated,
    leagueCareerAccumulated: state.leagueCareerAccumulated,
    yearlyStats: state.yearlyStats,
    retiredPlayers: state.retiredPlayers,
    overseasPlayers: state.overseasPlayers,
    notices: state.notices,
    championHistory: state.championHistory,
    awardHistory: state.awardHistory,
    achievementHistory: state.achievementHistory,
    honorHistory: state.honorHistory,
    allStarHistory: state.allStarHistory,
    narrativeEvents: state.narrativeEvents,
    ...(state.narrativeQuarantine?.length
      ? { narrativeQuarantine: state.narrativeQuarantine }
      : {}),
    gameSummaries: state.gameSummaries,
    gameBoxScores: state.gameBoxScores,
    recentPlayLogs: state.recentPlayLogs,
    manager: state.manager,
    favorites: state.favorites,
    ...(Object.keys(state.coachingStaff).length ? { coachingStaff: state.coachingStaff } : {}),
    ...(state.retiredNumbers.length ? { retiredNumbers: state.retiredNumbers } : {}),
    ...(state.tradeInquiries ? { tradeInquiries: state.tradeInquiries } : {}),
    ...(Object.keys(state.clubFacilities).length ? { clubFacilities: state.clubFacilities } : {}),
    ...(state.monthlyMvpHistory.length ? { monthlyMvpHistory: state.monthlyMvpHistory } : {}),
    ...(state.mvpPeriodStats ? { mvpPeriodStats: state.mvpPeriodStats } : {}),
    ...(state.rosterReviewDates ? { rosterReviewDates: state.rosterReviewDates } : {}),
    ...(state.farm ? { farm: state.farm } : {}),
    ...(state.streaks ? { streaks: state.streaks } : {}),
    ...(rng ? { rng } : {}),
    ...(state.announcedPace ? { announcedPace: state.announcedPace } : {}),
    ...(state.matchups ? { matchups: state.matchups } : {}),
    // October and the winter in progress, so a reload resumes them instead of replaying.
    ...(state.postseason ? { postseason: state.postseason } : {}),
    ...(state.offseason ? { offseason: state.offseason } : {}),
    uiVersion: 1,
    // The game's own players already have this build's ratings: a load never redoes them.
    ratingsRevision: RATINGS_REVISION,
  };
}
/**
 * Write a committed state to the active slot (or the slot a new game was started for).
 * Updaters only bump `autosaveSeq`; the provider's effect hands each committed state to the
 * autosave queue, which saves the newest one at a time, so a replayed updater (StrictMode)
 * never persists twice and saves land in commit order. The state is the game's own, so the
 * migration a loaded or imported save goes through is skipped.
 */
async function persistState(
  next: RuntimeState,
  pendingSlot?: SaveSlot | null,
  rng: RandomState | null = mainRandomState(),
): Promise<SaveOutcome> {
  const snapshot = snapshotFromState(next, rng);
  if (!snapshot) return { ok: true };
  try {
    if (pendingSlot) await setActiveSaveSlot(pendingSlot);
  } catch (error) {
    console.error('Autosave failed', error);
  }
  return trySaveGame(snapshot, undefined, { trusted: true });
}

/** Resolves after the browser has had a chance to paint (progress text, a spinner), or
 * shortly anyway in a hidden tab, where animation frames stop. */
/** The longest a long run waits for its autosave before freeing the screen. */
const AUTOSAVE_WAIT_MS = 8000;

const nextPaint = () =>
  new Promise<void>((resolve) => {
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      resolve();
    };
    window.requestAnimationFrame?.(() => setTimeout(finish, 0));
    setTimeout(finish, 60);
  });

/** How long a month or season skip plays between paints of its progress. */
const SKIP_PAINT_INTERVAL_MS = 120;

/** The rest of the regular season, a month per task, with `onMonth` told before each. */
async function playSeasonByMonth(
  start: RuntimeState,
  onMonth: (month: number) => void,
): Promise<AutoSeasonRun | null> {
  if (!start.teams || !start.playerTeam) return null;
  if (start.season.schedule.every((game) => game.played)) return null;
  let run = startAutoSeason(start);
  while (!autoSeasonDone(run)) {
    const next = autoSeasonNextDate(run);
    if (next) onMonth(Number(next.slice(5, 7)));
    await nextPaint();
    run = playAutoSeasonMonth(run);
  }
  return run;
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<RuntimeState>(initialState);
  const [debugMode, setDebugMode] = useState<boolean>(() => readPreference(DEBUG_MODE_KEY) === '1');

  useEffect(() => {
    writePreference(DEBUG_MODE_KEY, debugMode ? '1' : '0');
  }, [debugMode]);

  // Resolved once React has committed a state update, so advanceYears renders between
  // the parts of a year; `latest` is the committed state it can read back.
  const commitWaiter = useRef<(() => void) | null>(null);
  const latest = useRef<RuntimeState>(state);
  // The world a new game opens on, built once the team select screen asks for it so each
  // club's card can show the rosters the game will really start with.
  const openingWorld = useRef<OpeningWorld | null>(null);
  useEffect(() => {
    latest.current = state;
    commitWaiter.current?.();
    commitWaiter.current = null;
  }, [state]);

  // Target slot chosen on the title screen for a new game, activated only once a team is picked.
  const pendingSlotRef = useRef<SaveSlot | null>(null);

  // Whether this tab writes the saves; a second tab opens read-only (see tabLock).
  const [writeAccess, setWriteAccess] = useState<WriteAccess>('pending');
  const releaseWriteAccess = useRef<() => void>(() => {});
  useEffect(() => {
    // Claimed on the next task: a mount undone at once (React's StrictMode in development
    // mounts twice) cancels its claim, rather than holding the lock a moment longer and
    // leaving the mount that stays read-only, as if another tab saved.
    const claim = setTimeout(() => {
      releaseWriteAccess.current = claimWriteAccess(setWriteAccess);
    }, 0);
    return () => {
      clearTimeout(claim);
      releaseWriteAccess.current();
      releaseWriteAccess.current = () => {};
    };
  }, []);
  const readOnly = isReadOnly(writeAccess);
  // For the actions (made once): whether this tab may play on.
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const takeOverSaving = useCallback(() => {
    releaseWriteAccess.current();
    releaseWriteAccess.current = claimWriteAccess(
      (access) => {
        setWriteAccess(access);
        // The other tab may have saved since this one loaded: start from its save.
        if (access === 'held') {
          prepareForReload();
          window.location.reload();
        }
      },
      { steal: true },
    );
  }, []);

  // The last sequence number known to be in storage. Until a change reaches it, leaving
  // for the title (and loading a slot there) or closing the tab could lose it.
  const lastAutosaveSeq = useRef(0);
  const [savedSeq, setSavedSeq] = useState(0);
  const [saveFailure, setSaveFailure] = useState<{
    kind: SaveFailureKind;
    message: string;
  } | null>(null);
  const noteOutcome = useCallback((seq: number, outcome: SaveOutcome) => {
    if (outcome.ok) {
      setSavedSeq((current) => Math.max(current, seq));
      setSaveFailure(null);
    } else {
      setSaveFailure({ kind: outcome.kind, message: outcome.message });
    }
  }, []);
  const autosaves = useRef(
    createAutosaveQueue<{ state: RuntimeState; slot: SaveSlot | null; rng: RandomState | null }>(
      ({ state: next, slot, rng }) => persistState(next, slot, rng),
      (seq, outcome) => noteOutcome(seq, outcome),
      // A new game's slot is kept even when its first state is replaced by a later one.
      (older, newer) => ({ ...newer, slot: newer.slot ?? older.slot }),
    ),
  );
  /** After a long run: once its last state is committed, wait for the autosave to write it
   * (at most AUTOSAVE_WAIT_MS), so closing the tab right after keeps what was played. */
  const awaitAutosave = useCallback(async () => {
    await nextPaint();
    await Promise.race([
      autosaves.current.idle(),
      new Promise<void>((resolve) => window.setTimeout(resolve, AUTOSAVE_WAIT_MS)),
    ]);
  }, []);
  useEffect(() => {
    if (state.autosaveSeq === lastAutosaveSeq.current || !canWrite(writeAccess)) return;
    const seq = state.autosaveSeq;
    lastAutosaveSeq.current = seq;
    const targetSlot = pendingSlotRef.current;
    if (targetSlot && state.playerTeam) pendingSlotRef.current = null;
    autosaves.current.request(seq, {
      state,
      slot: targetSlot && state.playerTeam ? targetSlot : null,
      // Now, while the stream is where this state left it (a save waiting its turn would
      // otherwise take a later one).
      rng: mainRandomState(),
    });
  }, [state, writeAccess]);
  const unsaved = state.teams !== null && state.playerTeam !== null && state.autosaveSeq > savedSeq;
  useEffect(() => {
    if (!unsaved) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (reloadDisarmed) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [unsaved]);

  useEffect(() => {
    let active = true;
    void loadGame()
      .then((saved) => {
        if (!active) return;
        if (!saved) {
          setState((current) => ({ ...current, loading: false }));
          return;
        }
        registerExistingNames(saved.teams);
        // The stream picks up where the save left it; an older save starts a fresh one.
        if (saved.rng) restoreMainRandom(saved.rng);
        else seedMainRandom(freshSeed());
        const lineup =
          saved.lineup.length || !saved.playerTeam
            ? saved.lineup
            : recommendedLineup(saved.teams[saved.playerTeam]);
        setState({
          ...initialState,
          ...saved,
          // A save from before box scores were trimmed sheds the old seasons' on its next save.
          gameBoxScores: retainedBoxScores({
            ...saved,
            year: saved.season.year,
            gameBoxScores: saved.gameBoxScores ?? {},
          }),
          // Older saves kept the club last browsed; a reload opens the user's own.
          viewTeam: saved.playerTeam ?? saved.viewTeam,
          worldId: saved.worldId ?? crypto.randomUUID(),
          worldSeed: saved.rng?.seed ?? null,
          narrativeArticles: saved.narrativeArticles ?? {},
          narrativeEvents: saved.narrativeEvents ?? {},
          overseasPlayers: saved.overseasPlayers ?? [],
          honorHistory: saved.honorHistory ?? [],
          allStarHistory: saved.allStarHistory ?? [],
          recentPlayLogs: saved.recentPlayLogs ?? {},
          favorites: saved.favorites ?? [],
          coachingStaff: saved.coachingStaff ?? {},
          retiredNumbers: saved.retiredNumbers ?? [],
          ...(saved.tradeInquiries ? { tradeInquiries: saved.tradeInquiries } : {}),
          clubFacilities: normalizeClubFacilitiesMap(saved.clubFacilities, saved.teams),
          monthlyMvpHistory: saved.monthlyMvpHistory ?? [],
          tactics: saved.tactics ?? { ...DEFAULT_TEAM_TACTICS },
          // Saves from before owner goals start with this season's goal already set.
          manager:
            saved.manager ??
            (saved.teams && saved.playerTeam
              ? {
                  trust: INITIAL_TRUST,
                  expectation: seasonExpectation(saved.teams, saved.playerTeam, saved.season.year),
                  history: [],
                }
              : initialState.manager),
          lineup,
          // October and the winter pick up where they were (migrateSaveData keeps them only
          // for the save's own year).
          postseason: saved.postseason ?? null,
          offseason: saved.offseason ?? null,
          loading: false,
          screen: resumeSeasonScreen(saved),
          lastGame: null,
          selectedPlayer: null,
          selectedGameId: null,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('Failed to load save data', error);
        setState((current) => ({
          ...current,
          loading: false,
          loadError:
            'セーブデータの読み込み中にエラーが発生しました。新規ゲームとして開始できます。読み込めなかった元データは、同じスロットへ保存する際に別キーへ退避され、上書きされません。',
        }));
      });
    return () => {
      active = false;
    };
  }, []);

  // A new world is made in a worker (worldBuilder.ts): the team select screen opens at once
  // and shows how far it has got, instead of the page freezing for seconds (8 on a slow
  // phone) before it appears. The same seed makes the same world wherever it is made.
  const worldBuildRun = useRef<WorldBuild | null>(null);
  const [worldBuild, setWorldBuild] = useState<WorldBuildStatus | null>(null);
  const cancelWorldBuild = useCallback(() => {
    worldBuildRun.current?.cancel();
    worldBuildRun.current = null;
    setWorldBuild(null);
  }, []);
  useEffect(() => () => worldBuildRun.current?.cancel(), []);

  /** Starts a new game's world from `seed`: everything about the league and the history that
   * follows comes from it, so the same seed makes the same league. */
  const newWorld = useCallback((seed: number) => {
    openingWorld.current = null;
    worldBuildRun.current?.cancel();
    const worldSeed = seed >>> 0;
    const worldId = crypto.randomUUID();
    setState((current) => ({
      ...initialState,
      worldId,
      worldSeed,
      loading: false,
      screen: 'teamSelect',
      // Keep the current sequence until a team is actually chosen, so backing out to the
      // title screen never writes a half-initialized save.
      autosaveSeq: current.autosaveSeq,
    }));
    setWorldBuild({ kind: 'building', stage: 'settling' });
    const run = buildWorld(worldSeed, (stage) => {
      if (worldBuildRun.current === run) setWorldBuild({ kind: 'building', stage });
    });
    worldBuildRun.current = run;
    run.promise.then(
      (built) => {
        if (worldBuildRun.current !== run) return;
        worldBuildRun.current = null;
        const current = latest.current;
        // Only for the new game it was made for: not after a save was loaded meanwhile.
        if (current.worldId !== worldId || current.screen !== 'teamSelect' || current.playerTeam) {
          setWorldBuild(null);
          return;
        }
        adoptBuiltWorld(built);
        openingWorld.current = built.opening;
        setState((now) =>
          now.worldId === worldId
            ? { ...now, teams: built.teams, overseasPlayers: built.overseas }
            : now,
        );
        setWorldBuild(null);
      },
      (error: unknown) => {
        if (worldBuildRun.current !== run) return;
        worldBuildRun.current = null;
        setWorldBuild({
          kind: 'failed',
          message: error instanceof Error ? error.message : String(error),
        });
      },
    );
  }, []);

  const startNewGame = useCallback(
    (targetSlot?: SaveSlot) => {
      pendingSlotRef.current = targetSlot ?? null;
      newWorld(freshSeed());
    },
    [newWorld],
  );

  /** The team select screen's 乱数シード: the same new game, on another world (the slot it
   * was started for is kept). */
  const reseedNewGame = useCallback((seed: number) => newWorld(seed), [newWorld]);

  const prepareOpeningWorld = useCallback((): OpeningWorld => {
    openingWorld.current ??= buildOpeningWorld(latest.current);
    return openingWorld.current;
  }, []);

  const chooseTeam = useCallback(
    (teamKey: TeamKey, difficulty: Difficulty = DEFAULT_DIFFICULTY) => {
      const prepared = openingWorld.current;
      openingWorld.current = null;
      setState((current) => {
        const { world, history, openingTeams } = prepared ?? buildOpeningWorld(current);
        const openingExpectation = seasonExpectation(openingTeams, teamKey, 2026, difficulty);
        const openingPlan = midTermGoalFor(openingTeams, teamKey, 2026);
        const schedule = generateSchedule(2026);
        const rotations = createEmptyRotations();
        // Opening day starts unplayed: the first advance plays it whole, like any other day.
        return {
          ...initialState,
          worldId: current.worldId || crypto.randomUUID(),
          worldSeed: current.worldSeed,
          loading: false,
          screen: 'season',
          teams: openingTeams,
          playerTeam: teamKey,
          viewTeam: teamKey,
          lineup: recommendedLineup(openingTeams[teamKey]),
          lineupPlan: [],
          season: { year: 2026, schedule },
          rotN: rotations,
          standings: calcStandings(schedule),
          leagueAccumulated: {},
          careerAccumulated: history.careerStats,
          leagueCareerAccumulated: history.careerStats,
          yearlyStats: history.yearlyStats,
          retiredPlayers: history.retiredPlayers,
          overseasPlayers: world.overseas,
          championHistory: history.championHistory,
          // The generated seasons' 快挙, so the first one played is not 「史上初」.
          achievementHistory: history.feats,
          clubFacilities: initAllClubFacilities(openingTeams),
          monthlyMvpHistory: [],
          manager: {
            trust: INITIAL_TRUST,
            expectation: openingExpectation,
            history: [],
            difficulty,
            tenures: [{ teamKey, fromYear: 2026 }],
            midTerm: openingPlan,
          },
          notices: [
            expectationNotice(openingExpectation, teamKey, INITIAL_TRUST),
            midTermNotice(openingPlan),
            {
              id: `system:2026:start:${teamKey}`,
              kind: 'system',
              title: `${TINFO[teamKey].press}で新規開始`,
              body: '新しいペナントレースが開幕しました。',
              tone: 'good',
              date: '2026年開幕',
              teamKey,
            },
          ],
          autosaveSeq: nextAutosaveSeq(),
        };
      });
    },
    [],
  );

  // The next game goes through the same path as a skip: it plays whatever of the league
  // comes before the user's game, the game itself, and the rest of that day, so a single
  // game and a week always leave the league on the same day boundary.
  // 采配モード: a managed game is played from a fixed seed, so it can be played again with
  // the user's calls (each call changes only what comes after it). The season from before
  // the game is kept to play it again from; the result stands as the season meanwhile.
  const managedRun = useRef<ManagedRun | null>(null);
  const [managedGameId, setManagedGameId] = useState<string | null>(null);

  const simulateNextGame = useCallback(
    (onPlayedGameId?: (gameId: string | null) => void, options?: ManagedOptions) => {
      if (readOnlyRef.current) {
        onPlayedGameId?.(null);
        return;
      }
      const before = latest.current;
      managedRun.current = null;
      setManagedGameId(null);
      const seed = options?.managed ? newManagedSeed() : null;
      const frequency = options?.frequency ?? 'normal';
      const next =
        seed === null
          ? applySkip(before, 'next')
          : playManagedGame({ kind: 'season', before, seed, choices: [], frequency });
      latest.current = next;
      setState(next);
      const team = next.playerTeam;
      if (!team) return;
      const beforePlayed = new Set(
        before.season.schedule.filter((game) => game.played).map((game) => game.id),
      );
      const played = next.season.schedule.find(
        (game) =>
          game.played &&
          !beforePlayed.has(game.id) &&
          (game.homeKey === team || game.awayKey === team),
      );
      const playedId = played && next.recentPlayLogs[played.id] ? played.id : null;
      if (seed !== null && playedId) {
        managedRun.current = {
          kind: 'season',
          before,
          seed,
          choices: [],
          frequency,
          gameId: playedId,
          result: next,
        };
        setManagedGameId(playedId);
      }
      onPlayedGameId?.(playedId);
    },
    [],
  );

  const decideManagedMoment = useCallback(
    (gameId: string, index: number, choice: ManagerChoice) => {
      const run = managedRun.current;
      const current = latest.current;
      // Only while the season still stands where the managed game left it.
      if (
        !run ||
        run.gameId !== gameId ||
        current.season.schedule !== run.result.season.schedule ||
        current.postseason !== run.result.postseason
      )
        return;
      const choices = choicesWith(run.choices, index, choice);
      if (sameCalls(choices, run.choices)) {
        run.choices = choices;
        return;
      }
      const played = playManagedGame({ ...run, choices });
      // What the screens changed meanwhile (an article written, a player opened) stays.
      const next: RuntimeState = {
        ...played,
        narrativeArticles: current.narrativeArticles,
        selectedPlayer: current.selectedPlayer,
        selectedGameId: current.selectedGameId,
      };
      managedRun.current = { ...run, choices, result: next };
      latest.current = next;
      setState(next);
    },
    [],
  );

  const endManagedGame = useCallback(() => {
    managedRun.current = null;
    setManagedGameId(null);
  }, []);

  const progressStore = useMemo(() => createStore<GameProgress>({ skip: null, advance: null }), []);
  const setSkipProgress = useCallback(
    (skip: SkipProgress | null) => progressStore.set({ ...progressStore.get(), skip }),
    [progressStore],
  );
  const setAdvanceProgress = useCallback(
    (advance: AdvanceProgress | null) => progressStore.set({ ...progressStore.get(), advance }),
    [progressStore],
  );
  // Which kind of run is going on, for progressAtRisk (changes only when one starts or ends).
  const [running, setRunning] = useState<'skip' | 'advance' | null>(null);
  const skipRunning = useRef(false);
  // Set while おまかせ進行 runs (advanceYears); the two never run at once.
  const advanceRunning = useRef(false);
  const skipCancelled = useRef(false);
  const skip = useCallback(
    async (mode: 'next' | 'week' | 'month' | 'season', options?: { stops?: SkipStopSettings }) => {
      if (readOnlyRef.current) return;
      // The stop conditions, judged against the state the skip starts from.
      const stopsFrom = (from: RuntimeState) =>
        mode !== 'next' && options?.stops ? createSkipStopCheck(from, options.stops) : null;
      if (mode === 'next' || mode === 'week') {
        setState((current) =>
          applySkip(current, mode, false, undefined, null, undefined, stopsFrom(current)),
        );
        return;
      }
      if (skipRunning.current || advanceRunning.current) return;
      const start = latest.current;
      if (!start.teams || !start.playerTeam) return;
      if (start.season.schedule.every((game) => game.played)) return;
      skipRunning.current = true;
      skipCancelled.current = false;
      setRunning('skip');
      try {
        // A week per part, with a paint whenever about a tenth of a second has gone by: the
        // screen shows how far the skip has got (and 「ここで止める」 answers) instead of
        // freezing until the end, without a paint after every week slowing a fast device.
        let run = startSkipRun(start, mode, false, 'week', stopsFrom(start));
        let painted = -Infinity;
        while (!skipRunDone(run) && !skipCancelled.current) {
          if (performance.now() - painted > SKIP_PAINT_INTERVAL_MS) {
            setSkipProgress(skipRunProgress(run));
            await nextPaint();
            painted = performance.now();
            if (skipCancelled.current) break;
          }
          run = playSkipPart(run);
        }
        const played = run;
        const stopped = !skipRunDone(played);
        setState((current) => {
          // The parts apply to the state they were played from. If the lineup, 作戦方針 or
          // anything else they read changed meanwhile, the skip is played again in one go
          // from what stands now (or, when stopped, left unplayed).
          if (skipRunStillApplies(current, played))
            return finishSkipRun({ ...played, start: current });
          return stopped
            ? current
            : applySkip(current, mode, false, undefined, null, undefined, stopsFrom(current));
        });
        setSkipProgress({ ...skipRunProgress(played), saving: true });
        await awaitAutosave();
      } catch (error) {
        console.error('Skip failed', error);
        setState((current) => ({
          ...current,
          notices: mergeNotices(current.notices, [
            {
              id: `system:skip-error:${Date.now()}`,
              kind: 'system',
              title: '試合の進行を中断しました',
              body: '処理中にエラーが発生したため、進める前の状態のままです。',
              tone: 'warn',
              date: `${current.season.year}年`,
            },
          ]),
        }));
      } finally {
        skipRunning.current = false;
        setSkipProgress(null);
        setRunning(null);
      }
    },
    [setSkipProgress, awaitAutosave],
  );
  const cancelSkip = useCallback(() => {
    skipCancelled.current = true;
  }, []);

  const saveCurrent = useCallback(async () => {
    if (!canWrite(writeAccess)) return false;
    // After any autosave in flight, so the newest state is the one left in storage.
    await autosaves.current.idle();
    const seq = state.autosaveSeq;
    const outcome = await persistState(state);
    noteOutcome(seq, outcome);
    return outcome.ok;
  }, [state, writeAccess, noteOutcome]);

  const exportCurrent = useCallback(async () => {
    const snapshot = snapshotFromState(state);
    return snapshot ? downloadSaveData(snapshot, 'current') : false;
  }, [state]);

  const updatePlayer = useCallback((updated: Player) => {
    setState((current) => {
      if (!current.teams) return current;
      let found = false;
      const replace = (candidate: Player): Player => {
        if (candidate.id !== updated.id) return candidate;
        found = true;
        return updated;
      };
      // A player remade on the other side (debug 新人として作り直す) moves to the staff or the
      // position players: rosters, lineups and the pitching plan read the player from there.
      const regroup = (team: Team): Team => {
        const pitchers = team.pitchers.map(replace);
        const fielders = team.fielders.map(replace);
        return {
          ...team,
          pitchers: [
            ...pitchers.filter((player) => player.isP),
            ...fielders.filter((player) => player.isP),
          ],
          fielders: [
            ...fielders.filter((player) => !player.isP),
            ...pitchers.filter((player) => !player.isP),
          ],
        };
      };
      const teams = Object.fromEntries(
        Object.entries(current.teams).map(([teamKey, team]) => [teamKey, regroup(team)]),
      ) as Teams;
      // Retired and overseas players can be edited too (their records stay in the save).
      const retiredPlayers = current.retiredPlayers.map(replace);
      const overseasPlayers = current.overseasPlayers.map(replace);
      if (!found) return current;
      const pitcherPlan: PitcherPlan = updated.isP
        ? current.pitcherPlan
        : {
            rotationOrder: current.pitcherPlan.rotationOrder.filter((id) => id !== updated.id),
            closerPriority: current.pitcherPlan.closerPriority.filter((id) => id !== updated.id),
          };
      return {
        ...current,
        teams,
        pitcherPlan,
        lineup: current.playerTeam
          ? syncLineupWithTeam(teams[current.playerTeam], current.lineup)
          : current.lineup,
        retiredPlayers,
        overseasPlayers,
        selectedPlayer:
          current.selectedPlayer?.id === updated.id ? updated : current.selectedPlayer,
        // Any player update (extension, conversion, training policy, debug edit) autosaves.
        autosaveSeq: nextAutosaveSeq(),
      };
    });
  }, []);

  const assignJerseyNumber = useCallback((playerId: string, newNumber: number) => {
    setState((current) => {
      if (!current.teams || !current.playerTeam) return current;
      const updatedTeam = assignPlayerJerseyNumber(
        current.teams[current.playerTeam],
        playerId,
        newNumber,
        current.retiredNumbers,
      );
      if (updatedTeam === current.teams[current.playerTeam]) return current;
      const teams: Teams = { ...current.teams, [current.playerTeam]: updatedTeam };
      const refreshedSelected = current.selectedPlayer
        ? ([...updatedTeam.fielders, ...updatedTeam.pitchers].find(
            (p) => p.id === current.selectedPlayer?.id,
          ) ?? current.selectedPlayer)
        : null;
      const offseason =
        current.offseason && current.offseason.teams[current.playerTeam]
          ? {
              ...current.offseason,
              teams: {
                ...current.offseason.teams,
                [current.playerTeam]: assignPlayerJerseyNumber(
                  current.offseason.teams[current.playerTeam],
                  playerId,
                  newNumber,
                  current.retiredNumbers,
                ),
              },
            }
          : current.offseason;
      return {
        ...current,
        teams,
        lineup: syncLineupWithTeam(updatedTeam, current.lineup),
        selectedPlayer: refreshedSelected,
        offseason,
        autosaveSeq: nextAutosaveSeq(),
      };
    });
  }, []);

  const retireJerseyNumber = useCallback((record: RetiredJerseyRecord) => {
    setState((current) => {
      if (
        current.retiredNumbers.some(
          (r) => r.teamKey === record.teamKey && r.number === record.number,
        )
      ) {
        return current;
      }
      const retiredNumbers = [...current.retiredNumbers, record];
      const teams = current.teams
        ? ensureAllTeamsJerseyNumbers(current.teams, retiredNumbers)
        : null;
      const offseason = current.offseason
        ? {
            ...current.offseason,
            teams: ensureAllTeamsJerseyNumbers(current.offseason.teams, retiredNumbers),
          }
        : null;
      const notice: Notice = {
        id: `retired-num:${record.teamKey}:${record.number}:${record.playerId}`,
        kind: 'achievement',
        title: `背番号「${record.number}」を永久欠番に制定`,
        body: `${record.playerName}（${record.reason}）の功績を讃え、${TINFO[record.teamKey].press}の背番号${record.number}が永久欠番となりました。`,
        tone: 'good',
        date: `${record.honoredYear}年`,
        playerId: record.playerId,
        teamKey: record.teamKey,
      };
      return {
        ...current,
        retiredNumbers,
        ...(teams ? { teams } : {}),
        ...(offseason ? { offseason } : {}),
        notices: mergeNotices(current.notices, [notice]),
        autosaveSeq: nextAutosaveSeq(),
      };
    });
  }, []);

  const takeNewJob = useCallback((teamKey: TeamKey) => {
    setState((current) => takeNewJobInRuntime(current, teamKey));
  }, []);

  const setDifficulty = useCallback((difficulty: Difficulty) => {
    setState((current) => {
      if (!current.playerTeam || current.manager.difficulty === difficulty) return current;
      // A change once the season is under way (and before its evaluation) leaves that
      // season at no single difficulty: it counts for no difficulty's badge.
      const year = current.season.year;
      const midSeason = difficultyChangeIsMidSeason(current);
      const notice: Notice = {
        id: `difficulty:${current.season.year}:${difficulty}:${current.notices.length}`,
        kind: 'system',
        title: `難易度を「${DIFFICULTY_RULES[difficulty].label}」に変更`,
        body: `${DIFFICULTY_RULES[difficulty].summary} ${midSeason ? midSeasonDifficultyCost(year) : ''}${DIFFICULTY_CHANGE_TIMING}`,
        tone: 'info',
        date: `${current.season.year}年`,
        teamKey: current.playerTeam,
      };
      return {
        ...current,
        manager: {
          ...current.manager,
          difficulty,
          ...(midSeason ? { difficultyChangedYear: year } : {}),
        },
        notices: mergeNotices(current.notices, [notice]),
        autosaveSeq: nextAutosaveSeq(),
      };
    });
  }, []);

  const appointCoach = useCallback((role: CoachRole, player: Player) => {
    setState((current) => {
      if (!current.playerTeam) return current;
      const appointment = buildCoachAppointment(player, role, current.season.year);
      const coachingStaff = { ...current.coachingStaff, [role]: appointment };
      const notice: Notice = {
        id: `coach-appoint:${current.season.year}:${role}:${player.id}`,
        kind: 'system',
        title: `${player.name}が${COACH_ROLE_LABELS[role]}に就任`,
        body: `指導分野「${appointment.specialtyLabel}」。オフシーズンごとに${TINFO[current.playerTeam].press}の選手育成を後押しします。`,
        tone: 'good',
        date: `${current.season.year}年`,
        playerId: player.id,
        teamKey: current.playerTeam,
      };
      return {
        ...current,
        coachingStaff,
        notices: mergeNotices(current.notices, [notice]),
        autosaveSeq: nextAutosaveSeq(),
      };
    });
  }, []);

  const dismissCoach = useCallback((role: CoachRole) => {
    setState((current) => {
      if (!current.coachingStaff[role]) return current;
      const nextStaff = { ...current.coachingStaff };
      delete nextStaff[role];
      return {
        ...current,
        coachingStaff: nextStaff,
        autosaveSeq: nextAutosaveSeq(),
      };
    });
  }, []);

  const withdrawCoach = useCallback((role: CoachRole) => {
    setState((current) => {
      const appointment = current.coachingStaff[role];
      if (!appointment || appointment.appointedYear !== current.season.year) return current;
      const nextStaff = { ...current.coachingStaff };
      delete nextStaff[role];
      const noticeId = `coach-appoint:${current.season.year}:${role}:${appointment.playerId}`;
      return {
        ...current,
        coachingStaff: nextStaff,
        notices: current.notices.filter((notice) => notice.id !== noticeId),
        autosaveSeq: nextAutosaveSeq(),
      };
    });
  }, []);

  const upgradeFacility = useCallback((dept: FacilityDepartment): boolean => {
    let upgradedOk = false;
    setState((current) => {
      if (!current.teams || !current.playerTeam) return current;
      const teamKey = current.playerTeam;
      const normalized = normalizeClubFacilitiesMap(current.clubFacilities, current.teams);
      const currentFac = normalized[teamKey];
      const res = upgradeClubFacility(current.teams[teamKey], currentFac, dept);
      if (!res) return current;
      upgradedOk = true;
      const nextTeams: Teams = { ...current.teams, [teamKey]: res.team };
      const nextFacMap = { ...normalized, [teamKey]: res.facilities };
      const notice: Notice = {
        id: `facility-up:${current.season.year}:${teamKey}:${dept}:lv${res.facilities[dept]}`,
        kind: 'system',
        title: `${DEPARTMENT_LABELS[dept]}をLv${res.facilities[dept]}へ増強！`,
        body: `${res.cost.toLocaleString()}万円を投資し、${TINFO[teamKey].n}の球団インフラを強化しました。`,
        tone: 'good',
        date: `${current.season.year}年`,
        teamKey,
      };
      return {
        ...current,
        teams: nextTeams,
        clubFacilities: nextFacMap,
        notices: mergeNotices(current.notices, [notice]),
        autosaveSeq: nextAutosaveSeq(),
      };
    });
    return upgradedOk;
  }, []);

  const recordTradeInquiry = useCallback((partner: TeamKey, day: string, offerId: string) => {
    setState((current) => ({
      ...current,
      tradeInquiries: recordInquiry(current.tradeInquiries, day, partner, offerId),
      autosaveSeq: nextAutosaveSeq(),
    }));
  }, []);

  const executeInSeasonTrade = useCallback((offer: TradeOffer): boolean => {
    const before = latest.current;
    if (!before.teams || !before.playerTeam) return false;
    const deadline = tradeDeadlineStatus(before.season.schedule, before.season.year);
    if (!deadline.open) return false;
    const used = countUserTradesInYear(
      before.narrativeEvents,
      before.season.year,
      before.playerTeam,
    );
    if (used >= MAX_USER_TRADES_PER_YEAR) return false;

    let applied = false;
    setState((current) => {
      if (!current.teams || !current.playerTeam) return current;
      const curDeadline = tradeDeadlineStatus(current.season.schedule, current.season.year);
      if (!curDeadline.open) return current;
      const events: NarrativeEvent[] = [];
      const traded = applyTrade(current.teams, current.playerTeam, offer, {
        year: current.season.year,
        date: curDeadline.currentDate,
        emit: (event) => events.push(event),
      });
      if (traded === current.teams) return current;
      applied = true;

      // Each club re-registers as of its next game: the ten days still bind.
      const registration = (teamKey: TeamKey) => ({
        date: rosterMoveDate(current.season.schedule, teamKey),
        farm: current.farm?.stats ?? null,
      });
      const nextUserTeam = assignActiveRoster(
        traded[current.playerTeam],
        registration(current.playerTeam),
      );
      const nextPartnerTeam = assignActiveRoster(
        traded[offer.fromTeam],
        registration(offer.fromTeam),
      );
      const nextTeams: Teams = ensureAllTeamsJerseyNumbers(
        {
          ...traded,
          [current.playerTeam]: nextUserTeam,
          [offer.fromTeam]: nextPartnerTeam,
        },
        current.retiredNumbers,
      );
      // The plan is checked against the rosters as they were, then played on the new ones.
      const planned = userLineupPlan(current);
      const repaired = advanceLineupPlan(
        nextTeams[current.playerTeam],
        planned.plan,
        planned.holds,
        { restoreInjured: current.lineupAutoRestore !== false },
      );
      const syncedLineup = syncLineupWithTeam(nextTeams[current.playerTeam], repaired.lineup);
      const validPitcherIds = new Set(nextTeams[current.playerTeam].pitchers.map((p) => p.id));
      const nextPitcherPlan: PitcherPlan = {
        rotationOrder: current.pitcherPlan.rotationOrder.filter((id) => validPitcherIds.has(id)),
        closerPriority: current.pitcherPlan.closerPriority.filter((id) => validPitcherIds.has(id)),
      };
      const giveNames = offer.give.map((p) => p.name).join('・');
      const receiveNames = offer.receive.map((p) => p.name).join('・');
      const tradeNotice: Notice = {
        id: `trade:inseason:${current.season.year}:${offer.id}:${Date.now()}`,
        kind: 'system',
        title: `${TINFO[offer.fromTeam].press}とのトレード成立`,
        body: `${receiveNames}${offer.cash < 0 ? `＋金銭${formatManYen(-offer.cash)}` : ''} ⇄ ${giveNames} のトレードが成立し、一軍登録とオーダーを更新しました。`,
        tone: 'good',
        date: curDeadline.currentDate,
        teamKey: current.playerTeam,
      };
      return {
        ...current,
        ...withNarrativeEvents(current, events),
        teams: nextTeams,
        lineup: syncedLineup,
        lineupPlan: repaired.plan,
        pitcherPlan: nextPitcherPlan,
        notices: mergeNotices(current.notices, [tradeNotice]),
        autosaveSeq: nextAutosaveSeq(),
      };
    });
    return applied;
  }, []);

  const completeOffseason = useCallback(
    (
      teams: Teams,
      developmentNotices: Notice[] = [],
      events: NarrativeEvent[] = [],
      retired: Player[] = [],
      overseas?: Player[],
    ) => {
      if (readOnlyRef.current) return;
      setState((current) =>
        applyOffseasonCompletion(current, teams, developmentNotices, events, retired, overseas),
      );
    },
    [],
  );

  const openPostseasonScreen = useCallback(() => {
    setState((current) => openPostseason(current));
  }, []);

  const playPostseason = useCallback(
    (
      step: PostseasonStep,
      onPlayedGameId?: (gameId: string | null) => void,
      options?: ManagedOptions,
    ) => {
      if (readOnlyRef.current) {
        onPlayedGameId?.(null);
        return;
      }
      const before = latest.current;
      managedRun.current = null;
      setManagedGameId(null);
      // Only a single game of the user's can be managed.
      const seed = options?.managed && step === 'nextGame' ? newManagedSeed() : null;
      const frequency = options?.frequency ?? 'normal';
      const next =
        seed === null
          ? applyPostseasonStep(before, step)
          : playManagedGame({ kind: 'postseason', before, seed, choices: [], frequency });
      latest.current = next;
      setState(next);
      if (next.playerTeam && next.postseason) {
        const team = next.playerTeam;
        const beforeIds = new Set(
          before.postseason ? clubPostseasonGames(before.postseason, team).map((g) => g.id) : [],
        );
        const fresh = clubPostseasonGames(next.postseason, team).filter(
          (g) => !beforeIds.has(g.id),
        );
        const single = fresh.length === 1 ? fresh[0] : undefined;
        const playedId = single && next.recentPlayLogs[single.id] ? single.id : null;
        if (seed !== null && playedId) {
          managedRun.current = {
            kind: 'postseason',
            before,
            seed,
            choices: [],
            frequency,
            gameId: playedId,
            result: next,
          };
          setManagedGameId(playedId);
        }
        onPlayedGameId?.(playedId);
      }
    },
    [],
  );

  const saveOffseasonProgress = useCallback((progress: OffseasonProgress) => {
    setState((current) =>
      current.offseason === progress || current.season.year !== progress.year
        ? current
        : { ...current, offseason: progress, autosaveSeq: nextAutosaveSeq() },
    );
  }, []);

  const recordNarrativeArticle = useCallback((world: string, snapshot: ArticleSnapshot) => {
    if (!validSnapshot(snapshot)) return;
    setState((current) => {
      if (current.worldId !== world || !current.teams) return current;
      const year = String(snapshot.year);
      const entries = current.narrativeArticles[year] ?? [];
      if (entries.some((s) => s.key === snapshot.key)) return current;
      const next = {
        ...current,
        narrativeArticles: {
          ...current.narrativeArticles,
          [year]: [...entries, structuredClone(snapshot)],
        },
        autosaveSeq: nextAutosaveSeq(),
      };
      return next;
    });
  }, []);

  const [advanceReport, setAdvanceReport] = useState<AutoAdvanceYear[] | null>(null);
  const advanceCancelled = useRef(false);
  const advanceYears = useCallback(
    async (years: number, stops?: AdvanceStopSettings) => {
      if (readOnlyRef.current || advanceRunning.current || skipRunning.current) return;
      advanceRunning.current = true;
      advanceCancelled.current = false;
      let failed = false;
      setAdvanceReport(null);
      setRunning('advance');
      setAdvanceProgress({ done: 0, total: years });
      const report: AutoAdvanceYear[] = [];
      try {
        // 「この年で止める」 lets the year in progress finish; an error stops at once.
        for (let done = 0; done < years && !advanceCancelled.current; done += 1) {
          const year = latest.current.season.year;
          const beforeYearSnapshot = {
            teams: latest.current.teams,
            favorites: latest.current.favorites,
          };
          let afterPostseason: RuntimeState | null = null;
          // A year runs in three parts (advanceOneYear's own), with a paint between them so
          // the progress moves; the parts draw exactly what advanceOneYear would.
          for (const phase of AUTO_ADVANCE_PHASES) {
            if (failed) break;
            setAdvanceProgress({ done, total: years, year, phase });
            await nextPaint();
            // The regular season goes a month at a time outside the state, painting the
            // progress between months; the months together are one whole-season skip.
            let season: AutoSeasonRun | null = null;
            if (phase === 'season') {
              try {
                season = await playSeasonByMonth(latest.current, (month) =>
                  setAdvanceProgress({ done, total: years, year, phase, month }),
                );
              } catch (error) {
                console.error('Automatic advance failed', error);
                season = null;
              }
            }
            await new Promise<void>((resolve) => {
              commitWaiter.current = resolve;
              setState((current) => {
                try {
                  // The months apply to the state they were played from; anything else
                  // (nothing should change meanwhile) plays the part again in one go.
                  if (season && skipRunStillApplies(current, season))
                    return finishAutoSeason({ ...season, start: current });
                  // Always a new object, so the commit (and the waiter) happens even when a
                  // part has nothing left to do.
                  return { ...advanceYearPhase(current, phase) };
                } catch (error) {
                  console.error('Automatic advance failed', error);
                  failed = true;
                  advanceCancelled.current = true;
                  return {
                    ...current,
                    notices: mergeNotices(current.notices, [
                      {
                        id: `system:advance-error:${Date.now()}`,
                        kind: 'system',
                        title: 'おまかせ進行を中断しました',
                        body: '処理中にエラーが発生したため、直前の状態で停止しています。',
                        tone: 'warn',
                        date: `${current.season.year}年`,
                      },
                    ]),
                  };
                }
              });
            });
            if (phase === 'postseason') afterPostseason = latest.current;
          }
          const closed = latest.current.season.year > year;
          // A dismissal stops おまかせ after the postseason: the year is reported as far as it
          // went, and the manager picks the next club before the winter.
          const dismissed = Boolean(latest.current.manager.dismissal);
          const summary =
            (closed || dismissed) && afterPostseason
              ? summarizeAutoYear(afterPostseason, latest.current, year, beforeYearSnapshot)
              : null;
          if (!closed) {
            if (summary) report.push(summary);
            break;
          }
          // 8b: a stop condition met as the year closed ends the run here (not after the
          // last year asked for: nothing is left to stop).
          const stopReason =
            stops && done + 1 < years && !advanceCancelled.current
              ? autoAdvanceStopReason(stops, latest.current, beforeYearSnapshot.teams)
              : null;
          if (summary) report.push(stopReason ? { ...summary, stopReason } : summary);
          setAdvanceProgress({ done: done + 1, total: years });
          if (stopReason) break;
        }
        setAdvanceProgress({ done: report.length, total: years, saving: true });
        await awaitAutosave();
      } finally {
        advanceRunning.current = false;
        setAdvanceProgress(null);
        setRunning(null);
        setAdvanceReport(report.length ? report : null);
      }
    },
    [setAdvanceProgress, awaitAutosave],
  );
  const cancelAdvance = useCallback(() => {
    advanceCancelled.current = true;
  }, []);
  const dismissAdvanceReport = useCallback(() => setAdvanceReport(null), []);

  // The screen the title was opened from. Resuming goes back there when it is still where
  // the game stands (the season screen always is); otherwise where a reload would resume.
  const titleReturn = useRef<GameScreen | null>(null);
  const resumeFromTitle = useCallback(() => {
    setState((current) => {
      if (!current.playerTeam) return current;
      const resumed = resumeSeasonScreen(current);
      const left = titleReturn.current;
      return { ...current, screen: left === 'season' || left === resumed ? left : resumed };
    });
  }, []);

  const progressAtRisk =
    running === 'advance'
      ? 'おまかせ進行の途中です。いま進めている年はまだ保存されていません。'
      : running === 'skip'
        ? '試合を進めている途中です。この進行はまだ保存されていません。'
        : unsaved && !canWrite(writeAccess)
          ? 'このタブでの進行は保存されません（別のタブが保存を担当しています）。'
          : unsaved
            ? '最新の進行がまだ保存されていません。タイトルで別のセーブを読み込むと、この進行は失われます。'
            : null;

  const value = useMemo<GameContextValue>(
    () => ({
      ...state,
      recordNarrativeArticle,
      isSeasonOver:
        state.season.schedule.length > 0 && state.season.schedule.every((game) => game.played),
      debugMode,
      startNewGame,
      reseedNewGame,
      prepareOpeningWorld,
      worldBuild,
      chooseTeam,
      setDifficulty,
      takeNewJob,
      simulateNextGame,
      managedGameId,
      decideManagedMoment,
      endManagedGame,
      skip,
      cancelSkip,
      advanceYears,
      cancelAdvance,
      advanceReport,
      dismissAdvanceReport,
      openPostseason: openPostseasonScreen,
      playPostseason,
      saveOffseasonProgress,
      progressAtRisk,
      resumeFromTitle,
      saveCurrent,
      saveFailure,
      retrySave: saveCurrent,
      exportCurrent,
      writeAccess,
      readOnly,
      takeOverSaving,
      setScreen: (screen) => {
        if (screen === 'welcome') pendingSlotRef.current = null;
        // Leaving the team select screen drops a world still being made for it.
        if (screen !== 'teamSelect') cancelWorldBuild();
        setState((current) => {
          if (
            screen === 'welcome' &&
            current.screen !== 'welcome' &&
            current.screen !== 'teamSelect'
          )
            titleReturn.current = current.screen;
          // A dismissed manager picks the next club before the winter opens.
          if (screen === 'offseason' && current.manager.dismissal) return current;
          return { ...current, screen };
        });
      },
      setViewTeam: (viewTeam) => setState((current) => ({ ...current, viewTeam })),
      // A saved lineup or staff plan reaches the save at once, not only after the next game.
      setLineup: (lineup) =>
        setState((current) => {
          const team =
            current.teams && current.playerTeam ? current.teams[current.playerTeam] : null;
          const lineupPlan = team
            ? planForSavedLineup(team, userLineupPlan(current).holds, lineup)
            : [];
          return { ...current, lineup, lineupPlan, autosaveSeq: nextAutosaveSeq() };
        }),
      setLineupAutoRestore: (enabled) =>
        setState((current) => ({
          ...current,
          lineupAutoRestore: enabled,
          // Turned off, the stand-ins keep the slots: the lineup is the plan.
          lineupPlan: enabled ? current.lineupPlan : [],
          autosaveSeq: nextAutosaveSeq(),
        })),
      setAutoFrontOffice: (enabled) =>
        setState((current) => ({
          ...current,
          autoFrontOffice: enabled,
          autosaveSeq: nextAutosaveSeq(),
        })),
      releaseLineupHold: (playerId) =>
        setState((current) => {
          const { plan, holds } = userLineupPlan(current);
          const hold = holds.find((entry) => entry.playerId === playerId);
          if (!hold) return current;
          const lineupPlan = plan.map((entry, index) =>
            index === hold.order - 1 ? (current.lineup[index] ?? entry) : entry,
          );
          return { ...current, lineupPlan, autosaveSeq: nextAutosaveSeq() };
        }),
      setPitcherPlan: (pitcherPlan) =>
        setState((current) => ({ ...current, pitcherPlan, autosaveSeq: nextAutosaveSeq() })),
      setTactics: (tactics) =>
        setState((current) => ({ ...current, tactics, autosaveSeq: nextAutosaveSeq() })),
      selectPlayer: (selectedPlayer, tab) =>
        setState((current) => ({
          ...current,
          selectedPlayer,
          selectedPlayerTab: selectedPlayer ? (tab ?? null) : null,
        })),
      toggleFavorite: (playerId: string) =>
        setState((current) => ({
          ...current,
          favorites: current.favorites.includes(playerId)
            ? current.favorites.filter((id) => id !== playerId)
            : [...current.favorites, playerId],
          autosaveSeq: nextAutosaveSeq(),
        })),
      selectGame: (selectedGameId) => setState((current) => ({ ...current, selectedGameId })),
      dismissNotice: (noticeId) =>
        setState((current) => ({
          ...current,
          notices: current.notices.filter((notice) => notice.id !== noticeId),
        })),
      clearNotices: () => setState((current) => ({ ...current, notices: [] })),
      replaceTeams: (teams, options) =>
        setState((current) => {
          const selectedId = current.selectedPlayer?.id;
          const refreshedSelected = selectedId
            ? Object.values(teams)
                .flatMap((team) => [...team.fielders, ...team.pitchers])
                .find((player) => player.id === selectedId)
            : undefined;
          return {
            ...current,
            teams,
            lineup: current.playerTeam
              ? syncLineupWithTeam(teams[current.playerTeam], current.lineup)
              : current.lineup,
            ...(refreshedSelected ? { selectedPlayer: refreshedSelected } : {}),
            ...(options?.autosave ? { autosaveSeq: nextAutosaveSeq() } : {}),
          };
        }),
      updatePlayer,
      assignJerseyNumber,
      retireJerseyNumber,
      appointCoach,
      dismissCoach,
      withdrawCoach,
      upgradeFacility,
      executeInSeasonTrade,
      recordTradeInquiry,
      toggleDebugMode: () => setDebugMode((current) => !current),
      completeOffseason,
    }),
    [
      state,
      recordNarrativeArticle,
      debugMode,
      startNewGame,
      reseedNewGame,
      prepareOpeningWorld,
      worldBuild,
      chooseTeam,
      setDifficulty,
      takeNewJob,
      simulateNextGame,
      managedGameId,
      decideManagedMoment,
      endManagedGame,
      skip,
      cancelSkip,
      advanceYears,
      cancelAdvance,
      advanceReport,
      dismissAdvanceReport,
      openPostseasonScreen,
      playPostseason,
      saveOffseasonProgress,
      progressAtRisk,
      resumeFromTitle,
      saveCurrent,
      saveFailure,
      exportCurrent,
      writeAccess,
      readOnly,
      takeOverSaving,
      updatePlayer,
      assignJerseyNumber,
      retireJerseyNumber,
      appointCoach,
      dismissCoach,
      withdrawCoach,
      upgradeFacility,
      executeInSeasonTrade,
      recordTradeInquiry,
      completeOffseason,
      cancelWorldBuild,
    ],
  );

  // The selective hooks read the same value from a store, updated once it is committed.
  const stores = useMemo<GameStores>(
    () => ({ game: createStore<GameContextValue | null>(null), progress: progressStore }),
    [progressStore],
  );
  if (stores.game.get() === null) stores.game.set(value);
  useLayoutEffect(() => stores.game.set(value), [stores, value]);

  return (
    <GameStoresContext.Provider value={stores}>
      <GameContext.Provider value={value}>{children}</GameContext.Provider>
    </GameStoresContext.Provider>
  );
}

function useGameStores(): GameStores {
  const stores = useContext(GameStoresContext);
  if (!stores) throw new Error('Game hooks must be used inside GameProvider');
  return stores;
}

/**
 * The part of the game state `select` picks; the component re-renders only when that part
 * changes, not on every change of the game as with useGameState. The selector should return
 * a value from the state (or a primitive); one that builds a new object each time needs
 * `equal`.
 */
export function useGameSelector<S>(
  select: (game: GameContextValue) => S,
  equal?: (previous: S, next: S) => boolean,
): S {
  const { game } = useGameStores();
  const pick = useCallback(
    (value: GameContextValue | null) => select(value as GameContextValue),
    [select],
  );
  return useStoreSelector(game, pick, equal);
}

type GameActionKey = {
  [K in keyof GameContextValue]-?: GameContextValue[K] extends (...args: never[]) => unknown
    ? K
    : never;
}[keyof GameContextValue];
export type GameActions = Pick<GameContextValue, GameActionKey>;

/**
 * The game's actions (skip, selectPlayer, saveCurrent, ...), the same object for the life of
 * the game: a component that only acts never re-renders for the state. Each calls the
 * newest version of the action.
 */
export function useGameActions(): GameActions {
  const { game } = useGameStores();
  return useMemo(() => {
    const bound = new Map<PropertyKey, (...args: unknown[]) => unknown>();
    return new Proxy({} as GameActions, {
      get(_target, key) {
        let action = bound.get(key);
        if (!action) {
          action = (...args: unknown[]) => {
            const current = game.get() as unknown as Record<PropertyKey, unknown> | null;
            const fn = current?.[key];
            return typeof fn === 'function'
              ? (fn as (...a: unknown[]) => unknown)(...args)
              : undefined;
          };
          bound.set(key, action);
        }
        return action;
      },
    });
  }, [game]);
}

/** How far a month or season skip has got, while one runs (else null). */
export function useSkipProgress(): SkipProgress | null {
  return useStoreSelector(useGameStores().progress, selectSkipProgress);
}

/** How far おまかせ進行 has got, while it runs (else null). */
export function useAdvanceProgress(): AdvanceProgress | null {
  return useStoreSelector(useGameStores().progress, selectAdvanceProgress);
}

/** Whether a month or season skip is running (its saving included): a yes or no that
 * changes twice a skip, for components that wait for the end rather than show progress. */
export function useSkipRunning(): boolean {
  return useStoreSelector(useGameStores().progress, selectSkipRunning);
}

const selectSkipProgress = (progress: GameProgress) => progress.skip;
const selectSkipRunning = (progress: GameProgress) => progress.skip !== null;
const selectAdvanceProgress = (progress: GameProgress) => progress.advance;

export function useGameState(): GameContextValue {
  const value = useContext(GameContext);
  if (!value) throw new Error('useGameState must be used inside GameProvider');
  return value;
}

export function useOptionalGameState(): GameContextValue | null {
  return useContext(GameContext);
}
