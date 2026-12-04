import { statItems } from '../../../engine';
import type { FieldingContext, PlayerStats } from '../../../engine';
import { EmptyState, TermTooltip } from '../../ui';

/** A season's or a career's numbers as a grid of labelled figures. */
export function StatGrid({
  stats,
  context,
}: {
  stats: PlayerStats | undefined;
  context?: FieldingContext;
}) {
  const items = statItems(stats, context);
  if (!items.length) return <EmptyState>記録された成績はありません。</EmptyState>;
  return (
    <dl className="stat-grid">
      {items.map((item, index) => (
        <div key={`${item.label}-${item.value}-${index}`}>
          <dt>
            {item.description ? (
              <TermTooltip term={item.label} description={item.description} />
            ) : (
              item.label
            )}
          </dt>
          <dd
            className={item.elite ? 'stat-value--elite' : item.power ? 'metric-power' : undefined}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
