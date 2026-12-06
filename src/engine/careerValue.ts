import type { BatterStats, FieldPosition, PitcherStats, PlayerStats } from './types';

/**
 * Player value from stat lines alone, so a retired player (no live Player, only his saved
 * yearly records) is measured the same way as an active one. Everything here is pure: no
 * random draws, no Player objects.
 */

/** The league rates a season is measured against. */
export interface SeasonEnvironment {
  onBase: number;
  slugging: number;
  era: number;
}

/** The fixed baseline the season honors have always used. */
export const HONOR_BASELINE: Readonly<SeasonEnvironment> = {
  onBase: 0.315,
  slugging: 0.38,
  era: 3.6,
};

/** Positional scarcity, in runs per full season, added to a hitter's value. */
const POSITION_BONUS: Readonly<Partial<Record<FieldPosition, number>>> = {
  捕手: 10,
  遊撃手: 7,
  二塁手: 4,
  中堅手: 4,
  三塁手: 2,
};

/** Runs per plate appearance for each point of (1.8 x on-base + slugging) above the league.
 * The honors use a generous weight that only has to rank hitters against hitters; a value
 * that hitters and pitchers share uses the usual wOBA-sized one. */
export const HONOR_BATTING_WEIGHT = 0.45;
const BATTING_WEIGHT = 0.3;

/** What a freely available bench player is worth below average: about 20 runs over a full
 * season of plate appearances (600) or innings (180). */
const REPLACEMENT_RUNS_PER_PA = 20 / 600;
const REPLACEMENT_RUNS_PER_INNING = 1 / 9;

/** Roughly ten runs make one win. */
export const RUNS_PER_WIN = 10;

const rate = (numerator: number, denominator: number) =>
  denominator > 0 ? numerator / denominator : 0;

const totalBases = (stats: BatterStats) => stats.s + stats.d * 2 + stats.t * 3 + stats.hr * 4;

/** Runs above an average hitter: on-base and slugging over playing time, the scarcity of
 * the position he played, and his base stealing. */
export function batterRunsAboveAverage(
  stats: BatterStats,
  position?: FieldPosition | null,
  environment: Readonly<SeasonEnvironment> = HONOR_BASELINE,
  weight = HONOR_BATTING_WEIGHT,
): number {
  const onBase = rate(stats.h + stats.bb + stats.hbp, stats.ab + stats.bb + stats.hbp + stats.sf);
  const slugging = rate(totalBases(stats), stats.ab);
  const batting =
    ((onBase - environment.onBase) * 1.8 + (slugging - environment.slugging)) * stats.pa * weight;
  const scarcity = (position ? (POSITION_BONUS[position] ?? 0) : 0) * (stats.pa / 600);
  return batting + scarcity + (stats.sb - stats.cs * 2) * 0.2;
}

/** Runs saved against an average pitcher, with a little credit for high-leverage work. */
export function pitcherRunsAboveAverage(
  stats: PitcherStats,
  environment: Readonly<SeasonEnvironment> = HONOR_BASELINE,
): number {
  const innings = stats.ip3 / 3;
  const era = rate(stats.er * 9, innings);
  return (environment.era - era) * (innings / 9) + stats.sv * 0.35 + stats.hld * 0.15;
}

/** League on-base, slugging and ERA from every stat line of one season. */
export function seasonEnvironment(lines: Iterable<PlayerStats>): SeasonEnvironment {
  let onBaseTimes = 0;
  let onBaseChances = 0;
  let bases = 0;
  let atBats = 0;
  let earnedRuns = 0;
  let outs = 0;
  for (const stats of lines) {
    if (stats.type === 'bat') {
      onBaseTimes += stats.h + stats.bb + stats.hbp;
      onBaseChances += stats.ab + stats.bb + stats.hbp + stats.sf;
      bases += totalBases(stats);
      atBats += stats.ab;
    } else {
      earnedRuns += stats.er;
      outs += stats.ip3;
    }
  }
  return {
    onBase: onBaseChances > 0 ? onBaseTimes / onBaseChances : HONOR_BASELINE.onBase,
    slugging: atBats > 0 ? bases / atBats : HONOR_BASELINE.slugging,
    era: outs > 0 ? (earnedRuns * 27) / outs : HONOR_BASELINE.era,
  };
}

/** One season's runs over a replacement-level player, measured against that season's
 * league: the runs behind seasonWinsAboveReplacement. */
export function seasonRunsAboveReplacement(
  stats: PlayerStats,
  environment: Readonly<SeasonEnvironment>,
  position?: FieldPosition | null,
): number {
  return stats.type === 'bat'
    ? batterRunsAboveAverage(stats, position, environment, BATTING_WEIGHT) +
        stats.pa * REPLACEMENT_RUNS_PER_PA
    : pitcherRunsAboveAverage(stats, environment) + (stats.ip3 / 3) * REPLACEMENT_RUNS_PER_INNING;
}

/**
 * One season's worth in wins over a replacement-level player, measured against that
 * season's league. A regular who is merely average is worth about two wins; a player who
 * never reached the first team is worth nothing, and a bad one can be worth less.
 */
export function seasonWinsAboveReplacement(
  stats: PlayerStats,
  environment: Readonly<SeasonEnvironment>,
  position?: FieldPosition | null,
): number {
  return seasonRunsAboveReplacement(stats, environment, position) / RUNS_PER_WIN;
}
