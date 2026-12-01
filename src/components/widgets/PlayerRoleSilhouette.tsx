/**
 * Subtle vector athletic silhouette watermark for PlayerDetailModal headers.
 * Chooses pitcher delivery, catcher crouch, agile infielder, or home-run follow-through.
 */
export function PlayerRoleSilhouette({
  isPitcher,
  pos,
  color = 'currentColor',
}: {
  isPitcher: boolean;
  pos?: string;
  color?: string;
}) {
  const variant = isPitcher
    ? 'pitcher'
    : pos === '捕手'
      ? 'catcher'
      : pos === '二塁手' || pos === '遊撃手' || pos === '三塁手'
        ? 'infielder'
        : 'slugger';

  return (
    <svg
      viewBox="0 0 96 96"
      className="player-modal__silhouette"
      style={{ color }}
      aria-hidden="true"
      focusable="false"
    >
      {/* Faint diamond ring backdrop */}
      <polygon
        points="48,10 86,48 48,86 10,48"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        opacity="0.28"
      />
      {variant === 'pitcher' && (
        <g fill="currentColor">
          <circle cx="52" cy="20" r="6.5" />
          {/* High leg-kick & extended glove/throwing arm */}
          <path d="M46 28 L60 30 L76 22 L78 27 L61 36 L58 52 L72 78 L65 81 L51 56 L42 52 L30 40 L34 35 L45 44 L46 35 L24 33 L24 27 Z" />
          <circle cx="79" cy="20" r="2.8" />
        </g>
      )}
      {variant === 'catcher' && (
        <g fill="currentColor">
          <circle cx="48" cy="24" r="7" />
          {/* Framing crouch with catcher's mitt */}
          <path d="M36 33 L60 33 L68 48 L60 54 L66 74 L58 77 L50 58 L46 58 L38 77 L30 74 L36 54 L26 46 Z" />
          <ellipse cx="24" cy="45" rx="6.5" ry="5.5" />
        </g>
      )}
      {variant === 'infielder' && (
        <g fill="currentColor">
          <circle cx="54" cy="22" r="6.2" />
          {/* Dynamic across-the-diamond throw */}
          <path d="M46 30 L62 32 L76 24 L79 29 L62 39 L56 53 L71 76 L64 80 L49 58 L37 64 L26 78 L20 74 L32 57 L43 49 L39 38 L24 42 L22 36 Z" />
        </g>
      )}
      {variant === 'slugger' && (
        <g fill="currentColor">
          <circle cx="44" cy="22" r="6.3" />
          {/* Classic high follow-through home run swing + bat */}
          <path d="M52 26 L78 10 L81 14 L55 31 Z" opacity="0.92" />
          <path d="M38 30 L53 29 L60 38 L53 53 L66 78 L59 81 L46 57 L36 60 L29 80 L22 77 L30 53 L36 42 Z" />
        </g>
      )}
    </svg>
  );
}
