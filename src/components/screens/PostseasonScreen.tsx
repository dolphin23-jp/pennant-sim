import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { CENTRAL, TINFO } from '../../data';
import {
  completeGamesByPitcher,
  POSTSEASON_HONOR_IDS,
  postseasonResults,
  selectSeasonHonors,
  selectSeasonTitles,
} from '../../engine';
import { describePostseasonStageOutlook } from '../../presentation/prose';
import type { Player, PostseasonSeriesId, PostseasonState, TeamKey } from '../../engine';
import { useAdvanceProgress, useGameState } from '../../state/gameState';
import {
  clubSeriesId,
  currentPostseason,
  hidePostseasonGame,
  seriesWonBy,
} from '../../state/postseasonFlow';
import { championLead, nextDayLead, ownPostseasonProgress } from '../../state/postseasonView';
import { buildSeasonRecap, clubOctober } from '../../state/seasonRecap';
import type { SeasonOctober } from '../../presentation/prose';
import { useLiveGameId } from '../live/liveViewerContext';
import { AutoAdvancePanel } from '../widgets/AutoAdvancePanel';
import { Card, PageShell, SectionTitle } from '../ui';
import { ChampionBanner } from './postseason/ChampionBanner';
import { PostseasonBracket } from './postseason/PostseasonBracket';
import { PostseasonControlBar } from './postseason/PostseasonControlBar';
import { PostseasonHeader } from './postseason/PostseasonHeader';
import { SeasonTitlesPanel } from './postseason/SeasonTitlesPanel';
import { SeriesCelebration } from './postseason/SeriesCelebration';
import { SeriesFarewell } from './postseason/SeriesFarewell';
import { SeriesOpening } from './postseason/SeriesOpening';
import { seriesOpeningCopy } from './postseason/seriesOpening';
import { useSeriesOpening } from './postseason/useSeriesOpening';
import { SeasonRecapPanel } from '../widgets/SeasonRecapPanel';
import { OpenGameContext } from './postseason/openGameContext';

/** The latest series the club has won since the last render, to celebrate once. */
function useSeriesWins(state: PostseasonState | null, team: TeamKey | null) {
  const [celebrating, setCelebrating] = useState<PostseasonSeriesId | null>(null);
  const known = useRef<Set<string> | null>(null);
  const key = state && team ? seriesWonBy(state, team).join(',') : '';
  // A round won and the next one lost in the same step (残りをまとめて) is not celebrated:
  // the club's latest result is its elimination.
  const stillGoing = Boolean(
    state && team && (clubSeriesId(state, team) || state.series.japanSeries?.winner === team),
  );
  useEffect(() => {
    const won = key ? (key.split(',') as PostseasonSeriesId[]) : [];
    const previous = known.current;
    known.current = new Set(won);
    // The first look (a reload, coming back from the season screen) records what is
    // already won without celebrating it again.
    if (!previous || !stillGoing) return;
    const fresh = won.filter((id) => !previous.has(id));
    if (fresh.length) setCelebrating(fresh.at(-1)!);
  }, [key, stillGoing]);
  const close = useCallback(() => setCelebrating(null), []);
  return { celebrating, close };
}

const LOST: readonly SeasonOctober[] = ['firstStage', 'final', 'japanSeries'];

/** 8a: the moment October ends for the club in defeat, seen in this visit (not on the first
 * look after a reload), to show once. */
function useClubExit(october: SeasonOctober) {
  const [exited, setExited] = useState(false);
  const previous = useRef<SeasonOctober | undefined>(undefined);
  useEffect(() => {
    const before = previous.current;
    previous.current = october;
    if (before !== undefined && before !== october && LOST.includes(october)) setExited(true);
  }, [october]);
  const close = useCallback(() => setExited(false), []);
  return { exited, close };
}

/**
 * October, played a game at a time or all at once: the bracket as far as it has gone, the
 * user's next game in a bar at the bottom, and the champion once the Japan Series is over.
 * Everything played is saved at once, so a reload or a trip to the title replays nothing.
 */
