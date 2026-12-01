import { useCallback, useEffect, useMemo, useState } from 'react';

import { OffseasonScreen } from './components/screens/OffseasonScreen';
import {
  OffseasonWorkspaceContext,
  PublishOffseasonWorkspaceContext,
  type OffseasonWorkspace,
} from './components/screens/offseason/offseasonWorkspace';
import { PostseasonScreen } from './components/screens/PostseasonScreen';
import { SeasonScreen } from './components/screens/SeasonScreen';
import { TeamSelectScreen } from './components/screens/TeamSelectScreen';
import { TitleScreen } from './components/screens/TitleScreen';
import { ConfirmProvider } from './components/ConfirmDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveGameViewer } from './components/live/LiveGameViewer';
import { LiveGameIdContext, OpenLiveViewerContext } from './components/live/liveViewerContext';
import { NewspaperFrontModal } from './components/newspaper/NewspaperFront';
import { OpenNewspaperContext } from './components/newspaper/newspaperContext';
import { OpenSettingsContext } from './components/settingsSheetContext';
import { PageShell, SettingsButton } from './components/ui';
import { GameDetailModal } from './components/widgets/GameDetailModal';
import { PlayerDetailModal } from './components/widgets/PlayerDetailModal';
import { SettingsSheet } from './components/widgets/SettingsSheet';
import { AutoAdvanceReport } from './components/widgets/AutoAdvanceReport';
import type { NarrativeArticle } from './narrative/types';
import { GameProvider, useGameState } from './state/gameState';
import { recordedBoxScore } from './state/postseasonFlow';
import { SettingsProvider } from './state/settings';

/** The picture behind the season screens: spring through May, night games after, and the
 * scoreboard once the regular season is over. */
function sceneFor(
  screen: string,
  schedule: Array<{ date: string; played: boolean }>,
): 'spring' | 'night' | 'winter' | null {
  if (screen === 'postseason' || screen === 'offseason') return 'winter';
  if (screen !== 'season') return null;
  const next = schedule.find((game) => !game.played);
  if (!next) return 'winter';
  return Number(next.date.slice(5, 7)) <= 5 ? 'spring' : 'night';
}

function GameRouter() {
  const game = useGameState();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const [liveGameId, setLiveGameId] = useState<string | null>(null);
  const [frontPage, setFrontPage] = useState<NarrativeArticle | null>(null);
  const closeFrontPage = useCallback(() => setFrontPage(null), []);
  const [offseasonWorkspace, setOffseasonWorkspace] = useState<OffseasonWorkspace | null>(null);
  const scene = sceneFor(game.screen, game.season.schedule);
  useEffect(() => {
    if (scene) document.documentElement.dataset.scene = scene;
    else delete document.documentElement.dataset.scene;
  }, [scene]);
  const liveLog = liveGameId ? game.recentPlayLogs[liveGameId] : null;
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
      <OpenLiveViewerContext.Provider value={setLiveGameId}>
        <OpenNewspaperContext.Provider value={setFrontPage}>
          {game.screen !== 'season' && <SettingsButton onClick={() => setSettingsOpen(true)} />}
          {settingsOpen && (
            <SettingsSheet
              debugMode={game.debugMode}
              onToggleDebugMode={game.toggleDebugMode}
              hasActiveGame={Boolean(game.teams && game.playerTeam)}
              onSaveCurrent={game.saveCurrent}
              onActiveSlotCleared={() => {
                game.startNewGame();
                setSettingsOpen(false);
              }}
              onClose={() => setSettingsOpen(false)}
            />
          )}
          <PublishOffseasonWorkspaceContext.Provider value={setOffseasonWorkspace}>
            <OffseasonWorkspaceContext.Provider value={workspace}>
              {/* The screens keep a watched game's result to themselves until the viewer closes. */}
              <LiveGameIdContext.Provider value={liveLog?.gameId ?? null}>
                {screen}
              </LiveGameIdContext.Provider>
            </OffseasonWorkspaceContext.Provider>
          </PublishOffseasonWorkspaceContext.Provider>
          <GameDetailModal
            box={selectedGameBox}
            playLog={game.selectedGameId ? game.recentPlayLogs[game.selectedGameId] : null}
            yielding={resolvedPlayer !== null}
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
            careerAccumulated={ownTotals ? game.careerAccumulated : game.leagueCareerAccumulated}
            yearlyStats={game.yearlyStats}
            awardHistory={game.awardHistory}
            honorHistory={game.honorHistory}
            achievementHistory={game.achievementHistory}
            roster={modalRoster}
            onSelect={game.selectPlayer}
            onClose={() => game.selectPlayer(null)}
            debugMode={game.debugMode}
            onUpdatePlayer={
              workspace
                ? (updated) => {
                    workspace.updatePlayer(updated);
                    game.selectPlayer(updated);
                  }
                : game.updatePlayer
            }
            isOwnTeam={isPlayerTeam}
            isFavorite={Boolean(resolvedPlayer && game.favorites.includes(resolvedPlayer.id))}
            onToggleFavorite={game.toggleFavorite}
          />
          {liveLog && (
            <LiveGameViewer
              key={liveLog.gameId}
              log={liveLog}
              ownTeam={game.playerTeam}
              players={livePlayers}
              onClose={() => setLiveGameId(null)}
            />
          )}
          {game.advanceReport && (
            <AutoAdvanceReport
              years={game.advanceReport}
              onClose={game.dismissAdvanceReport}
              suspended={Boolean(frontPage) || settingsOpen}
            />
          )}
          {frontPage && <NewspaperFrontModal article={frontPage} onClose={closeFrontPage} />}
        </OpenNewspaperContext.Provider>
      </OpenLiveViewerContext.Provider>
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
