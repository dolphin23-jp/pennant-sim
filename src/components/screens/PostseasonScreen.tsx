import { useMemo, useState } from 'react';

import { CENTRAL, PACIFIC } from '../../data';
import {
  postseasonBoxScores,
  postseasonNarrativeEvents,
  postseasonRunnerUp,
  runPostseason as runPostseasonSeries,
  selectSeasonTitles,
} from '../../engine';
import type {
  GameBoxScore,
  Player,
  PostseasonResults,
  StandingRecord,
  TeamKey,
} from '../../engine';
import { useGameState } from '../../state/gameState';
import { championLead, ownPostseasonFate } from '../../state/postseasonView';
import { useBusyAction } from '../useBusyAction';
import { AutoAdvancePanel } from '../widgets/AutoAdvancePanel';
import { GameDetailModal } from '../widgets/GameDetailModal';
import { Button, PageShell } from '../ui';
import { ChampionBanner } from './postseason/ChampionBanner';
import { PostseasonBracket } from './postseason/PostseasonBracket';
import { PostseasonHeader } from './postseason/PostseasonHeader';
import { SeasonTitlesPanel } from './postseason/SeasonTitlesPanel';
import { OpenGameContext } from './postseason/openGameContext';

type Ranking = readonly [TeamKey, TeamKey, TeamKey];

/** A league's top three by final standing. */
function topThree(league: readonly TeamKey[], standings: Record<TeamKey, StandingRecord>): Ranking {
  const [first, second, third] = [...league].sort(
    (a, b) => (standings[a].rank ?? 99) - (standings[b].rank ?? 99),
  );
  return [first!, second!, third!];
}

export function PostseasonScreen() {
  const game = useGameState();
  const [results, setResults] = useState<PostseasonResults | null>(null);
  const [openedBox, setOpenedBox] = useState<GameBoxScore | null>(null);
  const { busy, run } = useBusyAction();
  const centralRanking = useMemo(() => topThree(CENTRAL, game.standings), [game.standings]);
  const pacificRanking = useMemo(() => topThree(PACIFIC, game.standings), [game.standings]);
  const teams = game.teams;
  const players = useMemo(
    () =>
      new Map<string, Player>(
        Object.values(teams ?? {})
          .flatMap((team) => [...team.fielders, ...team.pitchers])
          .map((player) => [player.id, player] as const),
      ),
    [teams],
  );
  if (!teams) return null;
  const titles = selectSeasonTitles(
    game.season.year,
    teams,
    game.leagueAccumulated,
    Object.fromEntries(
      Object.entries(game.standings).map(([teamKey, standing]) => [teamKey, standing.g]),
    ),
  );
  const ownTeam = game.playerTeam;
  const ownFate = (team: TeamKey) => {
    const ranking = CENTRAL.includes(team) ? centralRanking : pacificRanking;
    const place = ranking.indexOf(team) + 1 || (game.standings[team].rank ?? 99);
    // 2nd and 3rd meet each other in the First Stage.
    const opponent = place === 2 ? ranking[2] : place === 3 ? ranking[1] : null;
    return ownPostseasonFate(results, team, place, opponent);
  };
  const fate = ownTeam ? ownFate(ownTeam) : null;
  const selectPlayerById = (playerId: string) => {
    const player = players.get(playerId);
    if (player) game.selectPlayer(player);
  };

  const runPostseason = () => {
    // simulateGame writes post-game rosters (fatigue, injuries) back into the map it is
    // given. Run the series on a copy and commit it explicitly instead of mutating state.
    const seriesTeams = { ...teams };
    const postseason = runPostseasonSeries({
      teams: seriesTeams,
      standings: game.standings,
      schedule: game.season.schedule,
      year: game.season.year,
      leagueAccumulated: game.leagueAccumulated,
    });
    game.replaceTeams(seriesTeams);
    setResults(postseason);
  };

  const finish = (done: PostseasonResults) => {
    game.recordChampionship(
      done.japanSeries.winner,
      postseasonRunnerUp(done),
      postseasonNarrativeEvents(done),
      postseasonBoxScores(done),
    );
    game.setScreen('offseason');
  };

  return (
    <OpenGameContext.Provider value={setOpenedBox}>
      <PageShell>
        <PostseasonHeader
          lead={
            results
              ? championLead(results)
              : { headline: 'クライマックスシリーズと日本シリーズをまとめて実行します。' }
          }
          fate={fate}
          onStartNewGame={game.startNewGame}
          onGoToTitle={() => game.setScreen('welcome')}
          actions={
            !results ? (
              <>
                <Button
                  onClick={() => run(runPostseason)}
                  disabled={busy || game.advanceProgress !== null}
                >
                  全シリーズを実行
                </Button>
                {busy && (
                  <span role="status" aria-live="polite" className="postseason-header__status">
                    処理中…
                  </span>
                )}
              </>
            ) : (
              <Button onClick={() => finish(results)}>オフシーズンへ</Button>
            )
          }
        />
        {results && <ChampionBanner results={results} />}

        <div className="postseason-body">
          {!results && <AutoAdvancePanel />}
          <SeasonTitlesPanel titles={titles} players={players} onSelect={game.selectPlayer} />
          <PostseasonBracket
            centralRanking={centralRanking}
            pacificRanking={pacificRanking}
            results={results}
            ownTeam={ownTeam}
            onSelectPlayer={selectPlayerById}
          />
        </div>
      </PageShell>
      <GameDetailModal box={openedBox} onClose={() => setOpenedBox(null)} />
    </OpenGameContext.Provider>
  );
}
