// Metric definitions shared by the measurement scripts (balance-new-engine, franchise-drift),
// so a metric with the same name means the same thing in every report. They follow the NPB
// and standard scorer definitions.
import type { BatterStats, PitcherStats } from '../src/engine/index';

const ratio = (numerator: number, denominator: number): number =>
  denominator > 0 ? numerator / denominator : 0;

const total = <T>(lines: readonly T[], value: (line: T) => number): number =>
  lines.reduce((sum, line) => sum + value(line), 0);

/**
 * Batting average on balls in play, pooled over the given batting lines:
 * (H − HR) / (AB − K − HR + SF). Sacrifice flies are balls in play, so they belong in the
 * denominator.
 */
export function babip(lines: readonly BatterStats[]): number {
  return ratio(
    total(lines, (line) => line.h - line.hr),
    total(lines, (line) => line.ab - line.k - line.hr + line.sf),
  );
}

/** One batter's BABIP, by the same definition. */
export const lineBabip = (line: BatterStats): number => babip([line]);

/** Earned run average: earned runs per nine innings (27 outs). */
export const earnedRunAverage = (line: PitcherStats): number => ratio(line.er * 27, line.ip3);

/** The "sub-2.00 ERA" line: an ERA of exactly 2.00 is not under it. */
export const ERA_UNDER_TWO = 2;

/** How many of the given (qualified) pitchers finished with an ERA under 2.00. */
export function eraUnderTwoCount(qualifiedPitchers: readonly PitcherStats[]): number {
  return qualifiedPitchers.filter((line) => earnedRunAverage(line) < ERA_UNDER_TWO).length;
}
