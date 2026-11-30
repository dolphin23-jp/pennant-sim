import type { CSSProperties } from 'react';

/** Falling confetti over its positioned parent. Callers leave it out under 演出を控えめに;
 * the stylesheet also stills it for reduced motion. */
export function Confetti({ pieces = 48 }: { pieces?: number }) {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: pieces }, (_, index) => (
        <i
          key={index}
          style={
            {
              '--x': `${(index * 37) % 100}%`,
              '--delay': `${(index % 12) * 110}ms`,
              '--hue': `${(index * 47) % 360}`,
              '--drift': `${((index % 7) - 3) * 14}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
