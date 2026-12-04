/** Type declarations for `npb-targets.mjs`, which the plain-JS baseline scripts also import. */

export interface NpbTargetRange {
  readonly minimum: number;
  readonly target: number;
  readonly maximum: number;
}

export type NpbTargetMetric =
  | 'battingAverage'
  | 'era'
  | 'homeRuns'
  | 'doublesPerTeam'
  | 'triplesPerTeam'
  | 'walkRate'
  | 'stolenBaseAttemptsPerTeamGame'
  | 'stolenBaseSuccessRate'
  | 'stolenBaseLeader'
  | 'stolenBase20PlusCount'
  | 'sacrificeBuntsPerTeam'
  | 'battingAverage300PlusCount'
  | 'hitsLeader'
  | 'homeRuns30Plus'
  | 'homeRuns40Plus'
  | 'runsBattedIn100Plus'
  | 'era200MinusCount'
  | 'errorsPerTeam'
  | 'unearnedRunShare';

export declare const NPB_SCORING_TARGETS: Readonly<
  { reference: string } & Record<NpbTargetMetric, NpbTargetRange>
>;

export interface NpbTargetComparison extends NpbTargetRange {
  /** The measured value: a number, or the `mean` of a summary object; NaN when missing. */
  readonly value: number;
  readonly passed: boolean;
}

export interface NpbTargetEvaluation {
  passed: boolean;
  comparison: Record<NpbTargetMetric, NpbTargetComparison>;
}

/**
 * Checks each metric against its NPB range. A metric may be a plain number or a summary
 * object carrying a numeric `mean`; anything else counts as a miss.
 */
export declare function evaluateNpbScoringTargets(
  metrics: Readonly<Partial<Record<NpbTargetMetric, unknown>>>,
): NpbTargetEvaluation;
