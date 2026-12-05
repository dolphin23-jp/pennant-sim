import {
  assignAllActiveRosters,
  createFictionalLeagueHistory,
  ensureAllTeamsJerseyNumbers,
  initSettledWorld,
  mainRandomState,
  random,
  registerExistingNames,
  restoreMainRandom,
  seedMainRandom,
  type RandomState,
} from '../engine';
import type { Player, Teams } from '../engine/types';

/** What a new game opens on, the same whichever club is chosen: the settled league, its
 * fictional twenty-year history and the opening rosters. */
export interface OpeningWorld {
  world: { teams: Teams; overseas: Player[] };
  history: ReturnType<typeof createFictionalLeagueHistory>;
  openingTeams: Teams;
}

export function buildOpeningWorld(current: {
  teams: Teams | null;
  overseasPlayers: Player[];
}): OpeningWorld {
  const world = current.teams
    ? { teams: current.teams, overseas: current.overseasPlayers }
    : initSettledWorld();
  // A fixed literal seed here would give every new game the same 20-year fictional
  // history (same legends, same past champions); it comes from the game's own stream, so
  // each world seed has its own history and the same seed makes the same one again.
  const history = createFictionalLeagueHistory(world.teams, {
    endYear: 2025,
    seasons: 20,
    seed: Math.floor(random() * 2 ** 31),
    legendsPerTeam: 2,
  });
  registerExistingNames(history.teams);
  const openingTeams = ensureAllTeamsJerseyNumbers(assignAllActiveRosters(history.teams), []);
  return { world, history, openingTeams };
}

/** The two long steps of making a world, for the progress shown meanwhile. */
export type WorldBuildStage = 'settling' | 'history';

/** A new world made from `seed`, with where the main stream got to: everything a new game
 * needs before its club is chosen. */
export interface BuiltWorld {
  seed: number;
  /** The settled league (twenty silent offseasons), numbered. */
  teams: Teams;
  overseas: Player[];
  opening: OpeningWorld;
  random: RandomState;
}

/**
 * Makes the world for `seed`: the settled league, then its history and opening rosters,
 * from one stream started at the seed. It takes seconds (8 on a slow phone), so the game
 * runs it in a Web Worker (worldBuilder.ts); the result is the same wherever it runs.
 */
export function buildNewWorld(
  seed: number,
  onStage: (stage: WorldBuildStage) => void = () => {},
): BuiltWorld {
  onStage('settling');
  seedMainRandom(seed);
  // Rosters after twenty silent offseasons, so the first decades play at the same talent
  // level as the rest of the world's history (see initSettledTeams).
  const settled = initSettledWorld();
  const teams = ensureAllTeamsJerseyNumbers(settled.teams, []);
  onStage('history');
  const opening = buildOpeningWorld({ teams, overseasPlayers: settled.overseas });
  const state = mainRandomState();
  if (!state) throw new Error('The main random stream was not running after the world build.');
  return { seed: seed >>> 0, teams, overseas: settled.overseas, opening, random: state };
}

/**
 * Takes up a world built elsewhere (the worker) as if it had been built here: the main
 * stream goes on from where the build left it, and new names keep clear of its players.
 */
export function adoptBuiltWorld(built: BuiltWorld): void {
  restoreMainRandom(built.random);
  registerExistingNames(built.opening.history.teams);
}
