import type { CSSProperties } from 'react';

import { formatManYen } from '../../../engine';
import { salaryGlyphs, salaryTrend, slotReel } from '../../widgets/ceremonyModel';

/**
 * 契約更改: next season's salary on the contract desk, rolled up like a slot machine. Each
 * digit is a reel that spins and stops on its figure, the reels stopping one after another
 * from the left and the rows one after another down the table; the units (億, 万円) stand
 * still. The amount then takes the colour of the change: gold for a raise, blue for a cut
 * (ceremony.css). The figure is read as text, never as the reels. Under reduced effects the
 * stylesheet stops the reels where they land (their resting place is the figure), so this
 * needs no settings and renders the same outside the app's providers.
 */
export function SalaryRoll({
  value,
  previous,
  row,
}: {
  /** Next season's salary (万円). */
  value: number;
  /** This season's, for the colour. */
  previous: number;
  /** The row's place in its table, which staggers the rolls. */
  row: number;
}) {
  const text = formatManYen(value);
  const className = `salary-roll salary-roll--${salaryTrend(previous, value)}`;

  const glyphs = salaryGlyphs(text);
  const reels = glyphs.filter((glyph) => glyph.kind === 'digit').length;
  return (
    <span
      className={`${className} salary-roll--rolling`}
      style={{ '--row': Math.min(row, 10), '--reels': reels } as CSSProperties}
    >
      <span className="visually-hidden">{text}</span>
      <span className="salary-roll__glyphs" aria-hidden="true">
        {glyphs.map((glyph, index) => {
          if (glyph.kind === 'text')
            return (
              <span key={index} className="salary-roll__unit">
                {glyph.text}
              </span>
            );
          const reel = slotReel(glyph.digit, glyph.column);
          return (
            <span
              key={index}
              className="salary-roll__reel"
              style={{ '--col': glyph.column, '--stop': reel.stop } as CSSProperties}
            >
              <span className="salary-roll__strip">{reel.cells.join('\n')}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
