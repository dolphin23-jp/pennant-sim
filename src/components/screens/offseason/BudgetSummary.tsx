import { formatManYen } from '../../../engine';
import { roomText } from '../../../state/offseasonView';

export interface Finances {
  payroll: number;
  budget: number;
  reserve?: number;
  /** 金銭補償 received this winter (part of the reserve). */
  compensation?: number;
}

/** What the reserve in the budget is made of: last season's carryover and this winter's
 * 補償金. */
function reserveNote({ reserve = 0, compensation = 0 }: Finances): string {
  if (reserve <= 0) return '';
  const received = Math.min(reserve, Math.max(0, compensation));
  const carried = reserve - received;
  const parts = [
    ...(carried > 0 ? [`繰越留保 ${formatManYen(carried)}`] : []),
    ...(received > 0 ? [`補償金 ${formatManYen(received)}`] : []),
  ];
  return parts.length ? `（うち${parts.join('・')}）` : '';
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
      <span>
        実質予算 {formatManYen(finances.budget)}
        {reserveNote(finances)}
      </span>
      <span title="契約が切れた選手は、契約更改で見込まれる年俸で数えています">
        来季の年俸総額 {formatManYen(finances.payroll)}（更改見込みを含む）
      </span>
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
