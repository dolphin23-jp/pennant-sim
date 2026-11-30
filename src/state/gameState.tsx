import { type ArticleSnapshot, validSnapshot } from '../narrative/protocol';

import { resumeSeasonScreen } from './seasonProgress';
import type { NarrativeEvent } from '../narrative/types';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  recommendedLineup,
  calcStandings,
  INITIAL_TRUST,
  seasonExpectation,
  createFictionalLeagueHistory,
  generateSchedule,
  assignAllActiveRosters,
  initSettledWorld,
  registerExistingNames,
} from '../engine';
import type { Player, TeamKey, Teams } from '../engine';
import { DEFAULT_TEAM_TACTICS, type TeamTactics } from '../engine/tactics';
import { summarizeAutoYear, type AutoAdvanceYear } from './autoAdvanceReport';
import { mergeNotices } from './notices';
import type { OffseasonProgress } from './offseasonProgress';
import { applyPostseasonStep, openPostseason, type PostseasonStep } from './postseasonFlow';
import {
  createEmptyRotations,
  loadGame,
  saveGame,
  type GameSaveData,
  type Notice,
  type PitcherPlan,
} from './storage';
import {
  AUTO_ADVANCE_PHASES,
  advanceYearPhase,
  applyOffseasonCompletion,
  applySkip,
  autoSeasonDone,
  autoSeasonNextDate,
  expectationNotice,
  finishAutoSeason,
  initialState,
  nextAutosaveSeq,
  playAutoSeasonMonth,
  startAutoSeason,
  type AdvanceProgress,
  type AutoSeasonRun,
  type GameScreen,
  type RuntimeState,
} from './runtime';

export type { AdvanceProgress, GameScreen } from './runtime';

