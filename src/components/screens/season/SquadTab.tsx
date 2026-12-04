import {
  assignActiveRoster,
  rosterMoveDate,
  swapActiveRoster,
  toggleActiveRoster,
} from '../../../engine';
import type { TeamKey, Teams } from '../../../engine';
import { useGameState } from '../../../state/gameState';
import { nextGameDate } from '../../widgets/playerLines';
import { SquadBoard } from '../../widgets/SquadBoard';
import { TrainingPolicyBulkCard } from '../../widgets/TrainingPolicyBulkCard';

/** The user's club after a move, or as it was when the move is refused. */
function withMove(
  teams: Teams,
  teamKey: TeamKey,
  moved: ReturnType<typeof toggleActiveRoster>,
): Teams {
  return 'team' in moved ? { ...teams, [teamKey]: moved.team } : teams;
}

export function SquadTab() {
  const game = useGameState();
  if (!game.teams || !game.playerTeam) return null;

  const teams = game.teams;
  const playerTeam = game.playerTeam;
  const farmStats = game.farm?.stats ?? {};
  // Moves made now count from the next game; before the first and after the last, they
  // are free.
  const moveDate = rosterMoveDate(game.season.schedule, playerTeam);

  return (
    <>
      <SquadBoard
        team={teams[playerTeam]}
        statsSource={game.accumulated}
        farmStats={farmStats}
        moveDate={moveDate}
        year={game.season.year}
        teamGamesPlayed={game.standings[playerTeam]?.g ?? 0}
        restDate={nextGameDate(game.season.schedule, playerTeam)}
        onSelectPlayer={game.selectPlayer}
        onSwap={(promoted, demoted) =>
          game.replaceTeams(
            withMove(
              teams,
              playerTeam,
              swapActiveRoster(teams[playerTeam], promoted.id, demoted.id, moveDate),
            ),
            { autosave: true },
          )
        }
        onAutoAssign={() =>
          game.replaceTeams(
            {
              ...teams,
              [playerTeam]: assignActiveRoster(teams[playerTeam], {
                date: moveDate,
                farm: game.farm ? farmStats : null,
              }),
            },
            { autosave: true },
          )
        }
        onToggleActive={(player) =>
          game.replaceTeams(
            withMove(teams, playerTeam, toggleActiveRoster(teams[playerTeam], player.id, moveDate)),
            { autosave: true },
          )
        }
      />
      <TrainingPolicyBulkCard
        team={teams[playerTeam]}
        onApply={(team) => game.replaceTeams({ ...teams, [playerTeam]: team }, { autosave: true })}
      />
    </>
  );
}
