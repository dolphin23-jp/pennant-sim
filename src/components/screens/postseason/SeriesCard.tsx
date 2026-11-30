import { useContext, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import type { PostseasonSeries, SeriesGame, TeamKey } from '../../../engine';
import {
  GAME_OUTCOME_LABEL,
  GAME_OUTCOME_MARK,
  gameOutcomeFor,
} from '../../../state/postseasonView';
import { Card, SectionTitle } from '../../ui';
import { SeriesMvpLine } from '../../widgets/SeriesMvpLine';
import { OpenGameContext } from './openGameContext';

/** One side of a series before it is played: a club, or the series that will decide it. */
export interface SeriesSlot {
  team: TeamKey | null;
  /** Shown while the club is not decided yet, e.g. ファーストステージ勝者. */
  placeholder?: string;
  /** The clubs that can still take the slot. */
  hint?: string;
}

const teamStyle = (teamKey: TeamKey): CSSProperties =>
  ({ '--team-color': TINFO[teamKey].c }) as CSSProperties;

function OwnTag() {
  return <span className="postseason-pill__own">自球団</span>;
}

function TeamPill({
  teamKey,
  won,
  wins,
  own,
}: {
  teamKey: TeamKey;
  won: boolean;
  wins: number;
  own: boolean;
}) {
  const classes = [
    'postseason-pill',
    'postseason-pill--team',
    won && 'postseason-pill--won',
    own && 'postseason-pill--own',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} style={teamStyle(teamKey)}>
      <span className="postseason-pill__name">
        <span aria-hidden="true" className="postseason-pill__swatch" />
        {TINFO[teamKey].ab}
        {own && <OwnTag />}
      </span>
      <strong className="postseason-pill__wins">{wins}</strong>
    </div>
  );
}

function SlotPill({ slot, own }: { slot: SeriesSlot; own: boolean }) {
  if (!slot.team)
    return (
      <div className="postseason-pill postseason-pill--placeholder">
        <span className="postseason-pill__placeholder">{slot.placeholder ?? '未定'}</span>
        {slot.hint && <span className="postseason-pill__hint">{slot.hint}</span>}
      </div>
    );
  return (
    <div
      className={`postseason-pill postseason-pill--pending${own ? ' postseason-pill--own' : ''}`}
      style={teamStyle(slot.team)}
    >
      <span aria-hidden="true" className="postseason-pill__swatch" />
      {TINFO[slot.team].ab}
      {own && <OwnTag />}
    </div>
  );
}

function formatShortDate(dateString: string): string {
  const date = new Date(`${dateString}T00:00:00Z`);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

/** One game, scored away–home like the regular season's results, with ○●△ for the
 * user's club. */
function SeriesGameRow({ game, ownTeam }: { game: SeriesGame; ownTeam: TeamKey | null }) {
  const openGame = useContext(OpenGameContext);
  const outcome = gameOutcomeFor(game, ownTeam);
  const away = TINFO[game.away];
  const home = TINFO[game.home];
  const date = formatShortDate(game.date);
  const label = [
    `第${game.game}戦 ${date}`,
    `${away.ab} ${game.awayScore}-${game.homeScore} ${home.ab}${game.winner ? '' : '（引き分け）'}`,
    outcome ? `${TINFO[ownTeam!].ab}の${GAME_OUTCOME_LABEL[outcome]}` : null,
  ]
    .filter(Boolean)
    .join('、');
  return (
    <button
      type="button"
      onClick={() => openGame(game.id)}
      aria-label={`${label}。試合詳細を開く`}
      className={`postseason-series__game${outcome ? ` postseason-series__game--${outcome}` : ''}`}
    >
      <span aria-hidden="true" className="postseason-series__mark">
        {outcome ? GAME_OUTCOME_MARK[outcome] : ''}
      </span>
      <span className="postseason-series__game-no">G{game.game}</span>
      <span className="postseason-series__date">{date}</span>
      <span className="postseason-series__matchup">
        <span
          className={`postseason-series__away${game.away === ownTeam ? ' postseason-series__club--own' : ''}`}
        >
          {away.ab}
        </span>
        <span className="postseason-series__game-score">
          {game.awayScore}-{game.homeScore}
        </span>
        <span
          className={`postseason-series__home${game.home === ownTeam ? ' postseason-series__club--own' : ''}`}
        >
          {home.ab}
        </span>
      </span>
      <span className="postseason-series__tie">{game.winner ? '' : '引分'}</span>
    </button>
  );
}

/** A series in the bracket: opened (maybe partly played) or still to be decided. */
export type SeriesShown = Pick<
  PostseasonSeries,
  'first' | 'second' | 'firstWins' | 'secondWins' | 'games' | 'winner' | 'finished'
>;

/** 「第2戦まで 1勝1敗」 under the title while a series is being played, 「決着」 once over. */
function SeriesStatus({ series }: { series: SeriesShown }) {
  if (series.finished)
    return <span className="postseason-series__status postseason-series__status--done">決着</span>;
  return (
    <span className="postseason-series__status" aria-live="polite">
      第{series.games.length}戦まで
    </span>
  );
}

/**
 * A series in the bracket. Before its first game it shows its two slots (a club, or the
 * series that will decide it); then the wins and every game, and once it is decided the
 * winner and the series MVP.
 */
export function SeriesCard({
  title,
  note,
  series,
  slots,
  ownTeam,
  mvpLabel,
  onSelectPlayer,
}: {
  title: string;
  note?: string;
  series: SeriesShown | null;
  slots: [SeriesSlot, SeriesSlot];
  ownTeam: TeamKey | null;
  /** CSファイナルMVP or 日本シリーズMVP; the First Stage has none. */
  mvpLabel?: string;
  onSelectPlayer?(playerId: string): void;
}) {
  const teams = series ? [series.first, series.second] : slots.map((slot) => slot.team);
  const own = ownTeam != null && teams.includes(ownTeam);
  const played = series && series.games.length ? series : null;
  const winner = played?.finished ? played.winner : null;
  return (
    <Card ariaLabel={title} className={`postseason-series${own ? ' postseason-series--own' : ''}`}>
      <div className="postseason-series__heading">
        <SectionTitle>{title}</SectionTitle>
        {played && <SeriesStatus series={played} />}
      </div>
      {note && <div className="postseason-series__note">{note}</div>}
      {!played ? (
        <div className="postseason-series__teams">
          {slots.map((slot, index) => (
            <SlotPill
              key={slot.team ?? `slot-${index}`}
              slot={slot}
              own={slot.team != null && slot.team === ownTeam}
            />
          ))}
        </div>
      ) : (
        <>
          <div className="postseason-series__teams postseason-series__teams--spaced">
            <TeamPill
              teamKey={played.first}
              won={winner === played.first}
              wins={played.firstWins}
              own={played.first === ownTeam}
            />
            <TeamPill
              teamKey={played.second}
              won={winner === played.second}
              wins={played.secondWins}
              own={played.second === ownTeam}
            />
          </div>
          <div className="postseason-series__games">
            {played.games.map((game) => (
              <SeriesGameRow key={game.id} game={game} ownTeam={ownTeam} />
            ))}
          </div>
          {/* Only a decided series has an MVP. */}
          {mvpLabel && winner && (
            <SeriesMvpLine
              label={mvpLabel}
              boxes={played.games.map((game) => game.box)}
              winner={winner}
              onSelectPlayer={onSelectPlayer}
            />
          )}
        </>
      )}
    </Card>
  );
}
