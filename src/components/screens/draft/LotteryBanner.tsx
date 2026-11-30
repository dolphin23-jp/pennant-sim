import type { LotteryOutcome } from '../../../state/draftBoard';

/**
 * The result of the user's first-round nomination, won or lost. A contested one is drawn
 * first (抽選中…) and then revealed; with 演出を控えめに or the OS's reduced motion the
 * result shows at once (draft.css).
 */
export function LotteryBanner({ outcome }: { outcome: LotteryOutcome }) {
  const classes = [
    'draft-lottery',
    outcome.won ? 'draft-lottery--won' : 'draft-lottery--lost',
    outcome.contested && 'draft-lottery--contested',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} role="status">
      {outcome.contested && (
        <span className="draft-lottery__drum" aria-hidden="true">
          抽選中…
        </span>
      )}
      <div className="draft-lottery__result">
        <strong className="draft-lottery__headline">{outcome.headline}</strong>
        <span className="draft-lottery__detail">{outcome.detail}</span>
        {outcome.others.length > 0 && (
          <span className="draft-lottery__others">ほかの競合：{outcome.others.join('、')}</span>
        )}
      </div>
    </div>
  );
}
