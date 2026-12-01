import { useId } from 'react';

import type { Player, TeamKey } from '../../engine';
import { derivePortraitTraits } from './playerPortraitModel';

/**
 * Procedural baseball-card bust portrait (cap, club uniform pattern, athletic silhouette,
 * role accessories, and deterministic uniform number) generated from player attributes.
 */
export function PlayerPortrait({
  player,
  teamKey,
  size = 72,
  className = '',
}: {
  player: Player;
  teamKey?: TeamKey | null;
  size?: number;
  className?: string;
}) {
  const uid = useId();
  const {
    clubColor,
    skin,
    hair,
    jawStyle,
    hairFlow,
    hasEyeBlack,
    hasShades,
    hasBeard,
    pattern,
    numberText,
    tier,
  } = derivePortraitTraits(player, teamKey);

  const bgId = `${uid}-bg`;
  const frameId = `${uid}-frame`;
  const stripeId = `${uid}-stripe`;
  const clipId = `${uid}-clip`;

  const facePath =
    jawStyle === 0
      ? 'M33 40 L63 40 L61 58 C60 66 54 72 48 73 C42 72 36 66 35 58 Z'
      : jawStyle === 1
        ? 'M32 40 L64 40 L63 60 C62 68 56 72 48 72 C40 72 34 68 33 60 Z'
        : 'M33 40 L63 40 C64 56 59 71 48 72 C37 71 32 56 33 40 Z';

  return (
    <svg
      width={size}
      height={Math.round(size * 1.12)}
      viewBox="0 0 96 108"
      className={`player-portrait player-portrait--${tier} ${className}`.trim()}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={clubColor} stopOpacity="0.42" />
          <stop offset="65%" stopColor="#0f1814" />
          <stop offset="100%" stopColor="#080d0b" />
        </linearGradient>
        <linearGradient id={frameId} x1="0" y1="0" x2="1" y2="1">
          {tier === 'gold' ? (
            <>
              <stop offset="0%" stopColor="#fff4b8" />
              <stop offset="50%" stopColor="#eab308" />
              <stop offset="100%" stopColor="#854d0e" />
            </>
          ) : tier === 'silver' ? (
            <>
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="50%" stopColor="#94a3b8" />
              <stop offset="100%" stopColor="#475569" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor={clubColor} />
              <stop offset="100%" stopColor="#26382d" />
            </>
          )}
        </linearGradient>
        <pattern id={stripeId} width="6" height="6" patternUnits="userSpaceOnUse">
          <line x1="2" y1="0" x2="2" y2="6" stroke={clubColor} strokeWidth="1.1" opacity="0.55" />
        </pattern>
        <clipPath id={clipId}>
          <rect x="4" y="4" width="88" height="100" rx="8" />
        </clipPath>
      </defs>

      {/* Collector Card Outer Frame */}
      <rect x="1.5" y="1.5" width="93" height="105" rx="10" fill={`url(#${frameId})`} />
      <rect x="4" y="4" width="88" height="100" rx="8" fill="#0b120e" />

      <g clipPath={`url(#${clipId})`}>
        <rect x="4" y="4" width="88" height="100" fill={`url(#${bgId})`} />
        <circle cx="20" cy="20" r="6" fill="#fff8dc" opacity="0.12" />
        <circle cx="76" cy="20" r="6" fill="#fff8dc" opacity="0.12" />

        {hairFlow === 2 && (
          <path d="M31 46 C29 56 30 64 35 67 L61 67 C66 64 67 56 65 46 Z" fill={hair} />
        )}

        <rect x="41" y="66" width="14" height="14" rx="4" fill={skin} />
        <path d="M38 69 Q48 73 58 69 L58 75 Q48 78 38 75 Z" fill="rgb(0 0 0 / 16%)" />
        <polygon points="36,75 60,75 48,91" fill={clubColor} />

        {/* Home Uniform Shoulders & Torso */}
        <path d="M12 106 C14 84 25 76 38 74 L48 89 L58 74 C71 76 82 84 84 106 Z" fill="#f6f7f4" />
        {pattern === 'pinstripe' && (
          <path
            d="M12 106 C14 84 25 76 38 74 L48 89 L58 74 C71 76 82 84 84 106 Z"
            fill={`url(#${stripeId})`}
          />
        )}
        {pattern === 'shoulder' && (
          <>
            <path d="M12 106 C14 85 23 77 35 75 L31 106 Z" fill={clubColor} opacity="0.88" />
            <path d="M84 106 C82 85 73 77 61 75 L65 106 Z" fill={clubColor} opacity="0.88" />
          </>
        )}
        <path
          d="M38 74 L48 89 L58 74"
          fill="none"
          stroke={clubColor}
          strokeWidth={pattern === 'piping' ? '2.8' : '1.8'}
        />
        <line x1="48" y1="89" x2="48" y2="106" stroke="#cbd5e1" strokeWidth="1.2" />

        {!player.isP && player.pos === '捕手' && (
          <path
            d="M27 82 L36 76 L42 104 L24 104 Z M69 82 L60 76 L54 104 L72 104 Z"
            fill="#1e293b"
            opacity="0.72"
          />
        )}

        <text
          x="63"
          y="99"
          textAnchor="middle"
          fill={pattern === 'shoulder' ? '#0f172a' : clubColor}
          fontSize="12.5"
          fontWeight="900"
          fontFamily="var(--font-display, sans-serif)"
        >
          {numberText}
        </text>

        <ellipse cx="32.5" cy="51" rx="2.8" ry="5" fill={skin} />
        <ellipse cx="63.5" cy="51" rx="2.8" ry="5" fill={skin} />
        <path d={facePath} fill={skin} />

        {hairFlow >= 1 && (
          <>
            <path d="M33 41 L36 41 L35.5 53 L33.2 51 Z" fill={hair} />
            <path d="M63 41 L60 41 L60.5 53 L62.8 51 Z" fill={hair} />
          </>
        )}

        <path d="M33 40 L63 40 L62.5 46 Q48 43 33.5 46 Z" fill="rgb(0 0 0 / 22%)" />

        <path
          d="M38 48 Q42 46.8 45 48 M51 48 Q54 46.8 58 48"
          fill="none"
          stroke={hair}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        {hasShades ? (
          <g>
            <path d="M36 49 L60 49 L58 55 L50 55 L48 52 L46 55 L38 55 Z" fill="#0f172a" />
            <path d="M37.5 50.2 L46 50.2 L45 53.5 L38.5 53.5 Z" fill={clubColor} opacity="0.75" />
            <path d="M50 50.2 L58.5 50.2 L57.5 53.5 L51 53.5 Z" fill={clubColor} opacity="0.75" />
          </g>
        ) : (
          <g fill="#1c1917">
            <ellipse cx="41.5" cy="51.5" rx="1.7" ry="1.4" />
            <ellipse cx="54.5" cy="51.5" rx="1.7" ry="1.4" />
          </g>
        )}
        {hasEyeBlack && (
          <g fill="#18181b" opacity="0.82">
            <rect x="38" y="55" width="6" height="1.8" rx="0.9" />
            <rect x="52" y="55" width="6" height="1.8" rx="0.9" />
          </g>
        )}
        <path
          d="M48 51 L46.8 57.5 L49.4 58"
          fill="none"
          stroke="rgb(0 0 0 / 22%)"
          strokeWidth="1.3"
        />
        <path
          d="M44 63 Q48 64.6 52 63"
          fill="none"
          stroke="rgb(80 42 30 / 62%)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        {hasBeard && (
          <path
            d="M36 59 C37 67 42 71.5 48 72 C54 71.5 59 67 60 59 C58 65 54 68.5 48 69 C42 68.5 38 65 36 59 Z"
            fill={hair}
            opacity="0.42"
          />
        )}

        <path d="M31 40 C31 24 38 18 48 18 C58 18 65 24 65 40 Z" fill={clubColor} />
        <path d="M31 35 Q48 31 65 35 L65 40 L31 40 Z" fill="rgb(0 0 0 / 20%)" />
        <ellipse cx="48" cy="18" rx="2.4" ry="1.3" fill="#f8fafc" opacity="0.85" />
        <polygon points="48,24 52,29 48,34 44,29" fill="#fffbeb" opacity="0.95" />
        <path d="M29 40 Q48 34.5 67 40 Q48 43.5 29 40 Z" fill="#0f172a" />
        <path d="M30 39.5 Q48 35.2 66 39.5" fill="none" stroke={clubColor} strokeWidth="1.4" />
      </g>
    </svg>
  );
}
