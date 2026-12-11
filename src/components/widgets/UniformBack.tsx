import type { CSSProperties } from 'react';

import { uniformName } from './uniformName';

/**
 * A pinstriped home uniform seen from the back (a generated picture, docs/asset-credits.md)
 * with the player's name and number laid over it as text, so one picture serves every
 * player: the press conference, the retired number in its case, a farewell. Decorative:
 * aria-hidden, the caller says the name and number in words elsewhere. `size` is the width
 * in px; the height follows the picture.
 */
export function UniformBack({
  number,
  name,
  size = 200,
  className,
}: {
  number: number | string;
  name?: string;
  size?: number;
  className?: string;
}) {
  const label = name ? uniformName(name) : '';
  return (
    <div
      className={`uniform-back${className ? ` ${className}` : ''}`}
      style={{ '--uniform-w': `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      {label ? (
        <span className="uniform-back__name" data-long={label.length > 4 || undefined}>
          {label}
        </span>
      ) : null}
      <span className="uniform-back__number" data-digits={String(number).length}>
        {number}
      </span>
    </div>
  );
}
