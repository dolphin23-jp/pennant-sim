import { TINFO } from '../../data';
import { selectSeriesMvp, type GameBoxScore, type TeamKey } from '../../engine';
import { teamTextColor } from '../ui';

/**
 * One line under a finished series: its MVP, chosen from the winner's box scores the same
 * way the record books choose it (日本シリーズMVP, CSファイナルMVP).
 */
export function SeriesMvpLine({
  label,
  boxes,
  winner,
  onSelectPlayer,
}: {
  label: string;
  boxes: readonly GameBoxScore[];
  winner: TeamKey;
  onSelectPlayer?(playerId: string): void;
}) {
  const mvp = selectSeriesMvp(boxes, winner);
  if (!mvp) return null;
  const team = TINFO[mvp.teamKey];
  return (
    <div className="series-mvp" aria-label={`${label} ${mvp.playerName}`}>
      <span className="series-mvp__label">{label}</span>
      <span className="series-mvp__name">
        {onSelectPlayer ? (
          <button
            type="button"
            className="series-mvp__player"
            onClick={() => onSelectPlayer(mvp.playerId)}
          >
            {mvp.playerName}
          </button>
        ) : (
          <strong>{mvp.playerName}</strong>
        )}{' '}
        <span className="series-mvp__team" style={{ color: teamTextColor(team.c) }}>
          {team.ab}
        </span>
      </span>
      <span className="series-mvp__line">{mvp.summary}</span>
    </div>
  );
}
