import { formatManYen, salaryOf } from '../../../engine';
import type { Player } from '../../../engine';
import { contractStatus, uiPlayerOverall, roleLabel } from '../../../state/offseasonView';
import { Button } from '../../ui';
import { ForeignRecallList, type ForeignRecall } from './ForeignRecallList';

/**
 * The club's own foreign players on the 外国人補強 step, each with 自由契約. With the
 * registration list full, releasing one is how a signing makes room: he leaves the club
 * the way a foreign player whose contract is not renewed does, and can be called back
 * while nobody has signed him (8b).
 */
export function ForeignRosterPanel({
  players,
  limit,
  onRelease,
  recalls = [],
  onRecall,
  onSelectPlayer,
}: {
  players: Player[];
  limit: number;
  /** Asks first (the screen's confirmation), then lets the player go. */
  onRelease(player: Player): void;
  /** 8b: players let go this winter who can still be called back. */
  recalls?: readonly ForeignRecall[];
  onRecall?(player: Player): void;
  onSelectPlayer(player: Player): void;
}) {
  const full = players.length >= limit;
  return (
    <section className="foreign-roster" aria-label="自球団の外国人選手">
      <div className="foreign-roster__head">
        <h3 className="foreign-roster__title">
          自球団の外国人選手（{players.length}/{limit}人）
        </h3>
        <p className={`foreign-roster__note${full ? ' foreign-roster__note--full' : ''}`}>
          {full
            ? '登録枠が満員です。新たに獲得するには、いずれかの選手を自由契約にしてください。'
            : '自由契約にした選手は退団します。外国人補強の段階を終えるまでは呼び戻せます。'}
        </p>
      </div>
      {players.length ? (
        <ul className="foreign-roster__list">
          {players.map((player) => (
            <li key={player.id} className="foreign-roster__row">
              <button
                type="button"
                className="roster-player-button foreign-roster__name"
                onClick={() => onSelectPlayer(player)}
                aria-label={`${player.name}の詳細を表示`}
              >
                {player.name}
              </button>
              <span className="foreign-roster__meta">
                <span>{roleLabel(player)}</span>
                <span>{player.age}歳</span>
                <span>OVR {uiPlayerOverall(player)}</span>
                <span>
                  年俸{formatManYen(salaryOf(player))}（{contractStatus(player)}）
                </span>
              </span>
              <Button
                onClick={() => onRelease(player)}
                color="var(--color-surface-muted)"
                ariaLabel={`${player.name}を自由契約にする`}
              >
                自由契約
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="foreign-roster__empty">外国人選手はいません。</p>
      )}
      {onRecall && (
        <ForeignRecallList recalls={recalls} onRecall={onRecall} onSelectPlayer={onSelectPlayer} />
      )}
    </section>
  );
}
