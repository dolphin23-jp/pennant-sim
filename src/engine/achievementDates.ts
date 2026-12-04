import type { GameBoxScore } from './boxScore';
import { createBatterStats, createPitcherStats } from './stats';
import type { PlayerStats } from './types';

/**
 * One game's share of a player's season line, as far as a box score shows it: the counts a
 * milestone is measured in (hits, home runs, RBIs, steals, games; wins, saves, holds,
 * strikeouts, appearances). Fields a box does not carry stay zero.
 */
function gameIncrement(box: GameBoxScore, playerId: string): PlayerStats | null {
  const batter = box.batterLines.find((line) => line.playerId === playerId);
  if (batter) {
    return {
      ...createBatterStats(batter.name),
      g: 1,
      ab: batter.ab,
      r: batter.r,
      h: batter.h,
      d: batter.d,
      t: batter.t,
      hr: batter.hr,
      rbi: batter.rbi,
      bb: batter.bb,
      hbp: batter.hbp,
      k: batter.k,
      sb: batter.sb,
      cs: batter.cs,
    } as PlayerStats;
  }
  const pitcher = box.pitcherLines.find((line) => line.playerId === playerId);
  if (!pitcher) return null;
  const won = pitcher.decision === 'W' ? 1 : 0;
  return {
    ...createPitcherStats(pitcher.name),
    g: 1,
    gs: pitcher.role === 'start' ? 1 : 0,
    w: won,
    l: pitcher.decision === 'L' ? 1 : 0,
    sv: pitcher.decision === 'S' ? 1 : 0,
    hld: pitcher.decision === 'H' ? 1 : 0,
    rw: pitcher.role === 'relief' ? won : 0,
    ip3: pitcher.ip3,
    k: pitcher.k,
    h: pitcher.h,
    bb: pitcher.bb,
    er: pitcher.er,
  } as PlayerStats;
}

function addNumbers(total: PlayerStats, increment: PlayerStats): PlayerStats {
  const next = { ...total } as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(increment)) {
    if (typeof value !== 'number') continue;
    const current = next[key];
    next[key] = (typeof current === 'number' ? current : 0) + value;
  }
  return next as unknown as PlayerStats;
}

/**
 * The date of the game in which `read` of a player's running total first reached
 * `threshold`, starting from `before` and walking `boxes` in the order they were played.
 * Null when the boxes never take it there (the caller keeps its own date then).
 *
 * An advance of a week or a month detects milestones once at its end; this dates each one
 * to the game it happened in, the same date a game-by-game advance gives it.
 */
export function dateWhenReached(
  boxes: readonly GameBoxScore[],
  playerId: string,
  before: PlayerStats | undefined,
  read: (stats: PlayerStats) => number,
  threshold: number,
): string | null {
  let running: PlayerStats | undefined = before;
  for (const box of boxes) {
    const increment = gameIncrement(box, playerId);
    if (!increment) continue;
    running =
      running && running.type === increment.type ? addNumbers(running, increment) : increment;
    if (read(running) >= threshold) return box.date;
  }
  return null;
}
