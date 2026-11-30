import type {
  BaseState,
  PlateAppearanceResult,
  ScoredRun,
  ScoringEvent,
  Score,
  Side,
} from './types';

/** Expand a multi-run play into one scoring event per runner. */
export function progressiveScoringEvents(
  baseScore: Score,
  scoringSide: Side,
  runsBeforePlay: number,
  runsScored: readonly ScoredRun[],
): ScoringEvent[] {
  return runsScored.map((run, index) => {
    const halfInningRunsAfterEvent = runsBeforePlay + index + 1;
    return {
      scoringSide,
      chargedPitcherId: run.chargedPitcherId,
      homeScore: baseScore.home + (scoringSide === 'home' ? halfInningRunsAfterEvent : 0),
      awayScore: baseScore.away + (scoringSide === 'away' ? halfInningRunsAfterEvent : 0),
    };
  });
}

/**
 * Who answers for a runner on base: the pitcher charged if he scores, and whether an error
 * put him there or moved him up (his run is then unearned).
 */
export interface RunnerResponsibility {
  pitcherId: string;
  reachedOnError: boolean;
  advancedOnError?: boolean;
}

/**
 * The responsibility a batter takes on base. Normally it is the pitcher who faced him, and
 * his run is unearned only if he reached on an error. A batter safe on a play that retires
 * the lead runner instead (a fielder's choice, or a failed bunt with the lead runner forced)
 * takes that runner's place (rule 9.16(g)): he is charged to whoever put the retired runner
 * on and keeps how that runner got on, so a run the defence would not have allowed stays
 * unearned.
 */
export function batterRunnerResponsibility(
  play: {
    pitcherId: string;
    result: PlateAppearanceResult;
    forceOutAt?: 'second' | 'third';
    basesBefore: BaseState;
  },
  responsibilityOf: (runnerId: string) => RunnerResponsibility | undefined,
): RunnerResponsibility {
  const retired = play.forceOutAt ? play.basesBefore[play.forceOutAt === 'second' ? 0 : 1] : false;
  const replaced = typeof retired === 'object' ? responsibilityOf(retired.id) : undefined;
  return replaced
    ? { ...replaced }
    : { pitcherId: play.pitcherId, reachedOnError: play.result === 'E' };
}
