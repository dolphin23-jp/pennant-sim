import { useId } from 'react';

import { TINFO } from '../../data';
import type { TeamKey } from '../../engine';

function ClubMotif({ teamKey, accent }: { teamKey: TeamKey; accent: string }) {
  switch (teamKey) {
    case 'giants':
      // Blazing diamond & three-point crown flame
      return (
        <g>
          <path
            d="M24 10 L30 19 L35 14 L33 26 L15 26 L13 14 L18 19 Z"
            fill={accent}
            opacity="0.95"
          />
          <polygon points="24,22 30,29 24,36 18,29" fill="#fff7e6" />
        </g>
      );
    case 'tigers':
      // Bold tiger chevron stripes & central diamond
      return (
        <g>
          <path d="M13 15 L24 21 L35 15 L35 19 L24 25 L13 19 Z" fill="#141414" opacity="0.88" />
          <path d="M14 23 L24 29 L34 23 L34 27 L24 33 L14 27 Z" fill="#141414" opacity="0.88" />
          <polygon points="24,11 28,16 24,21 20,16" fill="#fff8dc" />
        </g>
      );
    case 'baystars':
      // Radiant five-point polar star
      return (
        <polygon
          points="24,10 27.3,19.2 37,19.5 29.3,25.4 32,34.8 24,29.2 16,34.8 18.7,25.4 11,19.5 20.7,19.2"
          fill="#fff9e6"
        />
      );
    case 'dragons':
      // Soaring dragon crest spear & twin wings
      return (
        <g fill="#f0f4ff">
          <path d="M24 10 L28 22 L37 16 L32 28 L24 36 L16 28 L11 16 L20 22 Z" opacity="0.94" />
          <polygon points="24,15 26.5,24 24,31 21.5,24" fill={accent} />
        </g>
      );
    case 'carp':
      // Rising wave crest & crisp diamond core
      return (
        <g fill="#fff5f5">
          <path d="M12 27 C15 18, 22 13, 30 13 C26 17, 26 22, 33 23 C28 30, 19 33, 12 27 Z" />
          <circle cx="27" cy="19" r="2.4" fill={accent} />
        </g>
      );
    case 'swallows':
      // Swift swallow V-wings in flight
      return (
        <g>
          <path d="M10 15 L24 24 L38 15 L32 26 L24 23 L16 26 Z" fill="#ffffff" opacity="0.96" />
          <path d="M18 27 L24 36 L24 26 Z" fill="#8ae89d" />
          <path d="M30 27 L24 36 L24 26 Z" fill="#dffbe4" />
        </g>
      );
    case 'hawks':
      // Golden falcon sweeping wing
      return (
        <g fill="#1c1917">
          <path
            d="M11 26 C15 16, 25 12, 37 13 L30 19 L35 20 L26 25 L30 27 L17 33 Z"
            opacity="0.86"
          />
          <path d="M14 24 C18 17, 26 14, 35 14 L25 22 Z" fill="#fffbeb" />
        </g>
      );
    case 'eagles':
      // Spread imperial eagle wings with gold crown
      return (
        <g>
          <path d="M10 17 L20 21 L24 13 L28 21 L38 17 L33 28 L24 34 L15 28 Z" fill="#fde68a" />
          <polygon points="24,18 27,25 24,31 21,25" fill="#ffffff" />
        </g>
      );
    case 'marines':
      // Gull wing arc over harbor wave
      return (
        <g fill="#f8fafc">
          <path d="M10 22 Q18 13 24 21 Q30 13 38 22 Q30 18 24 26 Q18 18 10 22 Z" />
          <path d="M14 30 Q24 26 34 30 Q24 34 14 30 Z" opacity="0.75" />
        </g>
      );
    case 'lions':
      // Royal mane & diamond shield core
      return (
        <g>
          <path
            d="M24 10 L29 16 L36 14 L33 23 L36 29 L24 36 L12 29 L15 23 L12 14 L19 16 Z"
            fill="#e0f2fe"
            opacity="0.95"
          />
          <polygon points="24,16 28.5,23 24,30 19.5,23" fill={accent} />
        </g>
      );
    case 'buffaloes':
      // Charging golden bull horns
      return (
        <g fill="#fde68a">
          <path d="M11 14 C11 25, 17 30, 24 30 C31 30, 37 25, 37 14 C34 21, 29 23, 24 23 C19 23, 14 21, 11 14 Z" />
          <polygon points="24,22 28,29 24,35 20,29" fill="#fffbeb" />
        </g>
      );
    case 'fighters':
      // Seven-point northern polaris star
      return (
        <g>
          <polygon
            points="24,9 26.8,18.2 36,15.5 29.8,23 35,31 25.8,28.5 24,37 22.2,28.5 13,31 18.2,23 12,15.5 21.2,18.2"
            fill="#f8fafc"
          />
          <circle cx="24" cy="23" r="3" fill="#fde047" />
        </g>
      );
  }
}

/**
 * Original heraldic baseball club crest for all 12 franchises.
 * Pure geometric SVG (club-colored beveled shield, baseball seam details, and club motif).
 */
export function TeamCrest({
  teamKey,
  size = 38,
  className = '',
}: {
  teamKey: TeamKey;
  size?: number;
  className?: string;
}) {
  const uid = useId();
  const team = TINFO[teamKey];
  const shieldGrad = `${uid}-shield`;
  const rimGrad = `${uid}-rim`;
  const glossGrad = `${uid}-gloss`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={`team-crest ${className}`.trim()}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={rimGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff3c4" />
          <stop offset="50%" stopColor="#d4af37" />
          <stop offset="100%" stopColor="#8a681c" />
        </linearGradient>
        <linearGradient id={shieldGrad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={team.c} />
          <stop offset="100%" stopColor="#0a1014" />
        </linearGradient>
        <linearGradient id={glossGrad} x1="0" y1="0" x2="0.8" y2="0.9">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.34" />
          <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Outer gold-beveled baseball heraldic shield */}
      <path
        d="M24 3 L42 9.5 L40 27.5 C38.6 36.2 32.2 42.3 24 45.5 C15.8 42.3 9.4 36.2 8 27.5 L6 9.5 Z"
        fill={`url(#${rimGrad})`}
      />
      <path
        d="M24 5.4 L39.6 11 L37.8 27 C36.6 34.5 31 39.8 24 42.8 C17 39.8 11.4 34.5 10.2 27 L8.4 11 Z"
        fill={`url(#${shieldGrad})`}
      />
      {/* Subtle baseball stitching arcs */}
      <path
        d="M11.5 14 C15.5 21 15.5 28 13 34"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.22"
        strokeWidth="1.1"
        strokeDasharray="2 2"
      />
      <path
        d="M36.5 14 C32.5 21 32.5 28 35 34"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.22"
        strokeWidth="1.1"
        strokeDasharray="2 2"
      />

      <ClubMotif teamKey={teamKey} accent={team.c} />

      {/* Top broadcast glass sheen */}
      <path d="M24 5.4 L39.6 11 L38.6 20 L9.4 24 L8.4 11 Z" fill={`url(#${glossGrad})`} />
    </svg>
  );
}
