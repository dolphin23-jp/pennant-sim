import type { CSSProperties } from 'react';

/** Pieces cut from the generated confetti sheet into confetti-atlas.webp, one cell each. */
const ATLAS_PIECES = 33;

/** Falling confetti over its positioned parent: foil stars, streamers and paper cut from a
 * generated sheet, each piece its own size, spin and speed. Callers leave it out under
 * 演出を控えめに; the stylesheet also stills it for reduced motion. */
export function Confetti({ pieces = 48 }: { pieces?: number }) {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: pieces }, (_, index) => {
        const piece = (index * 7) % ATLAS_PIECES;
        return (
          <i
            key={index}
            style={
              {
                '--x': `${(index * 37) % 100}%`,
                '--delay': `${(index % 12) * 110 + (index % 5) * 40}ms`,
                '--drift': `${((index % 7) - 3) * 22}px`,
                '--piece': `${(piece / (ATLAS_PIECES - 1)) * 100}%`,
                '--size': `${12 + ((index * 13) % 13)}px`,
                '--spin': `${(index % 2 ? 1 : -1) * (300 + ((index * 53) % 420))}deg`,
                '--fall': `${2.7 + (index % 5) * 0.32}s`,
              } as CSSProperties
            }
          />
        );
      })}
    </div>
  );
}
