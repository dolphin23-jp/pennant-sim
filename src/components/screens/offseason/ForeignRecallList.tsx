import { formatManYen, salaryOf, type Player } from '../../../engine';
import { roleLabel, uiPlayerOverall } from '../../../state/offseasonView';
import { Button } from '../../ui';

export interface ForeignRecall {
  player: Player;
  /** Why he cannot be called back now, or null. */
  blocker: string | null;
}

/**
 * 8b: the foreign players the club let go this winter (自由契約) and nobody has signed,
 * each with 呼び戻す: the release is undone and he returns on the contract he had.
 */
export function ForeignRecallList({
  recalls,
  onRecall,
  onSelectPlayer,
}: {
  recalls: readonly ForeignRecall[];
  onRecall(player: Player): void;
  onSelectPlayer(player: Player): void;
}) {
  if (!recalls.length) return null;
  return (
    <section className="foreign-recall" aria-label="この冬に自由契約にした外国人">
      <h4 className="foreign-recall__title">この冬に自由契約にした外国人</h4>
      <ul className="foreign-recall__list">
        {recalls.map(({ player, blocker }) => (
          <li key={player.id} className="foreign-recall__row">
            <button
              type="button"
              className="roster-player-button"
              onClick={() => onSelectPlayer(player)}
              aria-label={`${player.name}の詳細を表示`}
            >
              {player.name}
            </button>
            <span className="foreign-recall__meta">
              {roleLabel(player)}・{player.age}歳・OVR {uiPlayerOverall(player)}・年俸
              {formatManYen(salaryOf(player))}
            </span>
            <Button
              color="var(--color-surface-muted)"
              disabled={blocker !== null}
              onClick={() => onRecall(player)}
              ariaLabel={`${player.name}の自由契約を取り消して呼び戻す`}
            >
              呼び戻す
            </Button>
            {blocker && <span className="foreign-recall__blocker">{blocker}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
