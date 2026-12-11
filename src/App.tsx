import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  OffseasonWorkspaceContext,
  PublishOffseasonWorkspaceContext,
  type OffseasonWorkspace,
} from './components/screens/offseason/offseasonWorkspace';
import { TitleScreen } from './components/screens/TitleScreen';
import { ConfirmProvider } from './components/ConfirmDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import { focusGameBar, focusScreenStartWhenReady, GAME_BAR_ID } from './components/focusFallback';
import { LiveGameIdContext, OpenLiveViewerContext } from './components/live/liveViewerContext';
import { OpenNewspaperContext } from './components/newspaper/newspaperContext';
import { OpenGlossaryContext } from './components/glossaryContext';
import { OpenSettingsContext } from './components/settingsSheetContext';
import { PageShell, SettingsButton } from './components/ui';
import { BackToTop } from './components/widgets/BackToTop';
import { useInauguration } from './components/widgets/inauguration';
import { SaveStatusBanner } from './components/widgets/SaveStatusBanner';
import { TouchTitleTips } from './components/widgets/TouchTitleTips';
import { lazyNamed, whenIdle } from './lazyLoad';
import { CENTRAL, PACIFIC } from './data';
import { pennantRace, type AchievementEvent, type StandingRecord, type TeamKey } from './engine';
import type { NarrativeArticle } from './narrative/types';
import { GameProvider, useAdvanceProgress, useGameState, useSkipRunning } from './state/gameState';
import { difficultyChangeConfirmation } from './state/difficultyChange';
import { isHeadlineAchievement } from './state/milestoneSpotlight';
import { guideActions, setGuideWorld } from './state/onboarding';
import { recordedBoxScore } from './state/postseasonFlow';
import { SettingsProvider } from './state/settings';

// Every screen but the title, and every dialog, is its own chunk: the title paints without
// them, and they are preloaded once it has (see GameRouter), so a screen rarely waits.
const SeasonScreen = lazyNamed(() => import('./components/screens/SeasonScreen'), 'SeasonScreen');
const TeamSelectScreen = lazyNamed(
  () => import('./components/screens/TeamSelectScreen'),
  'TeamSelectScreen',
);
const PostseasonScreen = lazyNamed(
  () => import('./components/screens/PostseasonScreen'),
  'PostseasonScreen',
);
const OffseasonScreen = lazyNamed(
  () => import('./components/screens/OffseasonScreen'),
  'OffseasonScreen',
);
const GameDetailModal = lazyNamed(
  () => import('./components/widgets/GameDetailModal'),
  'GameDetailModal',
);
const PlayerDetailModal = lazyNamed(
  () => import('./components/widgets/PlayerDetailModal'),
  'PlayerDetailModal',
);
const LiveGameViewer = lazyNamed(
  () => import('./components/live/LiveGameViewer'),
  'LiveGameViewer',
);
const SettingsSheet = lazyNamed(
  () => import('./components/widgets/SettingsSheet'),
  'SettingsSheet',
);
const GlossarySheet = lazyNamed(
  () => import('./components/widgets/GlossarySheet'),
  'GlossarySheet',
);
const JobOffersModal = lazyNamed(
  () => import('./components/widgets/JobOffersModal'),
  'JobOffersModal',
);
const PennantClinchModal = lazyNamed(
  () => import('./components/screens/season/PennantClinchModal'),
  'PennantClinchModal',
);
const MilestoneSpotlightModal = lazyNamed(
  () => import('./components/widgets/MilestoneSpotlightModal'),
  'MilestoneSpotlightModal',
);
const AutoAdvanceReport = lazyNamed(
  () => import('./components/widgets/AutoAdvanceReport'),
  'AutoAdvanceReport',
);
const NewspaperFrontModal = lazyNamed(
  () => import('./components/newspaper/NewspaperFront'),
  'NewspaperFrontModal',
);
const InaugurationCeremony = lazyNamed(
  () => import('./components/widgets/InaugurationCeremony'),
  'InaugurationCeremony',
);
// The screen a returning player most likely opens next goes first.
const PRELOAD_ORDER = [
  SeasonScreen,
  PlayerDetailModal,
  GameDetailModal,
  LiveGameViewer,
  SettingsSheet,
  GlossarySheet,
  TeamSelectScreen,
  InaugurationCeremony,
  PostseasonScreen,
  OffseasonScreen,
  NewspaperFrontModal,
  PennantClinchModal,
  JobOffersModal,
  MilestoneSpotlightModal,
  AutoAdvanceReport,
];

