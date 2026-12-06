import { assignActiveRoster } from './activeRoster';
import { bullpenSelectionScore } from './pitcherUsage';
import { hashSeed, seededRandom } from './random';
import { bestLineup, effectiveOVR, topStarters } from './ratings';
import { createBatterStats, createPitcherStats } from './stats';
import type { AccumulatedStats, Player, Team, TeamKey, Teams } from './types';

// The opening world is built by twenty winters with no games between them
// (initSettledWorld). The growth that only a played season gives — the playing-time bonus, the
// ceilings that experience pushes up, the slower decline of a player who played a season —
// was missing from all twenty, so a new world opened below the level the played seasons
// then settle at, and its stars and its pitchers kept climbing for the first ten to twenty
// seasons (docs/improvement-proposals-2.md 1.1, case (a)). Each winter of the burn-in now
// grows its players on the playing time their place on the club would have given them: the
// lineup, the bench, the rotation and the bullpen, as the game picks them on opening day.

/** Where a player stands on the club's 一軍 for playing time. Ranks count from 1. */
export type PlayingTimeRole = 'lineup' | 'bench' | 'rotation' | 'bullpen';

export interface PlayingTimeSlot {
  role: PlayingTimeRole;
  rank: number;
}

/**
 * The club's 一軍 as the game registers it on opening day, ranked for playing time: the nine
 * of the best lineup by their overall, the other registered fielders, the rotation in its
 * order, and the bullpen by the score the manager picks relievers on. A player off the 一軍
 * has no slot.
 */
export function playingTimeSlots(team: Team): Map<string, PlayingTimeSlot> {
  const registered = assignActiveRoster(team);
  const slots = new Map<string, PlayingTimeSlot>();
  const lineup = bestLineup(registered)
    .map((player) => ({ player, rating: effectiveOVR(player, player._assignedPos ?? player.pos) }))
    .sort((first, second) => second.rating - first.rating);
  lineup.forEach(({ player }, index) => slots.set(player.id, { role: 'lineup', rank: index + 1 }));
  registered.fielders
    .filter((player) => player.activeRoster !== false && !slots.has(player.id))
    .sort((first, second) => effectiveOVR(second, second.pos) - effectiveOVR(first, first.pos))
    .forEach((player, index) => slots.set(player.id, { role: 'bench', rank: index + 1 }));
  topStarters(registered).forEach((player, index) =>
    slots.set(player.id, { role: 'rotation', rank: index + 1 }),
  );
  registered.pitchers
    .filter((player) => player.activeRoster !== false && !slots.has(player.id))
    .sort((first, second) => bullpenSelectionScore(second) - bullpenSelectionScore(first))
    .forEach((player, index) => slots.set(player.id, { role: 'bullpen', rank: index + 1 }));
  return slots;
}

/** Each slot's season, measured: the quantiles (10/30/50/70/90%) of what the slot played. */
interface SlotSeason {
  /** Plate appearances (fielders) or outs (pitchers). */
  volume: readonly number[];
  games: readonly number[];
}

/**
 * Measured on played seasons (3 worlds × 10 seasons, 360 club seasons, with the 7a/7b
 * rules): the slot each player held on opening day, and what that player had played by the
 * season's end, injuries, slumps and demotions included. Plate appearances and games for the
 * fielders, outs and games for the pitchers. The last entry of each role stands for every
 * rank past it (the bench's last is mostly the second catcher, who plays more than the
 * bench players ranked above).
 */
