import type { BallparkArchetype } from '../../data/ballparks';
import type { LiveFrame, LiveGame } from './liveTimeline';

/*
 * Wave 6: what the live stage draws around the plays (live-stage.css). Each is read from the
 * frames shown so far, so nothing gives the rest of the game away; the park's light and the
 * summer shower have no record behind them and are only scenery, derived from the date.
 */

// --- サイクル安打 --------------------------------------------------------------

export type CycleHit = '1B' | '2B' | '3B' | 'HR';
export const CYCLE_HITS: readonly CycleHit[] = ['1B', '2B', '3B', 'HR'];
export const CYCLE_LABEL: Readonly<Record<CycleHit, string>> = {
  '1B': '単打',
  '2B': '二塁打',
  '3B': '三塁打',
  HR: '本塁打',
};

export interface CycleProgress {
  /** Each kind of hit the batter has today, in CYCLE_HITS order. */
  have: readonly boolean[];
  /** Kinds still missing, in CYCLE_HITS order. */
  missing: readonly CycleHit[];
  /** watch: two kinds; reach: one to go (サイクル王手); done: all four. */
  stage: 'watch' | 'reach' | 'done' | null;
}

/** The batter's kinds of hit among `frames` (the plays shown so far). One kind is no news, so
 * the stage starts at two. */
export function cycleProgress(frames: readonly LiveFrame[], batterId: string): CycleProgress {
  const got = new Set<string>();
  for (const frame of frames) if (frame.batterId === batterId) got.add(frame.result);
  const have = CYCLE_HITS.map((hit) => got.has(hit));
  const count = have.filter(Boolean).length;
  return {
    have,
    missing: CYCLE_HITS.filter((_, index) => !have[index]),
    stage: count >= 4 ? 'done' : count === 3 ? 'reach' : count === 2 ? 'watch' : null,
  };
}

// --- 投手交代 ----------------------------------------------------------------------

/** The pitcher who takes over at this play (the one who threw the side's previous play was
 * someone else), or null: the first pitcher of a side, or no change. */
export function reliefAt(game: LiveGame, index: number): { name: string } | null {
  const frame = game.frames[index];
  if (!frame) return null;
  for (let at = index - 1; at >= 0; at--) {
    const before = game.frames[at]!;
    if (before.battingTeam !== frame.battingTeam) continue;
    const was = before.pitcherId ?? before.pitcher;
    const now = frame.pitcherId ?? frame.pitcher;
    return was === now ? null : { name: frame.pitcher };
  }
  return null;
}

// --- 昼・夕・夜 / 雨 -------------------------------------------------------------

export type ParkLight = 'day' | 'dusk' | 'night';

/** A closed dome keeps its own light and stays dry; a glass roof lets the sky in but not the
 * rain; the open-air parks get both. */
export function parkSky(archetype: BallparkArchetype): 'indoor' | 'glass' | 'open' {
  return archetype === 'dome' ? 'indoor' : archetype === 'glassRoof' ? 'glass' : 'open';
}

/** Weekend games and the first game of a double-header start in daylight; everything else
 * is a night game (the record keeps no start time, so this is the usual pattern). */
export function startsInDaylight(date: string, doubleHeaderGame?: 1 | 2 | null): boolean {
  if (doubleHeaderGame === 1) return true;
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

/** The light over the park in an inning: a day game turns to dusk from the 7th and to night
 * from the 9th; a night game is lit from the start. Null under a closed dome. */
export function parkLight(
  archetype: BallparkArchetype,
  daylight: boolean,
  inning: number,
): ParkLight | null {
  if (parkSky(archetype) === 'indoor') return null;
  if (!daylight) return 'night';
  return inning >= 9 ? 'night' : inning >= 7 ? 'dusk' : 'day';
}

/** A small stable number from a string (FNV-1a), so the same game always looks the same. */
export function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Share of open-air games in the rainy season that get a passing shower, out of 100. */
export const SHOWER_PERCENT = 15;

/** A light shower over an open-air park in the rainy season (June and July), on about one
 * game in seven, chosen by the game's id. Only scenery: the game itself was played as it
 * was recorded. */
export function showerFalls(archetype: BallparkArchetype, date: string, gameId: string): boolean {
  if (parkSky(archetype) !== 'open') return false;
  const month = Number(date.slice(5, 7));
  if (month !== 6 && month !== 7) return false;
  return stableHash(gameId) % 100 < SHOWER_PERCENT;
}

// --- 本塁打の弾道 -------------------------------------------------------------

/** How high a home run's arc climbs above the straight line, in field units: each one its
 * own, from a liner just over the fence to a moonshot, chosen by the game and the play. */
export function homeRunLift(gameId: string, index: number): number {
  return 26 + (stableHash(`${gameId}:${index}`) % 17);
}
