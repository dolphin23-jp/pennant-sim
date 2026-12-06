import { formatManYen } from '../../../engine';
import { roomText } from '../../../state/offseasonView';

export interface Finances {
  payroll: number;
  budget: number;
  reserve?: number;
  /** 金銭補償 received this winter (part of the reserve). */
  compensation?: number;
  /** 8b: borrowed from next winter's budget (part of the budget). */
  advance?: number;
}

/** 8b 前借り: borrow from next winter's budget, a step at a time, or pay it back while the
 * payroll still fits without it. */
export interface BudgetAdvanceControl {
  amount: number;
  maximum: number;
  step: number;
  /** What next winter's budget repays for the current amount, interest included. */
  repayment: number;
  interestRate: number;
  /** Why the amount cannot go up / down a step, or null. */
  raiseBlocker: string | null;
  lowerBlocker: string | null;
  onChange(amount: number): void;
}

/** What the reserve in the budget is made of: last season's carryover and this winter's
 * 補償金. */
function reserveNote({ reserve = 0, compensation = 0, advance = 0 }: Finances): string {
  const received = Math.min(Math.max(0, reserve), Math.max(0, compensation));
  const carried = Math.max(0, reserve) - received;
  const parts = [
    ...(carried > 0 ? [`繰越留保 ${formatManYen(carried)}`] : []),
    ...(received > 0 ? [`補償金 ${formatManYen(received)}`] : []),
    ...(advance > 0 ? [`前借り ${formatManYen(advance)}`] : []),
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
  advance,
}: {
  finances: Finances;
  foreignRoster?: { count: number; limit: number };
  /** 「獲得済み：…」 / 「成立：…」 */
  done?: { label: string; names: string[] };
  /** 8b: the 前借り, on the steps where money is spent. */
  advance?: BudgetAdvanceControl;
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
      {advance && <AdvanceRow advance={advance} />}
    </div>
  );
}

function AdvanceRow({ advance }: { advance: BudgetAdvanceControl }) {
  const interest = `利息${Math.round(advance.interestRate * 100)}%`;
  const reasons = [advance.raiseBlocker, advance.amount > 0 ? advance.lowerBlocker : null].filter(
    (reason): reason is string => Boolean(reason),
  );
  return (
    <div className="market-budget__advance" role="group" aria-label="来季予算からの前借り">
      <span>
        前借り <strong>{formatManYen(advance.amount)}</strong>（上限 {formatManYen(advance.maximum)}
        ）
      </span>
      <span className="market-budget__advance-buttons">
        <button
          type="button"
          className="market-offer__step"
          disabled={advance.amount <= 0 || advance.lowerBlocker !== null}
          onClick={() => advance.onChange(Math.max(0, advance.amount - advance.step))}
          aria-label={`前借りを${formatManYen(advance.step)}減らす`}
        >
          −
        </button>
        <button
          type="button"
          className="market-offer__step"
          disabled={advance.raiseBlocker !== null}
          onClick={() => advance.onChange(advance.amount + advance.step)}
          aria-label={`前借りを${formatManYen(advance.step)}増やす`}
        >
          ＋
        </button>
      </span>
      <span className="market-budget__advance-note">
        {advance.amount > 0
          ? `来オフに決まる予算から${formatManYen(advance.repayment)}（${interest}込み）を返します。`
          : `予算が足りないときは、来オフに決まる予算から前借りできます（${interest}）。`}
        {reasons.length > 0 && ` ${reasons.join(' ')}`}
      </span>
    </div>
  );
}
