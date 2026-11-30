import { formatManYen } from '../../../engine';
import { roomText } from '../../../state/offseasonView';

export interface Finances {
  payroll: number;
  budget: number;
}

/**
 * The club's payroll against its budget, the same line on every offseason step that moves
 * money (FA, foreign players, trades), with the foreign registrations where they matter and
 * what the step has done so far.
 */
export function BudgetSummary({
  finances,
  foreignRoster,
  done,
}: {
  finances: Finances;
  foreignRoster?: { count: number; limit: number };
  /** 「獲得済み：…」 / 「成立：…」 */
  done?: { label: string; names: string[] };
}) {
  const room = finances.budget - finances.payroll;
  return (
    <div aria-label="球団予算" className="market-budget">
      <span>予算 {formatManYen(finances.budget)}</span>
      <span>年俸総額 {formatManYen(finances.payroll)}</span>
      <strong className={room >= 0 ? 'market-budget__room' : 'market-budget__room--over'}>
        {roomText(room)}
      </strong>
      {foreignRoster && (
        <span>
          外国人登録 {foreignRoster.count}/{foreignRoster.limit}人
        </span>
      )}
      {done && done.names.length > 0 && (
        <span className="market-budget__signed">
          {done.label}：{done.names.join('、')}
        </span>
      )}
    </div>
  );
}