export function PostseasonScreen() {
  const game = useGameState();
  const liveGameId = useLiveGameId();
  const teams = game.teams;
  const { postseason, season, standings } = game;
  const state = useMemo(
    () => currentPostseason({ postseason, season, standings }),
    [postseason, season, standings],
  );
  // While the live viewer replays a game, the bracket keeps that game's result to itself.
  const visible = useMemo(() => hidePostseasonGame(state, liveGameId), [state, liveGameId]);
  const players = useMemo(
    () =>
      new Map<string, Player>(
        Object.values(teams ?? {})
          .flatMap((team) => [...team.fielders, ...team.pitchers])
          .map((player) => [player.id, player] as const),
      ),
    [teams],
  );
  const ownTeam = game.playerTeam;
  const { celebrating, close } = useSeriesWins(visible, ownTeam);
  // 8a: how far October has taken the club, as far as the screen shows it (a game being
  // replayed is not over yet), and the season's summary once it is decided.
  const ownRank = ownTeam ? (game.standings[ownTeam]?.rank ?? 6) : 6;
  const october = ownTeam
    ? clubOctober(
        { postseason: visible, championHistory: game.championHistory },
        game.season.year,
        ownTeam,
        ownRank,
      )
    : null;
  const exit = useClubExit(october);
  const advancing = useAdvanceProgress() !== null;
  // The opening card waits for whatever else is over the screen (the series just won or
  // lost, the live viewer, a game or player opened) and never plays under おまかせ進行.
  const opening = useSeriesOpening(
    visible,
    ownTeam,
    game.worldId,
    Boolean(
      liveGameId ||
      celebrating ||
      exit.exited ||
      game.selectedGameId ||
      game.selectedPlayer ||
      advancing ||
      // A postseason recorded without its bracket (an old save) has nothing to open.
      (game.championHistory.some((record) => record.year === season.year) &&
        postseason?.year !== season.year),
    ),
  );
  const {
    playerTeam,
    manager,
    leagueAccumulated,
    achievementHistory,
    monthlyMvpHistory,
    championHistory,
  } = game;
  const recap = useMemo(
    () =>
      october
        ? buildSeasonRecap({
            season,
            playerTeam,
            standings,
            manager,
            teams,
            leagueAccumulated,
            postseason,
            championHistory,
            achievementHistory,
            monthlyMvpHistory,
          })
        : null,
    [
      october,
      season,
      playerTeam,
      standings,
      manager,
      teams,
      leagueAccumulated,
      postseason,
      championHistory,
      achievementHistory,
      monthlyMvpHistory,
    ],
  );
  if (!teams) return null;

  const year = game.season.year;
  const crowned = game.championHistory.find((record) => record.year === year);
  // A championship recorded without its bracket (a save from before brackets were kept):
  // the postseason is over and cannot be played again.
  const recordedOnly = Boolean(crowned) && postseason?.year !== year;
  const results = recordedOnly ? null : postseasonResults(visible);
  const complete = recordedOnly || Boolean(postseasonResults(state));
  const titles = selectSeasonTitles(
    year,
    teams,
    game.leagueAccumulated,
    Object.fromEntries(
      Object.entries(game.standings).map(([teamKey, standing]) => [teamKey, standing.g]),
    ),
  );
  const honors = [
    ...selectSeasonHonors(
      year,
      teams,
      game.leagueAccumulated,
      game.standings,
      completeGamesByPitcher(Object.values(game.gameBoxScores), year),
      game.yearlyStats,
    ),
    ...game.honorHistory.filter(
      (record) => record.year === year && POSTSEASON_HONOR_IDS.includes(record.honorId),
    ),
  ];
  const fate = (() => {
    if (!ownTeam || recordedOnly) return null;
    const ranking = CENTRAL.includes(ownTeam) ? visible.central : visible.pacific;
    const place = ranking.indexOf(ownTeam) + 1 || (game.standings[ownTeam].rank ?? 99);
    // 2nd and 3rd meet each other in the First Stage.
    const opponent = place === 2 ? ranking[2] : place === 3 ? ranking[1] : null;
    return ownPostseasonProgress(visible, ownTeam, place, opponent);
  })();
  const lead = results
    ? championLead(results)
    : crowned && recordedOnly
      ? { headline: `日本一：${TINFO[crowned.champion].n}` }
      : (nextDayLead(visible) ?? { headline: 'クライマックスシリーズ' });
  const selectPlayerById = (playerId: string) => {
    const player = players.get(playerId);
    if (player) game.selectPlayer(player);
  };
  const celebrated = celebrating ? visible.series[celebrating] : undefined;
  const lostSeries =
    ownTeam && LOST.includes(october)
      ? Object.values(visible.series).find(
          (series) =>
            series?.finished &&
            series.winner !== ownTeam &&
            (series.first === ownTeam || series.second === ownTeam),
        )
      : undefined;

  const stageOutlook = !recordedOnly ? describePostseasonStageOutlook(visible, ownTeam) : null;

  return (
    <OpenGameContext.Provider value={game.selectGame}>
      <PageShell ariaLabel={`${year}年ポストシーズン`}>
        <PostseasonHeader
          lead={lead}
          fate={fate}
          onBackToSeason={() => game.setScreen('season')}
          onStartNewGame={game.startNewGame}
          onGoToTitle={() => game.setScreen('welcome')}
          atRisk={game.progressAtRisk}
        />
        {results && <ChampionBanner results={results} />}

        <div className="postseason-body">
          {recap && recap.october !== 'none' && !recordedOnly && (
            <Card ariaLabel="今季の総括" className="season-recap-card">
              <SectionTitle>
                {recap.year}年の総括：{recap.octoberLabel}
              </SectionTitle>
              <div style={{ '--team-color': TINFO[recap.team].c } as CSSProperties}>
                <SeasonRecapPanel recap={recap} onSelectPlayer={selectPlayerById} />
              </div>
            </Card>
          )}
          {stageOutlook && (
            <div className="prose-postseason-outlook" aria-label="短期決戦展望コラム">
              <span className="prose-postseason-outlook__tag">{stageOutlook.tag}</span>
              <p className="prose-postseason-outlook__body">{stageOutlook.body}</p>
            </div>
          )}
          {recordedOnly ? (
            <Card ariaLabel="ポストシーズンの記録">
              <SectionTitle>{year}年のポストシーズンは終了しています</SectionTitle>
              <p className="postseason-recorded">
                日本一は{crowned ? TINFO[crowned.champion].n : ''}
                。この年の試合の記録は「記録」タブの年度総括で見られます。
              </p>
            </Card>
          ) : (
            <PostseasonBracket
              state={visible}
              ownTeam={ownTeam}
              onSelectPlayer={selectPlayerById}
            />
          )}
          <SeasonTitlesPanel
            year={year}
            ownTeam={ownTeam}
            titles={titles}
            honors={honors}
            players={players}
            onSelect={game.selectPlayer}
          />
          {!complete && <AutoAdvancePanel />}
        </div>
        <PostseasonControlBar
          state={state}
          team={ownTeam}
          complete={complete}
          onFinish={() => game.setScreen('offseason')}
        />
      </PageShell>
      {exit.exited && lostSeries && recap && ownTeam && !celebrated && (
        <SeriesFarewell
          series={lostSeries}
          team={ownTeam}
          recap={recap}
          suspended={Boolean(game.selectedGameId || game.selectedPlayer)}
          onClose={exit.close}
        />
      )}
      {opening.series && !recordedOnly && !celebrated && (
        <SeriesOpening
          key={opening.series.id}
          copy={seriesOpeningCopy(opening.series, visible, ownTeam)}
          ownTeam={ownTeam}
          onDone={opening.close}
        />
      )}
      {celebrated && ownTeam && (
        <SeriesCelebration
          series={celebrated}
          team={ownTeam}
          year={year}
          suspended={Boolean(game.selectedGameId || game.selectedPlayer)}
          onClose={close}
        />
      )}
    </OpenGameContext.Provider>
  );
}
