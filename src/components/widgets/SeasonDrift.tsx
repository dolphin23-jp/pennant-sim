import type { CSSProperties } from 'react';

import type { DriftSeason } from './driftSeason';

/* Each kind but summer's light is one atlas cut from a generated sheet of separate pieces
   (docs/asset-credits.md). */

/** Pieces in each atlas, in the order they were cut. */
const ATLAS_PIECES: Readonly<Record<Exclude<DriftSeason, 'summer'>, number>> = {
  sakura: 30,
  green: 30,
  autumn: 29,
  snow: 30,
};

/** How many pieces are in the air at once. */
const PIECES = 14;

/**
 * The pieces, spread evenly across the card and staggered so they never fall in step; the
 * spread is fixed (not random) so a re-render does not reshuffle them. aria-hidden, and it
 * lets clicks through. The caller leaves it out when effects are reduced.
 */
export function SeasonDrift({ season }: { season: DriftSeason }) {
  const atlas = season === 'summer' ? 0 : ATLAS_PIECES[season];
  return (
    <div className={`season-drift season-drift--${season}`} aria-hidden="true">
      {Array.from({ length: PIECES }, (_, index) => {
        const piece = atlas ? (index * 7) % atlas : 0;
        return (
          <i
            key={index}
            style={
              {
                '--x': `${((index * 37) % 100) + 0.5}%`,
                '--delay': `${-((index * 1.37) % 9).toFixed(2)}s`,
                '--dur': `${9 + ((index * 5) % 7)}s`,
                '--size': `${12 + ((index * 11) % 13)}px`,
                '--drift': `${((index * 23) % 90) - 45}px`,
                '--spin': `${index % 2 ? 1 : -1}`,
                '--piece': atlas > 1 ? `${((piece / (atlas - 1)) * 100).toFixed(3)}%` : '0%',
              } as CSSProperties
            }
          />
        );
      })}
    </div>
  );
}
