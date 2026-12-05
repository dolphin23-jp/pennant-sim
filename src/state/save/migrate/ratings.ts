/**
 * Ratings an older build stored and this build reads differently. Each step runs once, on
 * a save from before it (`ratingsRevision` below it), and is deterministic: it draws no
 * random numbers, so a loaded game goes on exactly as one that was never saved.
 */
import { PLAYER_DEVELOPMENT_BALANCE } from '../../../data';
import type { PitchDefinition, Player } from '../../../engine';
import type { GameSaveData } from '../types';

/**
 * 1 (7a): each pitch's 制球 moves with the overall 制球. Before it, a pitch kept the 制球 it
 * was drafted with, which the at-bat model did not read; now the walks read it.
 */
export const RATINGS_REVISION = 1;

const clampRating = (value: number): number => {
  const { minimumRating, maximumRating } = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation;
  return Math.min(maximumRating, Math.max(minimumRating, Math.round(value)));
};

/**
 * A pitcher's pitches as if their 制球 had moved with his overall 制球 all along. A pitcher
 * is drafted with his fastball's 制球 around his 制球, and before 7a it never moved, so the
 * gap between them is how far his 制球 has moved since: every pitch moves by it (the
 * fastball then sits at his 制球). The same player is always given the same pitches.
 */
export function syncPitchCommand(player: Player): Player {
  const pitches = player.p?.pitches;
  const fastball = pitches?.find((pitch) => pitch.type === '直球');
  if (!player.isP || !pitches || !fastball || typeof player.p.ctrl !== 'number') return player;
  const shift = Math.round(player.p.ctrl - fastball.ctl);
  if (!shift) return player;
  return {
    ...player,
    p: {
      ...player.p,
      pitches: pitches.map((pitch): PitchDefinition => ({
        ...pitch,
        ctl: clampRating(pitch.ctl + shift),
      })),
    },
  };
}

function isPitcher(value: object): value is Player {
  const candidate = value as Partial<Player>;
  return candidate.isP === true && Array.isArray(candidate.p?.pitches);
}

/** `value` with every pitcher in it synced; parts with none are returned as they were. */
function syncEverywhere(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((entry) => {
      const synced = syncEverywhere(entry);
      if (synced !== entry) changed = true;
      return synced;
    });
    return changed ? next : value;
  }
  if (isPitcher(value)) return syncPitchCommand(value);
  let next: Record<string, unknown> | null = null;
  for (const [key, entry] of Object.entries(value)) {
    const synced = syncEverywhere(entry);
    if (synced === entry) continue;
    next ??= { ...(value as Record<string, unknown>) };
    next[key] = synced;
  }
  return next ?? value;
}

/**
 * The save with its ratings brought up to this build's. Players are found wherever the save
 * keeps them (the clubs, MLB, a winter in progress with its markets and draft), so a player
 * in two places is changed the same way in both.
 */
export function withCurrentRatings(legacy: Partial<GameSaveData>): Partial<GameSaveData> {
  const revision = Number(legacy.ratingsRevision ?? 0);
  if (revision >= RATINGS_REVISION) return legacy;
  return syncEverywhere(legacy) as Partial<GameSaveData>;
}
