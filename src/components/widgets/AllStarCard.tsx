import { useMemo, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import {
  ALL_STAR_LEAGUE_COLOR,
  ALL_STAR_LEAGUE_LABEL,
  ALL_STAR_LEAGUES,
  allStarBallots,
  type AllStarBallot,
  type League,
  type TeamKey,
} from '../../engine';
import { buildAllStarSelectionBlurb } from '../../presentation/prose';
import { allStarScoreText, allStarSeriesText } from '../../state/allStarSeason';
import { useGameState } from '../../state/gameState';
import { useSettings } from '../../state/settings';
import { sound } from '../../audio/sound';
import { useOpenLiveViewer } from '../live/liveViewerContext';
import { Button, Card, SectionTitle, teamTextColor } from '../ui';
import { AllStarConfetti } from './AllStarConfetti';
import { AllStarSheet } from './AllStarSheet';
import {
  allStarDatesText,
  allStarPhase,
  findPlayer,
  monthDay,
  teamGamesPlayed,
  votesShort,
} from './allStarView';

/** The All-Star game's id, as its box score and play-by-play are kept. */
const allStarGameId = (year: number, number: number) => `all-star-${year}-${number}`;

interface Standing {
  name: string;
  own: boolean;
  category: string;
  rank: number;
  elected: boolean;
}

/** The user's players and 推し選手 on the ballots, each at his best standing: elected
 * first, then the higher place. */
function standingsOf(
  ballots: Record<League, AllStarBallot[]>,
  playerTeam: TeamKey,
  favorites: readonly string[],
): Standing[] {
  const best = new Map<string, Standing>();
  for (const league of ALL_STAR_LEAGUES)
    for (const ballot of ballots[league])
      ballot.entries.forEach((entry, index) => {
        const own = entry.teamKey === playerTeam;
        if (!own && !favorites.includes(entry.playerId)) return;
        const standing = {
          name: entry.name,
          own,
          category: ballot.category,
          rank: index + 1,
          elected: index < ballot.winners,
        };
        const current = best.get(entry.playerId);
        if (
          !current ||
          (standing.elected && !current.elected) ||
          (standing.elected === current.elected && standing.rank < current.rank)
        )
          best.set(entry.playerId, standing);
      });
  return [...best.values()].sort(
    (first, second) => Number(second.elected) - Number(first.elected) || first.rank - second.rank,
  );
}

/** The band across the card takes each league's scoreboard colour (the leagues have no club
 * colour of their own), split on the diagonal where the two sides meet. */
const BAND_STYLE = {
  '--all-star-central': ALL_STAR_LEAGUE_COLOR.central,
  '--all-star-pacific': ALL_STAR_LEAGUE_COLOR.pacific,
} as CSSProperties;

const standingLine = (standings: Standing[]): string =>
  standings
    .slice(0, 5)
    .map((entry) => `${entry.name}（${entry.category}${entry.rank}位）`)
    .join('、');

/**
 * The All-Star game on the dashboard around the break: the fan vote so far (中間発表) in
 * the weeks before it, with the user's league's leaders, and the two results with their
 * MVPs in the weeks after. The user's players are marked, 推し選手 starred.
 */
export function AllStarCard() {
  const game = useGameState();
  const { reduceEffects } = useSettings();
  const [open, setOpen] = useState(false);
  const phase = useMemo(
    () => allStarPhase(game.season, game.allStarHistory),
    [game.season, game.allStarHistory],
  );
  const ownLeague: League | null = game.playerTeam ? TINFO[game.playerTeam].lg : null;
  const ballots = useMemo(
    () =>
      phase?.phase === 'before' && game.teams
        ? allStarBallots({
            year: game.season.year,
            teams: game.teams,
            stats: game.leagueAccumulated,
            teamGames: teamGamesPlayed(game.season.schedule),
          })
        : null,
    [phase, game.teams, game.leagueAccumulated, game.season.year, game.season.schedule],
  );
  const openLive = useOpenLiveViewer();
  if (!phase || !ownLeague || !game.playerTeam) return null;
  const playerTeam = game.playerTeam;
  const year = game.season.year;
  const select = (playerId: string) => {
    const player = findPlayer(playerId, game.teams, [
      ...game.retiredPlayers,
      ...game.overseasPlayers,
    ]);
    if (player) game.selectPlayer(player);
  };
  const leaders =
    ballots?.[ownLeague].flatMap((ballot) =>
      ballot.entries
        .slice(0, ballot.winners)
        .map((entry) => ({ ...entry, category: ballot.category })),
    ) ?? [];
  const standings = ballots ? standingsOf(ballots, playerTeam, game.favorites) : [];
  const own = standings.filter((entry) => entry.own);
  const followed = standings.filter((entry) => !entry.own);
  const selected =
    phase.phase === 'after'
      ? ALL_STAR_LEAGUES.flatMap((league) => phase.record.leagues[league].roster).filter(
          (entry) => entry.teamKey === playerTeam,
        )
      : [];

  return (
    <>
      <Card ariaLabel="オールスター" className="all-star-card">
        {/* Behind the card's words: the two leagues' band, and star confetti falling. */}
        <span className="all-star-card__band" style={BAND_STYLE} aria-hidden="true" />
        {!reduceEffects && <AllStarConfetti />}
        <div className="all-star-card__header">
          <SectionTitle>
            {phase.phase === 'before' ? 'オールスター ファン投票 中間発表' : 'オールスターゲーム'}
          </SectionTitle>
          {phase.phase === 'after' && (
            <span className="all-star-card__series">{allStarSeriesText(phase.record)}</span>
          )}
        </div>
        {phase.phase === 'before' ? (
          <>
            <p className="all-star-card__lead">
              {allStarDatesText(phase.days)}に開催。{ALL_STAR_LEAGUE_LABEL[ownLeague]}
              の先発出場圏内：
            </p>
            <ol className="all-star-card__leaders">
              {leaders.map((entry) => (
                <li
                  key={entry.playerId}
                  className={`all-star-card__leader${entry.teamKey === playerTeam ? ' all-star-row--own' : ''}`}
                >
                  <span className="all-star-card__position">{entry.category}</span>
                  <button
                    type="button"
                    className="roster-player-button all-star-card__name"
                    onClick={() => select(entry.playerId)}
                    aria-label={`${entry.name}の詳細を表示`}
                  >
                    {entry.name}
                  </button>
                  {game.favorites.includes(entry.playerId) && (
                    <span className="all-star-name__favorite" role="img" aria-label="推し選手">
                      ★
                    </span>
                  )}
                  <span
                    className="all-star-card__club"
                    style={{ color: teamTextColor(TINFO[entry.teamKey].c) }}
                  >
                    {TINFO[entry.teamKey].ab}
                  </span>
                  <span className="all-star-card__votes">{votesShort(entry.votes)}票</span>
                </li>
              ))}
            </ol>
            {own.length > 0 && (
              <p className="all-star-card__own">
                {TINFO[playerTeam].ab}の選手：{standingLine(own)}
              </p>
            )}
            {followed.length > 0 && (
              <p className="all-star-card__own">推し選手：{standingLine(followed)}</p>
            )}
          </>
        ) : (
          <>
            <ul className="all-star-card__games">
              {phase.record.games.map((entry) => (
                <li key={entry.number} className="all-star-card__game">
                  <span className="all-star-card__game-label">
                    第{entry.number}戦 {monthDay(entry.date)}
                  </span>
                  <strong className="all-star-card__score">{allStarScoreText(entry)}</strong>
                  {entry.mvp && (
                    <span className="all-star-card__mvp">
                      MVP{' '}
                      <button
                        type="button"
                        className="roster-player-button"
                        onClick={() => select(entry.mvp!.playerId)}
                        aria-label={`${entry.mvp.name}の詳細を表示`}
                      >
                        {entry.mvp.name}
                      </button>
                      （{TINFO[entry.mvp.teamKey].ab}）
                    </span>
                  )}
                  {/* 8a: the game's play-by-play, kept for the rest of the season. */}
                  {game.recentPlayLogs[allStarGameId(year, entry.number)] && (
                    <button
                      type="button"
                      className="all-star-card__live"
                      aria-label={`オールスター第${entry.number}戦をライブで見る`}
                      onClick={() => {
                        sound.unlock();
                        openLive(allStarGameId(year, entry.number));
                      }}
                    >
                      ライブで見る
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="all-star-card__own">
              {selected.length
                ? `${TINFO[playerTeam].ab}から${selected.length}人出場：${selected.map((entry) => entry.name).join('、')}`
                : `${TINFO[playerTeam].ab}からの出場はありません。`}
            </p>
            {selected[0] && (
              <p className="prose-allstar-spotlight">
                {buildAllStarSelectionBlurb(
                  selected[0],
                  findPlayer(selected[0].playerId, game.teams, []),
                )}
              </p>
            )}
          </>
        )}
        <div className="all-star-card__actions">
          <Button
            onClick={() => setOpen(true)}
            color="var(--color-surface-muted)"
            ariaLabel={
              phase.phase === 'before' ? 'ファン投票の途中経過を見る' : 'オールスターの詳細を見る'
            }
          >
            {phase.phase === 'before' ? 'ファン投票の途中経過' : '試合結果・出場選手'}
          </Button>
        </div>
      </Card>
      {/* Outside the card: a dialog is never positioned against a styled ancestor. */}
      {open && <AllStarSheet year={year} onClose={() => setOpen(false)} />}
    </>
  );
}