interface GameContextValue extends RuntimeState {
  recordNarrativeArticle(world: string, snapshot: ArticleSnapshot): void;
  isSeasonOver: boolean;
  debugMode: boolean;
  startNewGame(): void;
  chooseTeam(teamKey: TeamKey): void;
  simulateNextGame(): void;
  skip(mode: 'next' | 'week' | 'month' | 'season'): void;
  /** Hand whole years to the CPU (season, postseason, offseason), painting between parts. */
  advanceYears(years: number): Promise<void>;
  /** Stop a running advanceYears after the year in progress. */
  cancelAdvance(): void;
  advanceProgress: AdvanceProgress | null;
  /** What the last おまかせ進行 did, year by year, until it is dismissed. */
  advanceReport: AutoAdvanceYear[] | null;
  dismissAdvanceReport(): void;
  /** Go to the postseason screen; its bracket is saved from then on. */
  openPostseason(): void;
  /** Play on in the postseason (see PostseasonStep); every game is saved as it is played. */
  playPostseason(step: PostseasonStep): void;
  /** Keep the offseason's progress in the save (called after every step). */
  saveOffseasonProgress(progress: OffseasonProgress): void;
  /** Why leaving for the title could lose progress right now, or null when nothing would. */
  progressAtRisk: string | null;
  /** From the title, back to the screen it was opened from (or where a reload resumes). */
  resumeFromTitle(): void;
  saveCurrent(): Promise<boolean>;
  setScreen(screen: GameScreen): void;
  setViewTeam(teamKey: TeamKey): void;
  setLineup(lineup: Player[]): void;
  setPitcherPlan(plan: PitcherPlan): void;
  /** 作戦方針 for the user's club; saved at once, used from the next game. */
  setTactics(tactics: TeamTactics): void;
  selectPlayer(player: Player | null): void;
  selectGame(gameId: string | null): void;
  /** Follow or unfollow a player (推し選手). */
  toggleFavorite(playerId: string): void;
  dismissNotice(noticeId: string): void;
  clearNotices(): void;
  /** Swap in new rosters. `autosave` persists a deliberate change made on a season screen
   * (一軍・二軍, 練習方針); interim rosters (a postseason being played) leave it off. */
  replaceTeams(teams: Teams, options?: { autosave?: boolean }): void;
  /** Debug-only: overwrite one player wherever they sit in `teams`, keeping the currently
   * selected player in sync so an open detail modal reflects the edit immediately. */
  updatePlayer(player: Player): void;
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
function snapshotFromState(state: RuntimeState): GameSaveData | null {
  if (!state.teams) return null;
  return {
    worldId: state.worldId,
    narrativeArticles: state.narrativeArticles,
    teams: state.teams,
    playerTeam: state.playerTeam,
    viewTeam: state.viewTeam,
    season: state.season,
    rotN: state.rotN,
    lineup: state.lineup,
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
    ...(state.announcedPace ? { announcedPace: state.announcedPace } : {}),
    // October and the winter in progress, so a reload resumes them instead of replaying.
    ...(state.postseason ? { postseason: state.postseason } : {}),
    ...(state.offseason ? { offseason: state.offseason } : {}),
    uiVersion: 1,
  };
}
/**
 * Best-effort autosave: fire-and-forget, silently ignore failures. Updaters only bump
 * `autosaveSeq`; the provider's effect calls this once per committed state, so a replayed
 * updater (StrictMode) never persists twice and saves are issued in commit order. A failed
 * autosave leaves the explicit save button as the fallback; it must never surface as an
 * error to the player. Resolves whether the save reached storage.
 */
async function autosave(next: RuntimeState): Promise<boolean> {
  const snapshot = snapshotFromState(next);
  if (!snapshot) return true;
  try {
    return await saveGame(snapshot);
  } catch (error: unknown) {
    console.error('Autosave failed', error);
    return false;
  }
}

/** Resolves after the browser has had a chance to paint (progress text, a spinner), or
 * shortly anyway in a hidden tab, where animation frames stop. */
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

/** Whether a state still has what a played season was simulated from. */
const samePlayInputs = (current: RuntimeState, start: RuntimeState) =>
  current.season === start.season &&
  current.teams === start.teams &&
  current.rotN === start.rotN &&
  current.leagueAccumulated === start.leagueAccumulated &&
  current.playerTeam === start.playerTeam;

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<RuntimeState>(initialState);
  const [debugMode, setDebugMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(DEBUG_MODE_KEY) === '1';
  });

  useEffect(() => {
    window.localStorage.setItem(DEBUG_MODE_KEY, debugMode ? '1' : '0');
  }, [debugMode]);

  // Resolved once React has committed a state update, so advanceYears renders between
  // the parts of a year; `latest` is the committed state it can read back.
  const commitWaiter = useRef<(() => void) | null>(null);
  const latest = useRef<RuntimeState>(state);
  useEffect(() => {
    latest.current = state;
    commitWaiter.current?.();
    commitWaiter.current = null;
  }, [state]);

  // The last sequence number known to be in storage. Until a change reaches it, leaving
  // for the title (and loading a slot there) or closing the tab could lose it.
  const lastAutosaveSeq = useRef(0);
  const [savedSeq, setSavedSeq] = useState(0);
  useEffect(() => {
    if (state.autosaveSeq === lastAutosaveSeq.current) return;
    const seq = state.autosaveSeq;
    lastAutosaveSeq.current = seq;
    void autosave(state).then((saved) => {
      if (saved) setSavedSeq((current) => Math.max(current, seq));
    });
  }, [state]);
  const unsaved = state.teams !== null && state.autosaveSeq > savedSeq;
  useEffect(() => {
    if (!unsaved) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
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
        const lineup =
          saved.lineup.length || !saved.playerTeam
            ? saved.lineup
            : recommendedLineup(saved.teams[saved.playerTeam]);
        setState({
          ...initialState,
          ...saved,
          worldId: saved.worldId ?? crypto.randomUUID(),
          narrativeArticles: saved.narrativeArticles ?? {},
          narrativeEvents: saved.narrativeEvents ?? {},
          overseasPlayers: saved.overseasPlayers ?? [],
          honorHistory: saved.honorHistory ?? [],
          allStarHistory: saved.allStarHistory ?? [],
          recentPlayLogs: saved.recentPlayLogs ?? {},
          favorites: saved.favorites ?? [],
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

  const startNewGame = useCallback(() => {
    // Rosters after twenty silent offseasons, so the first decades play at the same talent
    // level as the rest of the world's history (see initSettledTeams).
    const world = initSettledWorld();
    setState({
      ...initialState,
      worldId: crypto.randomUUID(),
      loading: false,
      screen: 'teamSelect',
      teams: world.teams,
      overseasPlayers: world.overseas,
    });
  }, []);

  const chooseTeam = useCallback((teamKey: TeamKey) => {
    setState((current) => {
      const world = current.teams
        ? { teams: current.teams, overseas: current.overseasPlayers }
        : initSettledWorld();
      const initialTeams = world.teams;
      // A fixed literal seed here would give every new game the same 20-year fictional
      // history (same legends, same past champions); draw a fresh one per new game instead.
      const history = createFictionalLeagueHistory(initialTeams, {
        endYear: 2025,
        seasons: 20,
        seed: Math.floor(Date.now() % 2 ** 31),
        legendsPerTeam: 2,
      });
      registerExistingNames(history.teams);
      const openingTeams = assignAllActiveRosters(history.teams);
      const openingExpectation = seasonExpectation(openingTeams, teamKey, 2026);
      const schedule = generateSchedule(2026);
      const rotations = createEmptyRotations();
      // Opening day starts unplayed: the first advance plays it whole, like any other day.
      return {
        ...initialState,
        loading: false,
        screen: 'season',
        teams: openingTeams,
        playerTeam: teamKey,
        viewTeam: teamKey,
        lineup: recommendedLineup(openingTeams[teamKey]),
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
        manager: { trust: INITIAL_TRUST, expectation: openingExpectation, history: [] },
        notices: [
          expectationNotice(openingExpectation, teamKey, INITIAL_TRUST),
          {
            id: `system:2026:start:${teamKey}`,
            kind: 'system',
            title: `${history.teams[teamKey].ab}で新規開始`,
            body: '新しいペナントレースが開幕しました。',
            tone: 'good',
            date: '2026年開幕',
            teamKey,
          },
        ],
      };
    });
  }, []);

  // The next game goes through the same path as a skip: it plays whatever of the league
  // comes before the user's game, the game itself, and the rest of that day, so a single
  // game and a week always leave the league on the same day boundary.
  const simulateNextGame = useCallback(() => {
    setState((current) => applySkip(current, 'next'));
  }, []);

  const skip = useCallback((mode: 'next' | 'week' | 'month' | 'season') => {
    setState((current) => applySkip(current, mode));
  }, []);

  const saveCurrent = useCallback(async () => {
    const snapshot = snapshotFromState(state);
    return snapshot ? saveGame(snapshot) : false;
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
      const teams = Object.fromEntries(
        Object.entries(current.teams).map(([teamKey, team]) => [
          teamKey,
          { ...team, fielders: team.fielders.map(replace), pitchers: team.pitchers.map(replace) },
        ]),
      ) as Teams;
      // Retired and overseas players can be edited too (their records stay in the save).
      const retiredPlayers = current.retiredPlayers.map(replace);
      const overseasPlayers = current.overseasPlayers.map(replace);
      if (!found) return current;
      return {
        ...current,
        teams,
        retiredPlayers,
        overseasPlayers,
        selectedPlayer:
          current.selectedPlayer?.id === updated.id ? updated : current.selectedPlayer,
        // A debug edit is a change like any other, so it reaches the save on its own.
        autosaveSeq: nextAutosaveSeq(),
      };
    });
  }, []);

  const completeOffseason = useCallback(
    (
      teams: Teams,
      developmentNotices: Notice[] = [],
      events: NarrativeEvent[] = [],
      retired: Player[] = [],
      overseas?: Player[],
    ) => {
      setState((current) =>
        applyOffseasonCompletion(current, teams, developmentNotices, events, retired, overseas),
      );
    },
    [],
  );

  const openPostseasonScreen = useCallback(() => {
    setState((current) => openPostseason(current));
  }, []);

  const playPostseason = useCallback((step: PostseasonStep) => {
    setState((current) => applyPostseasonStep(current, step));
  }, []);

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

  const [advanceProgress, setAdvanceProgress] = useState<AdvanceProgress | null>(null);
  const [advanceReport, setAdvanceReport] = useState<AutoAdvanceYear[] | null>(null);
  const advanceRunning = useRef(false);
  const advanceCancelled = useRef(false);
  const advanceYears = useCallback(async (years: number) => {
    if (advanceRunning.current) return;
    advanceRunning.current = true;
    advanceCancelled.current = false;
    let failed = false;
    setAdvanceReport(null);
    setAdvanceProgress({ done: 0, total: years });
    const report: AutoAdvanceYear[] = [];
    try {
      // 「この年で止める」 lets the year in progress finish; an error stops at once.
      for (let done = 0; done < years && !advanceCancelled.current; done += 1) {
        const year = latest.current.season.year;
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
                if (season && samePlayInputs(current, season.start))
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
        const summary =
          closed && afterPostseason
            ? summarizeAutoYear(afterPostseason, latest.current, year)
            : null;
        if (summary) report.push(summary);
        if (!closed) break;
        setAdvanceProgress({ done: done + 1, total: years });
      }
    } finally {
      advanceRunning.current = false;
      setAdvanceProgress(null);
      setAdvanceReport(report.length ? report : null);
    }
  }, []);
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

  const progressAtRisk = advanceProgress
    ? 'おまかせ進行の途中です。いま進めている年はまだ保存されていません。'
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
      chooseTeam,
      simulateNextGame,
      skip,
      advanceYears,
      cancelAdvance,
      advanceProgress,
      advanceReport,
      dismissAdvanceReport,
      openPostseason: openPostseasonScreen,
      playPostseason,
      saveOffseasonProgress,
      progressAtRisk,
      resumeFromTitle,
      saveCurrent,
      setScreen: (screen) =>
        setState((current) => {
          if (screen === 'welcome' && current.screen !== 'welcome')
            titleReturn.current = current.screen;
          return { ...current, screen };
        }),
      setViewTeam: (viewTeam) => setState((current) => ({ ...current, viewTeam })),
      // A saved lineup or staff plan reaches the save at once, not only after the next game.
      setLineup: (lineup) =>
        setState((current) => ({ ...current, lineup, autosaveSeq: nextAutosaveSeq() })),
      setPitcherPlan: (pitcherPlan) =>
        setState((current) => ({ ...current, pitcherPlan, autosaveSeq: nextAutosaveSeq() })),
      setTactics: (tactics) =>
        setState((current) => ({ ...current, tactics, autosaveSeq: nextAutosaveSeq() })),
      selectPlayer: (selectedPlayer) => setState((current) => ({ ...current, selectedPlayer })),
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
        setState((current) => ({
          ...current,
          teams,
          ...(options?.autosave ? { autosaveSeq: nextAutosaveSeq() } : {}),
        })),
      updatePlayer,
      toggleDebugMode: () => setDebugMode((current) => !current),
      completeOffseason,
    }),
    [
      state,
      recordNarrativeArticle,
      debugMode,
      startNewGame,
      chooseTeam,
      simulateNextGame,
      skip,
      advanceYears,
      cancelAdvance,
      advanceProgress,
      advanceReport,
      dismissAdvanceReport,
      openPostseasonScreen,
      playPostseason,
      saveOffseasonProgress,
      progressAtRisk,
      resumeFromTitle,
      saveCurrent,
      updatePlayer,
      completeOffseason,
    ],
  );

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGameState(): GameContextValue {
  const value = useContext(GameContext);
  if (!value) throw new Error('useGameState must be used inside GameProvider');
  return value;
}
