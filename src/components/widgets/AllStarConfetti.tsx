import type { CSSProperties } from 'react';

import { allStarConfetti } from './seasonSignals';

/** How many pieces are in the air at once. */
const PIECES = 16;

/** Laid out once: the spread is fixed, so a re-render does not reshuffle it. */
const LAYOUT = allStarConfetti(PIECES);

/**
 * Star confetti drifting down the All-Star card, each piece a cell of confetti-stars.webp
 * (season-signals.css). aria-hidden, and it lets clicks through. The caller leaves it out
 * when effects are reduced.
 */
export function AllStarConfetti() {
  return (
    <div className="all-star-confetti" aria-hidden="true">
      {LAYOUT.map((piece, index) => (
        <i
          key={index}
          style={
            {
              '--piece': piece.piece,
              '--x': `${piece.x}%`,
              '--delay': `${piece.delay}s`,
              '--dur': `${piece.duration}s`,
              '--size': `${piece.size}px`,
              '--drift': `${piece.drift}px`,
              '--spin': piece.spin,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
