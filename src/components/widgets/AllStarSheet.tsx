import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import {
  ALL_STAR_LEAGUE_COLOR,
  ALL_STAR_LEAGUE_LABEL,
  ALL_STAR_LEAGUE_SHORT,
  ALL_STAR_LEAGUES,
  ALL_STAR_SELECTION_LABEL,
  allStarBallots,
  allStarBreak,
  allStarPositionLabel,
  type AllStarBallot,
  type AllStarGameRecord,
  type AllStarRecord,
  type AllStarSelection,
  type League,
  type TeamKey,
} from '../../engine';
import { allStarScoreText, allStarSeriesText } from '../../state/allStarSeason';
import { useGameState } from '../../state/gameState';
import { Button, Card, EmptyState, SectionTitle, SegmentedControl, teamTextColor } from '../ui';
import { BatterTable, DecisionsRow, PitcherTable } from './GameDetailView';
import { Linescore } from './Linescore';
import {
  allStarDatesText,
  allStarVenuesText,
  findPlayer,
  monthDay,
  teamGamesPlayed,
  votesText,
} from './allStarView';
import { useDialog } from './useDialog';

type SheetView = 'games' | 'rosters' | 'ballot';

const leagueStyle = (league: League): CSSProperties =>
  ({ '--all-star-league': ALL_STAR_LEAGUE_COLOR[league] }) as CSSProperties;

function useSelectPlayer() {
  const game = useGameState();
  return (playerId: string) => {
    const player = findPlayer(playerId, game.teams, [
      ...game.retiredPlayers,
      ...game.overseasPlayers,
    ]);
    if (player) game.selectPlayer(player);
  };
}

/** A name that opens the player, his club, and the marks for the user's club and 推し. */
function PlayerName({
  playerId,
  name,
  teamKey,
}: {
  playerId: string;
  name: string;
  teamKey: TeamKey;
}) {
  const game = useGameState();
  const select = useSelectPlayer();
  const favorite = game.favorites.includes(playerId);
  return (
    <span className="all-star-name">
      <button
        type="button"
        className="roster-player-button"
        onClick={() => select(playerId)}
        aria-label={`${name}の詳細を表示`}
      >
        {name}
      </button>
      {favorite && (
        <span className="all-star-name__favorite" role="img" aria-label="推し選手">
          ★
        </span>
      )}
      <span className="all-star-name__club" style={{ color: teamTextColor(TINFO[teamKey].c) }}>
        {TINFO[teamKey].ab}
      </span>
    </span>
  );
}

const ownClass = (own: boolean) => (own ? ' all-star-row--own' : '');

