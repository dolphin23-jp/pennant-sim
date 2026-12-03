import { formatManYen, salaryOf } from '../../../engine';
import type { Player } from '../../../engine';
import { contractStatus, uiPlayerOverall, roleLabel, roomText } from '../../../state/offseasonView';
import { useSettings } from '../../../state/settings';
import { useConfirm } from '../../ConfirmDialog';
import { Button } from '../../ui';
import type { Finances } from './BudgetSummary';

/**
 * The club's own foreign players on the 外国人補強 step, each with 自由契約. With the
 * registration list full, releasing one is how a signing makes room: he leaves the club
 * the way a foreign player whose contract is not renewed does.
 */
export function ForeignRosterPanel({
  players,
  limit,
  finances,
  onRelease,
  onSelectPlayer,
}: {
  players: Player[];
  limit: number;
  finances: Finances;
  onRelease(player: Player): void;
  onSelectPlayer(player: Player): void;
}) {
  const confirm = useConfirm();
  const { skipConfirmations } = useSettings();
  const full = players.length >= limit;
  const release = async (player: Player) => {
    const salary = salaryOf(player);
    const room = finances.budget - finances.payroll;
    if (
      !skipConfirmations &&
      !(await confirm({
        title: `${player.name}を自由契約にしますか？`,
        message:
          `${player.name}（${roleLabel(player)}・${player.age}歳・OVR ${uiPlayerOverall(player)}）は退団します。` +
          `外国人登録枠が1つ空き、年俸${formatManYen(salary)}が年俸総額から外れます` +
          `（${roomText(room)} → ${roomText(room + salary)}）。このオフの間に呼び戻すことはできません。`,
        confirmLabel: '自由契約にする',
        danger: true,
      }))
    )
      return;
    onRelease(player);
  };
  return (
    <section className="foreign-roster" aria-label="自球団の外国人選手">
      <div className="foreign-roster__head">
        <h3 className="foreign-roster__title">
          自球団の外国人選手（{players.length}/{limit}人）
        </h3>
        <p className={`foreign-roster__note${full ? ' foreign-roster__note--full' : ''}`}>
          {full
            ? '登録枠が満員です。新たに獲得するには、いずれかの選手を自由契約にしてください。'
            : '自由契約にした選手は退団し、このオフの間に呼び戻すことはできません。'}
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
                onClick={() => void release(player)}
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
    </section>
  );
}