export const PLAYING_TIME_BY_SLOT: Record<PlayingTimeRole, readonly SlotSeason[]> = {
  lineup: [
    { volume: [556, 605, 626, 643, 666], games: [127, 136, 142, 143, 143] },
    { volume: [556, 604, 628, 644, 664], games: [126, 135, 142, 143, 143] },
    { volume: [518, 589, 619, 642, 666], games: [124, 135, 141, 143, 143] },
    { volume: [475, 571, 610, 628, 658], games: [121, 134, 140, 143, 143] },
    { volume: [417, 543, 582, 606, 639], games: [119, 133, 139, 142, 143] },
    { volume: [308, 496, 548, 582, 621], games: [104, 130, 137, 142, 143] },
    { volume: [245, 429, 511, 557, 593], games: [91, 123, 134, 141, 143] },
    { volume: [172, 343, 439, 507, 562], games: [77, 116, 130, 139, 143] },
    { volume: [113, 265, 380, 431, 512], games: [63, 109, 126, 135, 143] },
  ],
  bench: [
    { volume: [60, 123, 196, 321, 478], games: [36, 71, 91, 110, 133] },
    { volume: [18, 66, 108, 165, 337], games: [17, 38, 62, 86, 111] },
    { volume: [2, 19, 53, 112, 333], games: [3, 20, 41, 71, 110] },
    { volume: [1, 10, 32, 77, 226], games: [2, 11, 30, 55, 89] },
    { volume: [0, 5, 20, 49, 147], games: [0, 7, 20, 42, 80] },
    { volume: [0, 3, 14, 43, 167], games: [0, 5, 15, 40, 83] },
    { volume: [0, 7, 40, 143, 211], games: [1, 10, 30, 67, 105] },
  ],
  rotation: [
    { volume: [442, 476, 498, 525, 552], games: [23, 24, 24, 24, 24] },
    { volume: [406, 436, 459, 483, 512], games: [23, 24, 24, 24, 24] },
    { volume: [389, 419, 437, 457, 489], games: [23, 23, 24, 24, 25] },
    { volume: [364, 406, 429, 447, 478], games: [22, 23, 24, 24, 25] },
    { volume: [264, 372, 408, 428, 451], games: [16, 23, 24, 24, 25] },
    { volume: [99, 232, 356, 393, 441], games: [6, 14, 22, 23, 24] },
  ],
  bullpen: [
    { volume: [105, 149, 170, 190, 237], games: [35, 46, 52, 56, 62] },
    { volume: [89, 106, 134, 167, 215], games: [29, 35, 45, 55, 63] },
    { volume: [73, 88, 104, 132, 198], games: [24, 29, 33, 41, 58] },
    { volume: [60, 78, 91, 113, 177], games: [18, 25, 29, 34, 52] },
    { volume: [54, 71, 82, 99, 170], games: [13, 21, 24, 29, 47] },
    { volume: [49, 68, 78, 88, 168], games: [11, 19, 22, 26, 37] },
    { volume: [45, 66, 75, 86, 161], games: [9, 18, 21, 24, 35] },
    { volume: [47, 62, 70, 83, 151], games: [13, 17, 20, 23, 35] },
    { volume: [50, 62, 72, 88, 177], games: [14, 18, 21, 27, 49] },
  ],
};

function slotSeason(slot: PlayingTimeSlot): SlotSeason | undefined {
  const table = PLAYING_TIME_BY_SLOT[slot.role];
  return table[Math.min(slot.rank, table.length) - 1];
}

/**
 * The season each club's 一軍 would have played, for the burn-in's growth: each player draws
 * one of the slot's measured quantiles, from a seed of the player's own (the game's random stream is left
 * alone). Players off the 一軍, and slots that play nothing, get no line, as in a played
 * season.
 */
export function estimatedPlayingTime(teams: Teams, year: number): AccumulatedStats {
  const stats: AccumulatedStats = {};
  for (const teamKey of Object.keys(teams) as TeamKey[]) {
    const team = teams[teamKey];
    const byId = new Map<string, Player>(
      [...team.pitchers, ...team.fielders].map((player) => [player.id, player]),
    );
    for (const [id, slot] of playingTimeSlots(team)) {
      const player = byId.get(id);
      const season = slotSeason(slot);
      if (!player || !season) continue;
      const draw = seededRandom(hashSeed(`${id}:burn-in:${year}`))();
      const index = Math.min(season.volume.length - 1, Math.floor(draw * season.volume.length));
      const volume = Math.round(season.volume[index] ?? 0);
      const games = Math.round(season.games[index] ?? 0);
      if (volume <= 0 && games <= 0) continue;
      if (player.isP) stats[id] = { ...createPitcherStats(player.name), g: games, ip3: volume };
      else stats[id] = { ...createBatterStats(player.name), g: games, pa: volume };
    }
  }
  return stats;
}