function GameCard({ game }: { game: AllStarGameRecord }) {
  const [showBox, setShowBox] = useState(false);
  const select = useSelectPlayer();
  const sideLines = (league: League) => ({
    batters: game.batterLines.filter((line) => TINFO[line.teamKey].lg === league),
    pitchers: game.pitcherLines.filter((line) => TINFO[line.teamKey].lg === league),
  });
  const away = sideLines(game.away);
  const home = sideLines(game.home);
  return (
    <Card ariaLabel={`第${game.number}戦`} className="all-star-game">
      <div className="all-star-game__header">
        <SectionTitle>第{game.number}戦</SectionTitle>
        <span className="all-star-game__meta">
          {monthDay(game.date)} ・ {TINFO[game.venue].n}の本拠地
        </span>
      </div>
      <div className="all-star-game__score">
        {allStarScoreText(game)}
        {game.homeScore === game.awayScore ? '（引分）' : ''}
      </div>
      <Linescore
        homeAbbreviation={ALL_STAR_LEAGUE_SHORT[game.home]}
        awayAbbreviation={ALL_STAR_LEAGUE_SHORT[game.away]}
        innings={game.innings}
        homeScore={game.homeScore}
        awayScore={game.awayScore}
        homeHits={game.homeHits}
        awayHits={game.awayHits}
        homeErrors={game.homeErrors}
        awayErrors={game.awayErrors}
      />
      <DecisionsRow decisions={game.decisions} />
      {game.mvp && (
        <div className="all-star-mvp">
          <span className="all-star-mvp__label">MVP</span>
          <PlayerName
            playerId={game.mvp.playerId}
            name={game.mvp.name}
            teamKey={game.mvp.teamKey}
          />
          <span className="all-star-mvp__line">{game.mvp.summary}</span>
        </div>
      )}
      {game.highlights.length > 0 && (
        <ul className="all-star-game__highlights">
          {game.highlights.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      <div className="all-star-game__actions">
        <Button
          onClick={() => setShowBox((current) => !current)}
          color="var(--color-surface-muted)"
          ariaLabel={`第${game.number}戦のボックススコアを${showBox ? '閉じる' : '表示'}`}
        >
          {showBox ? 'ボックススコアを閉じる' : 'ボックススコア'}
        </Button>
      </div>
      {showBox && (
        <div className="all-star-game__box game-detail">
          <div className="game-detail__table-grid">
            <BatterTable
              title={`${ALL_STAR_LEAGUE_LABEL[game.away]} 打者成績`}
              lines={away.batters}
              onSelectPlayer={select}
            />
            <BatterTable
              title={`${ALL_STAR_LEAGUE_LABEL[game.home]} 打者成績`}
              lines={home.batters}
              onSelectPlayer={select}
            />
          </div>
          <div className="game-detail__table-grid">
            <PitcherTable
              title={`${ALL_STAR_LEAGUE_LABEL[game.away]} 投手成績`}
              lines={away.pitchers}
              onSelectPlayer={select}
            />
            <PitcherTable
              title={`${ALL_STAR_LEAGUE_LABEL[game.home]} 投手成績`}
              lines={home.pitchers}
              onSelectPlayer={select}
            />
          </div>
          <p className="all-star-note">
            今季成績は前半戦終了時点。オールスターの成績は含みません。
          </p>
        </div>
      )}
    </Card>
  );
}

function RosterList({ league, roster }: { league: League; roster: AllStarSelection[] }) {
  const game = useGameState();
  const groups = [
    { label: '野手', entries: roster.filter((entry) => !entry.isPitcher) },
    { label: '投手', entries: roster.filter((entry) => entry.isPitcher) },
  ];
  return (
    <Card ariaLabel={`${ALL_STAR_LEAGUE_LABEL[league]}の出場選手`} className="all-star-league">
      <div className="all-star-league__title" style={leagueStyle(league)}>
        {ALL_STAR_LEAGUE_LABEL[league]}
        <span className="all-star-league__count">{roster.length}人</span>
      </div>
      {groups.map((group) => (
        <div key={group.label} className="all-star-group">
          <div className="all-star-group__label">{group.label}</div>
          <ul className="all-star-list">
            {group.entries.map((entry) => (
              <li
                key={entry.playerId}
                className={`all-star-row${ownClass(entry.teamKey === game.playerTeam)}`}
              >
                <span className={`all-star-kind all-star-kind--${entry.kind}`}>
                  {ALL_STAR_SELECTION_LABEL[entry.kind]}
                </span>
                <span className="all-star-row__position">
                  {allStarPositionLabel(entry.position)}
                </span>
                <PlayerName playerId={entry.playerId} name={entry.name} teamKey={entry.teamKey} />
                {entry.votes !== undefined && (
                  <span className="all-star-row__votes">{votesText(entry.votes)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Card>
  );
}

function BallotList({ league, ballots }: { league: League; ballots: AllStarBallot[] }) {
  const game = useGameState();
  return (
    <Card ariaLabel={`${ALL_STAR_LEAGUE_LABEL[league]}のファン投票`} className="all-star-league">
      <div className="all-star-league__title" style={leagueStyle(league)}>
        {ALL_STAR_LEAGUE_LABEL[league]}
      </div>
      {ballots.map((ballot) => (
        <div key={ballot.category} className="all-star-group">
          <div className="all-star-group__label">{ballot.category}</div>
          <ol className="all-star-list">
            {ballot.entries.map((entry, index) => (
              <li
                key={entry.playerId}
                className={`all-star-row${ownClass(entry.teamKey === game.playerTeam)}${
                  index < ballot.winners ? ' all-star-row--elected' : ''
                }`}
              >
                <span className="all-star-row__rank">{index + 1}位</span>
                <PlayerName playerId={entry.playerId} name={entry.name} teamKey={entry.teamKey} />
                <span className="all-star-row__votes">{votesText(entry.votes)}</span>
              </li>
            ))}
            {!ballot.entries.length && <li className="all-star-row">候補なし</li>}
          </ol>
        </div>
      ))}
    </Card>
  );
}

/**
 * One year's All-Star game: the two results with their box scores and MVPs, both teams,
 * and the fan vote. Before this season's games it shows the fan vote so far (中間発表).
 */
export function AllStarSheet({ year, onClose }: { year: number; onClose(): void }) {
  const game = useGameState();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const record: AllStarRecord | null =
    game.allStarHistory.find((entry) => entry.year === year) ?? null;
  const current = year === game.season.year;
  const days = current ? allStarBreak(game.season.schedule) : null;
  const interim = useMemo(
    () =>
      !record && current && game.teams
        ? allStarBallots({
            year,
            teams: game.teams,
            stats: game.leagueAccumulated,
            teamGames: teamGamesPlayed(game.season.schedule),
          })
        : null,
    [record, current, year, game.teams, game.leagueAccumulated, game.season.schedule],
  );
  const views: Array<{ id: SheetView; label: string }> = record
    ? [
        { id: 'games', label: '試合結果' },
        { id: 'rosters', label: '出場選手' },
        { id: 'ballot', label: 'ファン投票' },
      ]
    : [{ id: 'ballot', label: 'ファン投票' }];
  const [view, setView] = useState<SheetView>(record ? 'games' : 'ballot');
  const shown = views.some((entry) => entry.id === view) ? view : views[0]!.id;
  // The player dialog opens over this one; it takes the keyboard while it is open.
  const yielding = game.selectedPlayer !== null;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    if (yielding) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, yielding]);

  useDialog(dialogRef, { active: !yielding, onClose });

  const ballots = record
    ? { central: record.leagues.central.ballot, pacific: record.leagues.pacific.ballot }
    : interim;
  const own = record
    ? ALL_STAR_LEAGUES.flatMap((league) => record.leagues[league].roster).filter(
        (entry) => entry.teamKey === game.playerTeam,
      )
    : [];

  return (
    <div
      className="player-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div
        className="player-modal all-star-sheet"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="all-star-sheet-title"
        tabIndex={-1}
      >
        <header className="player-modal__header all-star-sheet__header">
          <div>
            <h1 className="player-modal__title" id="all-star-sheet-title">
              {year}年 オールスターゲーム
            </h1>
            <div className="player-modal__meta">
              {record
                ? `${allStarSeriesText(record)}${own.length && game.playerTeam ? ` ・ ${TINFO[game.playerTeam].ab}から${own.length}人出場` : ''}`
                : days
                  ? `${allStarDatesText(days)}に開催 ・ ${allStarVenuesText(year)}`
                  : '開催の記録はありません'}
            </div>
          </div>
          <div className="player-modal__actions">
            <Button
              onClick={onClose}
              color="var(--color-surface-muted)"
              ariaLabel="オールスターの画面を閉じる"
            >
              閉じる
            </Button>
          </div>
        </header>
        {views.length > 1 && (
          <div className="game-modal__views">
            <SegmentedControl
              options={views}
              value={shown}
              onChange={(next) => {
                setView(next);
                bodyRef.current?.scrollTo?.({ top: 0 });
              }}
              ariaLabel="オールスターの表示内容"
            />
          </div>
        )}
        <div className="player-modal__body" ref={bodyRef}>
          {shown === 'games' && record && (
            <div className="all-star-games">
              {record.games.map((entry) => (
                <GameCard key={entry.number} game={entry} />
              ))}
            </div>
          )}
          {shown === 'rosters' && record && (
            <div className="all-star-columns">
              {ALL_STAR_LEAGUES.map((league) => (
                <RosterList key={league} league={league} roster={record.leagues[league].roster} />
              ))}
            </div>
          )}
          {shown === 'ballot' && (
            <>
              {!record && (
                <p className="all-star-lead">
                  ファン投票の中間発表です。人気と前半戦の調子で票が集まり、各ポジションの1位（外野手は上位3人）が先発出場します。残りの選手は前半戦の成績から選手間投票と監督推薦で選ばれ、どの球団からも1人以上が出場します。
                </p>
              )}
              {ballots ? (
                <div className="all-star-columns">
                  {ALL_STAR_LEAGUES.map((league) => (
                    <BallotList key={league} league={league} ballots={ballots[league]} />
                  ))}
                </div>
              ) : (
                <EmptyState>この年のファン投票の記録はありません。</EmptyState>
              )}
            </>
          )}
          <p className="all-star-note">
            オールスターの成績はシーズン・通算の記録に含みません。選出と試合のMVPは、シーズン終了時の人気に少し加わります。
          </p>
        </div>
      </div>
    </div>
  );
}
