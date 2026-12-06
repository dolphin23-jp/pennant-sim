import { mergeStatLine } from './stats';
import type { YearlyRow } from './statsFormat';
import type { Player, PlayerStats } from './types';

/** 7d: a player who left for MLB and plays there, as every screen names the player. */
export const MLB_CHALLENGE_LABEL = 'メジャー挑戦中';

/** The player's line over the seasons in the majors (MLB通算); none without one. */
export function mlbCareerStats(player: Pick<Player, 'mlbStats'>): PlayerStats | undefined {
  let total: PlayerStats | undefined;
  for (const season of player.mlbStats ?? [])
    if (season.stats) total = mergeStatLine(total, season.stats);
  return total;
}

/**
 * 日米通算: an NPB career line and the player's MLB one together (the NPB line alone for a
 * player who never played in the majors). Records and rankings stay NPB's; 名球会 and the
 * career milestones count both, as NPB's own do.
 */
export function nichibeiCareerStats(
  npb: PlayerStats | undefined,
  player: Pick<Player, 'mlbStats'>,
): PlayerStats | undefined {
  const mlb = mlbCareerStats(player);
  if (!mlb || (npb && npb.type !== mlb.type)) return npb;
  return mergeStatLine(npb, mlb);
}

/** A milestone's count from the MLB seasons: what 日米通算 adds to the NPB count. */
export function mlbMilestoneValue(
  player: Pick<Player, 'mlbStats'> | undefined,
  kind: PlayerStats['type'],
  read: (stats: PlayerStats) => number,
): number {
  const mlb = player ? mlbCareerStats(player) : undefined;
  return mlb && mlb.type === kind ? read(mlb) : 0;
}

/** The MLB seasons in the majors as rows of the year-by-year table. */
export function mlbYearlyRows(player: Pick<Player, 'mlbStats'>): YearlyRow[] {
  return (player.mlbStats ?? [])
    .flatMap((season) =>
      season.stats
        ? [{ year: String(season.year), stats: season.stats, teamAbbreviation: 'MLB' }]
        : [],
    )
    .sort((first, second) => second.year.localeCompare(first.year));
}
