import { useMemo } from 'react';

import { calcStandings } from '../../engine';
import type { ScheduleGame, StandingRecord, TeamKey } from '../../engine';
import { useGameState } from '../../state/gameState';
import { useLiveGameId } from './liveViewerContext';

/**
 * The schedule with the user's latest game read as not yet played, while the live viewer
 * replays it; any other schedule is returned as it is.
 */
export function hideLiveResult(
  schedule: ScheduleGame[],
  liveGameId: string | null,
  team: TeamKey | null,
): ScheduleGame[] {
  if (!liveGameId || !team) return schedule;
  const latest = schedule
    .filter((game) => game.played && (game.homeKey === team || game.awayKey === team))
    .sort((first, second) => second.date.localeCompare(first.date))[0];
  if (!latest || latest.id !== liveGameId) return schedule;
  return schedule.map((game) =>
    game.id === liveGameId ? { ...game, played: false, hs: null, as: null } : game,
  );
}

/**
 * The season as the screens behind the live viewer show it: while the user watches the game
 * just played, the header, the race and the latest-game card stay where they were before
 * it, so the replay keeps its suspense. `hiddenGameId` is that game, or null.
 */
export function useSpoilerFreeSeason(): {
  schedule: ScheduleGame[];
  standings: Record<TeamKey, StandingRecord>;
  hiddenGameId: string | null;
} {
  const game = useGameState();
  const liveGameId = useLiveGameId();
  return useMemo(() => {
    const schedule = hideLiveResult(game.season.schedule, liveGameId, game.playerTeam);
    return schedule === game.season.schedule
      ? { schedule, standings: game.standings, hiddenGameId: null }
      : { schedule, standings: calcStandings(schedule), hiddenGameId: liveGameId };
  }, [game.season.schedule, game.standings, game.playerTeam, liveGameId]);
}
