import type { GameBoxScore, GameSummary } from './boxScore';
import type { PitcherPlanInput } from './pitcherPlan';
import { skipGames, type CalendarBreakHook } from './season';
import type { TeamTactics } from './tactics';
import type { AccumulatedStats, ScheduleGame, TeamKey, Teams } from './types';

export function skipGamesWithPitcherPlan(
  schedule: ScheduleGame[],
  teams: Teams,
  rotationNumbers: Record<TeamKey, number>,
  playerTeam: TeamKey,
  mode: 'next' | 'week' | 'month' | 'season',
  accumulatedStats: AccumulatedStats = {},
  pitcherPlan: PitcherPlanInput = { rotationOrder: [], closerPriority: [] },
  seasonStatsSoFar: AccumulatedStats = {},
  manageUserRoster = false,
  userLineup: import('./types').Player[] | null = null,
  userTactics: TeamTactics | null = null,
  /** Shared across the calls of a run played in parts (see skipGames). */
  rosterReviews?: Map<TeamKey, string>,
  /** Runs once in the skip, before the first game on or after its date (the All-Star break). */
  breakHook: CalendarBreakHook | null = null,
): {
  sched: ScheduleGame[];
  rotN: Record<TeamKey, number>;
  distStats: AccumulatedStats;
  leagueDistStats: AccumulatedStats;
  gameSummaries: Record<string, GameSummary>;
  gameBoxScores: Record<string, GameBoxScore>;
  narrativeEvents: import('../narrative/types').NarrativeEvent[];
  playLogs: Record<string, import('./playLog').GamePlayLog>;
} {
  const hasPlan = pitcherPlan.rotationOrder.length > 0 || pitcherPlan.closerPriority.length > 0;
  return skipGames(
    schedule,
    teams,
    rotationNumbers,
    playerTeam,
    mode,
    accumulatedStats,
    seasonStatsSoFar,
    hasPlan ? pitcherPlan : null,
    manageUserRoster,
    userLineup,
    userTactics,
    rosterReviews,
    breakHook,
  );
}
