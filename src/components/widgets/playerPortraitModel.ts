import { TINFO } from '../../data';
import { calcOVR, effectiveOVR, isForeignPlayer, type Player, type TeamKey } from '../../engine';

/** Deterministic 32-bit FNV-1a hash so a player keeps the exact same bust & number forever. */
export function hashPlayerSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

const ACE_NUMBERS = [11, 14, 15, 16, 17, 18, 19, 21] as const;
const PITCHER_NUMBERS = [12, 13, 20, 22, 26, 28, 29, 30, 34, 41, 46, 47, 48, 54, 57, 65] as const;
const CATCHER_NUMBERS = [2, 10, 22, 27, 32, 37, 45, 52] as const;
const INFIELD_NUMBERS = [1, 3, 4, 5, 6, 7, 23, 25, 31, 33, 51, 55, 60] as const;
const OUTFIELD_NUMBERS = [0, 1, 7, 8, 9, 24, 38, 44, 50, 51, 55, 61] as const;

/** The number on the portrait's jersey: the player's own number (8b: a free agent's portrait
 * showed a made-up 8 for #63), or, for a player without one yet, one that suits the role. */
export function jerseyNumberFor(player: Player, ovr: number): string {
  if (player.jerseyNumber != null) return String(player.jerseyNumber);
  const h = hashPlayerSeed(`${player.id}:num`);
  if (player.isDev) {
    return String(120 + (h % 40));
  }
  if (player.isP) {
    if (player.role === '先発' && ovr >= 72) {
      return String(ACE_NUMBERS[h % ACE_NUMBERS.length]);
    }
    return String(PITCHER_NUMBERS[h % PITCHER_NUMBERS.length]);
  }
  if (player.pos === '捕手') return String(CATCHER_NUMBERS[h % CATCHER_NUMBERS.length]);
  if (player.pos === '左翼手' || player.pos === '中堅手' || player.pos === '右翼手') {
    return String(OUTFIELD_NUMBERS[h % OUTFIELD_NUMBERS.length]);
  }
  return String(INFIELD_NUMBERS[h % INFIELD_NUMBERS.length]);
}

export type JerseyPattern = 'pinstripe' | 'piping' | 'shoulder' | 'classic';

export function jerseyPatternFor(teamKey: TeamKey | null): JerseyPattern {
  switch (teamKey) {
    case 'tigers':
    case 'swallows':
    case 'marines':
      return 'pinstripe';
    case 'giants':
    case 'carp':
    case 'baystars':
      return 'piping';
    case 'hawks':
    case 'fighters':
    case 'eagles':
    case 'buffaloes':
      return 'shoulder';
    default:
      return 'classic';
  }
}

const DOMESTIC_SKIN = ['#f2cbb0', '#ecc0a1', '#e4b493', '#eab999'] as const;
const FOREIGN_SKIN = ['#f5d2b8', '#e5b38f', '#c98c63', '#8d5838', '#6e4228'] as const;
const DOMESTIC_HAIR = ['#1a1817', '#26201c', '#35281e', '#141416'] as const;
const FOREIGN_HAIR = ['#1e1a17', '#4a321f', '#7c5329', '#b5894a', '#2b1d14'] as const;

export interface PortraitTraits {
  clubColor: string;
  ovr: number;
  skin: string;
  hair: string;
  jawStyle: number;
  hairFlow: number;
  hasEyeBlack: boolean;
  hasShades: boolean;
  hasBeard: boolean;
  pattern: JerseyPattern;
  numberText: string;
  tier: 'gold' | 'silver' | 'standard';
}

export function derivePortraitTraits(player: Player, teamKey?: TeamKey | null): PortraitTraits {
  const resolvedTeam = teamKey ?? (player.tk && player.tk in TINFO ? (player.tk as TeamKey) : null);
  const clubColor = resolvedTeam ? TINFO[resolvedTeam].c : '#3b82f6';
  const ovr = player.isP ? calcOVR(player) : effectiveOVR(player, player.pos);
  const h = hashPlayerSeed(player.id);
  const foreign = isForeignPlayer(player);

  const skin = foreign
    ? FOREIGN_SKIN[h % FOREIGN_SKIN.length]!
    : DOMESTIC_SKIN[h % DOMESTIC_SKIN.length]!;
  const hair = foreign
    ? FOREIGN_HAIR[(h >>> 3) % FOREIGN_HAIR.length]!
    : DOMESTIC_HAIR[(h >>> 3) % DOMESTIC_HAIR.length]!;

  return {
    clubColor,
    ovr,
    skin,
    hair,
    jawStyle: (h >>> 6) % 3,
    hairFlow: (h >>> 8) % 3,
    hasEyeBlack: !player.isP && ((h >>> 10) % 4 === 0 || ovr >= 78),
    hasShades: !player.isP && (h >>> 12) % 7 === 0,
    hasBeard: (player.age >= 28 && (h >>> 14) % 4 === 0) || (foreign && (h >>> 14) % 2 === 0),
    pattern: jerseyPatternFor(resolvedTeam),
    numberText: jerseyNumberFor(player, ovr),
    tier: ovr >= 80 ? 'gold' : ovr >= 70 ? 'silver' : 'standard',
  };
}