/** Shown in place of a screen while its chunk loads (rarely seen: they are preloaded). */
function ScreenLoading() {
  return (
    <PageShell ariaLabel="読み込み中">
      <div className="screen-loading" role="status" aria-live="polite">
        画面を読み込んでいます…
      </div>
    </PageShell>
  );
}

/** The picture behind the season screens: spring camp before Opening Day, spring through
 * May, interleague clash in June, summer/autumn night games, and winter once over. */
function sceneFor(
  screen: string,
  schedule: Array<{ date: string; played: boolean; isInterleague?: boolean }>,
): 'camp' | 'spring' | 'interleague' | 'night' | 'autumn' | 'winter' | null {
  if (screen === 'postseason' || screen === 'offseason') return 'winter';
  if (screen !== 'season') return null;
  const next = schedule.find((game) => !game.played);
  if (!next) return 'winter';
  if (schedule.every((game) => !game.played)) return 'camp';
  if (next.isInterleague) return 'interleague';
  const month = Number(next.date.slice(5, 7));
  // Spring days until May, summer nights, and from September the pennant race under an
  // autumn sky.
  return month <= 5 ? 'spring' : month >= 9 ? 'autumn' : 'night';
}

function GameRouter() {
  const game = useGameState();
  // 8a: the first-season guide follows the save in play (a new game starts it afresh).
  useEffect(() => {
    setGuideWorld(game.playerTeam ? game.worldId : null);
  }, [game.playerTeam, game.worldId]);
  const advanceProgress = useAdvanceProgress();
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** The 用語集, open at a term (or '' at the top); null while closed. */
  const [glossaryTerm, setGlossaryTerm] = useState<string | null>(null);
  const openGlossary = useCallback((termId?: string) => setGlossaryTerm(termId ?? ''), []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const [liveGameId, setLiveGameId] = useState<string | null>(null);
  const [frontPage, setFrontPage] = useState<NarrativeArticle | null>(null);
  const closeFrontPage = useCallback(() => setFrontPage(null), []);
  const [offseasonWorkspace, setOffseasonWorkspace] = useState<OffseasonWorkspace | null>(null);
  const [pennantClinch, setPennantClinch] = useState<{
    team: TeamKey;
    year: number;
    record: StandingRecord;
  } | null>(null);
  const [milestoneSpotlight, setMilestoneSpotlight] = useState<{
    event: AchievementEvent;
    extraCount: number;
  } | null>(null);
  // K1: a new game opens on the new manager's press conference, once per world.
  const inauguration = useInauguration(game);
  const pennantRef = useRef<{ key: string; clinched: boolean } | null>(null);
  const seenAchievementsRef = useRef<{ worldId: string; ids: Set<string> } | null>(null);

  // The season screen at once (a returning player resumes there, while the save loads);
  // the rest once the first screen has painted and the browser is idle.
  useEffect(() => {
    SeasonScreen.preload();
    return whenIdle(() => PRELOAD_ORDER.forEach((component) => component.preload()));
  }, []);

  // 8c: a screen changed under the focused element (a club chosen, a new game started, the
  // season over): its heading takes focus, not the top of the page.
  // The save's loading shell counts as a screen of its own: it gives way to the season.
  const screenKey = `${game.screen}:${game.loading ? 'loading' : 'ready'}`;
  const shownScreen = useRef(screenKey);
  useEffect(() => {
    if (shownScreen.current === screenKey) return;
    shownScreen.current = screenKey;
    return focusScreenStartWhenReady();
  }, [screenKey]);

  const scene = sceneFor(game.screen, game.season.schedule);
  useEffect(() => {
    if (scene) document.documentElement.dataset.scene = scene;
    else delete document.documentElement.dataset.scene;
  }, [scene]);
  const liveLog = liveGameId ? game.recentPlayLogs[liveGameId] : null;

  // 7.3: a month or season skip shows no celebration until it has finished (saving
  // included); what it brought is shown then, together.
  const skipRunning = useSkipRunning();

  // Detect fresh league pennant clinches after any live game viewer closes, never on load or multi-year skip.
  useEffect(() => {
    if (game.loading || !game.teams || !game.playerTeam || liveLog || skipRunning) return;
    if (game.screen !== 'season' || !game.season.schedule.length) return;
    const team = game.playerTeam;
    const key = `${game.worldId}:${game.season.year}:${team}`;
    const league = (CENTRAL as readonly TeamKey[]).includes(team) ? CENTRAL : PACIFIC;
    const clinched = Boolean(pennantRace(game.season.schedule, league)[team]?.clinchedPennant);
    if (!pennantRef.current || pennantRef.current.key !== key) {
      pennantRef.current = { key, clinched };
      return;
    }
    const wasClinched = pennantRef.current.clinched;
    pennantRef.current.clinched = clinched;
    // おまかせ進行 reports the year itself: no celebration while it runs or after it.
    if (!wasClinched && clinched && !game.advanceReport && !advanceProgress) {
      setPennantClinch({
        team,
        year: game.season.year,
        record: { ...game.standings[team] },
      });
    }
  }, [
    game.loading,
    game.teams,
    game.playerTeam,
    game.worldId,
    game.season.year,
    game.season.schedule,
    game.standings,
    game.screen,
    game.advanceReport,
    liveLog,
    advanceProgress,
    skipRunning,
  ]);

  // Detect fresh major feats & milestones on the user's club after any live game viewer closes.
  // During a skip the feats stay unseen, so its end shows the best of them (and the count of
  // the rest) at once.
  useEffect(() => {
    if (game.loading || !game.teams || !game.playerTeam || liveLog || skipRunning) return;
    const currentIds = game.achievementHistory.map((entry) => entry.id);
    if (!seenAchievementsRef.current || seenAchievementsRef.current.worldId !== game.worldId) {
      seenAchievementsRef.current = { worldId: game.worldId, ids: new Set(currentIds) };
      return;
    }
    const seen = seenAchievementsRef.current.ids;
    const fresh = game.achievementHistory.filter((entry) => !seen.has(entry.id));
    if (!fresh.length) return;
    for (const entry of fresh) seen.add(entry.id);
    // おまかせ進行's report lists the year's feats; no spotlight while it runs or after it.
    if (game.advanceReport || advanceProgress) return;
    const ownHeadlines = fresh.filter(
      (entry) =>
        entry.teamKey === game.playerTeam &&
        entry.year === game.season.year &&
        isHeadlineAchievement(entry),
    );
    if (ownHeadlines.length > 0) {
      // Prioritize rare game feats first, then records, then milestones.
      const rankKind = (entry: AchievementEvent) =>
        entry.kind === 'feat'
          ? 3
          : entry.kind === 'careerRecord'
            ? 2
            : entry.kind === 'seasonRecord'
              ? 1
              : 0;
      const sorted = [...ownHeadlines].sort(
        (first, second) => rankKind(second) - rankKind(first) || second.value - first.value,
      );
      setMilestoneSpotlight({
        event: sorted[0]!,
        extraCount: Math.max(0, sorted.length - 1),
      });
    }
  }, [
    game.loading,
    game.teams,
    game.playerTeam,
    game.worldId,
    game.season.year,
    game.achievementHistory,
    game.advanceReport,
    liveLog,
    advanceProgress,
    skipRunning,
  ]);
  const livePlayers = useMemo(() => {
    if (!liveLog) return undefined;
    const everyone = [
      ...Object.values(game.teams ?? {}).flatMap((team) => [...team.fielders, ...team.pitchers]),
      ...game.retiredPlayers,
      ...game.overseasPlayers,
    ];
    return new Map(everyone.map((player) => [player.id, player]));
  }, [liveLog, game.teams, game.retiredPlayers, game.overseasPlayers]);
  if (game.loading) {
    return (
      <PageShell ariaLabel="セーブデータ読込中">
        <div
          role="status"
          aria-live="polite"
          style={{
            minHeight: '80vh',
            display: 'grid',
            placeItems: 'center',
            color: 'var(--color-text-muted)',
          }}
        >
          セーブデータを読み込んでいます…
        </div>
      </PageShell>
    );
  }

  let screen = <TitleScreen />;
  if (game.screen === 'teamSelect') screen = <TeamSelectScreen />;
  if (game.screen === 'season') screen = <SeasonScreen />;
  if (game.screen === 'postseason') screen = <PostseasonScreen />;
  if (game.screen === 'offseason') screen = <OffseasonScreen />;

  // While the offseason is open its own rosters and markets are the current ones: a player
  // traded in this winter is the user's, and edits go to the offseason's copy.
  const workspace = game.screen === 'offseason' ? offseasonWorkspace : null;
  const rosters = workspace?.teams ?? game.teams;
  const selectedId = game.selectedPlayer?.id;
  const selectedTeam =
    selectedId && rosters
      ? Object.values(rosters).find((team) =>
          [...team.fielders, ...team.pitchers].some((candidate) => candidate.id === selectedId),
        )
      : null;
  const selectedMarket =
    !selectedTeam && selectedId
      ? workspace?.markets.find((market) => market.some((player) => player.id === selectedId))
      : undefined;
  const modalRoster = selectedTeam
    ? [...selectedTeam.fielders, ...selectedTeam.pitchers]
    : [...(selectedMarket ?? [])];
  // Always display the freshest Player object from the active roster/market/archive so no
  // caller (e.g. a cached lineup snapshot) can show or overwrite stale contract/edit state.
  const resolvedPlayer = selectedId
    ? (modalRoster.find((candidate) => candidate.id === selectedId) ??
      [
        ...(workspace?.retired ?? []),
        ...(workspace?.overseas ?? []),
        ...game.retiredPlayers,
        ...game.overseasPlayers,
      ].find((candidate) => candidate.id === selectedId) ??
      game.selectedPlayer)
    : null;
  const isPlayerTeam = Boolean(
    selectedTeam?.key === game.playerTeam ||
    (workspace?.ownDraftIds?.has(selectedId ?? '') ?? false),
  );
  // The club's own season totals leave out whoever joined it this winter; the league's
  // cover everyone.
  const ownTotals = selectedTeam?.key === game.playerTeam && !workspace;
  // A postseason game being played is in the bracket until the championship files it.
  const selectedGameBox = game.selectedGameId
    ? (recordedBoxScore(game, game.selectedGameId) ??
      game.gameSummaries[game.selectedGameId] ??
      null)
    : null;
  const selectBoxScorePlayer = (playerId: string) => {
    const player =
      Object.values(rosters ?? {})
        .flatMap((team) => [...team.fielders, ...team.pitchers])
        .find((candidate) => candidate.id === playerId) ??
      [
        ...(workspace?.retired ?? []),
        ...(workspace?.overseas ?? []),
        ...game.retiredPlayers,
        ...game.overseasPlayers,
        ...(workspace?.markets.flat() ?? []),
      ].find((candidate) => candidate.id === playerId) ??
      null;
    if (player) game.selectPlayer(player);
  };

  return (
    <OpenSettingsContext.Provider value={openSettings}>
      <OpenGlossaryContext.Provider value={openGlossary}>
        <OpenLiveViewerContext.Provider value={setLiveGameId}>
          <OpenNewspaperContext.Provider value={setFrontPage}>
            {(game.screen === 'season' || game.screen === 'postseason') && (
              // 8c: the game bar is at the bottom of the screen and the end of the page; the
              // first Tab offers a way straight there.
              <a
                href={`#${GAME_BAR_ID}`}
                className="skip-link"
                onClick={(event) => {
                  if (focusGameBar()) event.preventDefault();
                }}
              >
                試合の進行へ移動
              </a>
            )}
            {game.screen !== 'season' && <SettingsButton onClick={() => setSettingsOpen(true)} />}
            {(game.screen === 'season' ||
              game.screen === 'postseason' ||
              game.screen === 'offseason') && <BackToTop />}
            <Suspense fallback={null}>
              {settingsOpen && (
                <SettingsSheet
                  debugMode={game.debugMode}
                  onToggleDebugMode={game.toggleDebugMode}
                  hasActiveGame={Boolean(game.teams && game.playerTeam)}
                  difficulty={game.manager.difficulty}
                  onChangeDifficulty={game.setDifficulty}
                  describeDifficultyChange={(next) => difficultyChangeConfirmation(game, next)}
                  worldSeed={game.worldSeed}
                  onSaveCurrent={game.saveCurrent}
                  unsavedProgress={game.progressAtRisk}
                  onActiveSlotCleared={() => {
                    game.startNewGame();
                    setSettingsOpen(false);
                  }}
                  onClose={() => setSettingsOpen(false)}
                />
              )}
              {glossaryTerm !== null && (
                <GlossarySheet
                  initialTermId={glossaryTerm || undefined}
                  onShowGuide={
                    game.screen === 'season'
                      ? () => {
                          guideActions.restart();
                        }
                      : undefined
                  }
                  onClose={() => setGlossaryTerm(null)}
                />
              )}
            </Suspense>
            <TouchTitleTips />
            <PublishOffseasonWorkspaceContext.Provider value={setOffseasonWorkspace}>
              <OffseasonWorkspaceContext.Provider value={workspace}>
                <SaveStatusBanner />
                {/* The screens keep a watched game's result to themselves until the viewer closes. */}
                <LiveGameIdContext.Provider value={liveLog?.gameId ?? null}>
                  <Suspense fallback={<ScreenLoading />}>{screen}</Suspense>
                </LiveGameIdContext.Provider>
              </OffseasonWorkspaceContext.Provider>
            </PublishOffseasonWorkspaceContext.Provider>
            <Suspense fallback={null}>
              <GameDetailModal
                box={selectedGameBox}
                playLog={game.selectedGameId ? game.recentPlayLogs[game.selectedGameId] : null}
                onSelectPlayer={selectBoxScorePlayer}
                onClose={() => game.selectGame(null)}
                onWatchLive={
                  game.selectedGameId && game.recentPlayLogs[game.selectedGameId]
                    ? () => {
                        setLiveGameId(game.selectedGameId);
                        game.selectGame(null);
                      }
                    : undefined
                }
              />
              <PlayerDetailModal
                player={resolvedPlayer}
                accumulated={ownTotals ? game.accumulated : game.leagueAccumulated}
                careerAccumulated={
                  ownTotals ? game.careerAccumulated : game.leagueCareerAccumulated
                }
                initialTab={game.selectedPlayerTab ?? undefined}
                roster={modalRoster}
                onSelect={game.selectPlayer}
                onClose={() => game.selectPlayer(null)}
                onUpdatePlayer={
                  workspace
                    ? (updated) => {
                        workspace.updatePlayer(updated);
                        game.selectPlayer(updated);
                      }
                    : game.updatePlayer
                }
                isOwnTeam={isPlayerTeam}
                onToggleFavorite={game.toggleFavorite}
                scouting={
                  resolvedPlayer ? (workspace?.scoutingFor?.(resolvedPlayer) ?? null) : null
                }
              />
              {liveLog && (
                <LiveGameViewer
                  key={liveLog.gameId}
                  log={liveLog}
                  // Another club's game or the All-Star game (8a, watched as a spectator) has no side
                  // to take.
                  ownTeam={
                    game.playerTeam &&
                    !liveLog.teamLabels &&
                    (liveLog.homeKey === game.playerTeam || liveLog.awayKey === game.playerTeam)
                      ? game.playerTeam
                      : null
                  }
                  players={livePlayers}
                  managed={game.managedGameId === liveLog.gameId}
                  onDecide={(index, choice) =>
                    game.decideManagedMoment(liveLog.gameId, index, choice)
                  }
                  onClose={() => {
                    // The game stands as it was played once its viewer closes.
                    if (game.managedGameId === liveLog.gameId) game.endManagedGame();
                    setLiveGameId(null);
                  }}
                />
              )}
              {/* A dismissed manager picks the next club; おまかせ's report is read first. */}
              {game.manager.dismissal &&
                game.teams &&
                !advanceProgress &&
                !game.advanceReport &&
                game.screen !== 'welcome' &&
                game.screen !== 'teamSelect' && (
                  <JobOffersModal
                    dismissal={game.manager.dismissal}
                    teams={game.teams}
                    standings={game.standings}
                    trust={game.manager.trust}
                    onTake={game.takeNewJob}
                    onGoToTitle={() => game.setScreen('welcome')}
                  />
                )}
              {pennantClinch && (
                <PennantClinchModal
                  key={`pennant-${pennantClinch.year}-${pennantClinch.team}`}
                  team={pennantClinch.team}
                  year={pennantClinch.year}
                  record={pennantClinch.record}
                  suspended={Boolean(
                    resolvedPlayer || selectedGameBox || frontPage || settingsOpen,
                  )}
                  onClose={() => setPennantClinch(null)}
                />
              )}
              {milestoneSpotlight && !pennantClinch && (
                <MilestoneSpotlightModal
                  key={milestoneSpotlight.event.id}
                  event={milestoneSpotlight.event}
                  extraCount={milestoneSpotlight.extraCount}
                  suspended={Boolean(
                    resolvedPlayer || selectedGameBox || frontPage || settingsOpen,
                  )}
                  onOpenPlayer={selectBoxScorePlayer}
                  onClose={() => setMilestoneSpotlight(null)}
                />
              )}
              {game.advanceReport && (
                <AutoAdvanceReport
                  years={game.advanceReport}
                  onClose={game.dismissAdvanceReport}
                  suspended={Boolean(frontPage) || settingsOpen || glossaryTerm !== null}
                />
              )}
              {frontPage && <NewspaperFrontModal article={frontPage} onClose={closeFrontPage} />}
              {inauguration.team && game.screen === 'season' && (
                <InaugurationCeremony
                  team={inauguration.team}
                  year={game.season.year}
                  goal={game.manager.expectation?.label ?? null}
                  onClose={inauguration.close}
                />
              )}
            </Suspense>
          </OpenNewspaperContext.Provider>
        </OpenLiveViewerContext.Provider>
      </OpenGlossaryContext.Provider>
    </OpenSettingsContext.Provider>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <SettingsProvider>
        <ConfirmProvider>
          <GameProvider>
            <GameRouter />
          </GameProvider>
        </ConfirmProvider>
      </SettingsProvider>
    </ErrorBoundary>
  );
}

export default App;
