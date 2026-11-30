import { useMemo } from 'react';

import { useGameState } from '../../state/gameState';
import {
  buildCrownRace,
  buildSeasonPaceWatch,
  type CrownRaceEntry,
  type PaceSource,
  type SeasonPaceEntry,
} from '../../state/recordPace';

/** The pace watch and the crown race, from the live season. */
export function useSeasonPace(): { pace: SeasonPaceEntry[]; crowns: CrownRaceEntry[] } {
  const game = useGameState();
  const source: PaceSource = useMemo(
    () => ({
      teams: game.teams,
      standings: game.standings,
      leagueAccumulated: game.leagueAccumulated,
      yearlyStats: game.yearlyStats,
    }),
    [game.teams, game.standings, game.leagueAccumulated, game.yearlyStats],
  );
  return useMemo(
    () => ({ pace: buildSeasonPaceWatch(source), crowns: buildCrownRace(source) }),
    [source],
  );
}
