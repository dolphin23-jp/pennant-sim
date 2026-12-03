import { ACTIVE_ROSTER_BALANCE } from '../../../data';
import { assignActiveRoster } from '../../../engine';
import type { Player, TeamKey, Teams } from '../../../engine';
import { useGameState } from '../../../state/gameState';
import { nextGameDate } from '../../widgets/playerLines';
import { SquadBoard } from '../../widgets/SquadBoard';
import { TrainingPolicyBulkCard } from '../../widgets/TrainingPolicyBulkCard';

function withToggledActiveRoster(teams: Teams, teamKey: TeamKey, player: Player): Teams {
  const team = teams[teamKey];
  const nextActive = player.activeRoster === false;
  const activeTotal = [...team.pitchers, ...team.fielders].filter(
    (candidate) => candidate.activeRoster !== false,
  ).length;
  if (nextActive && activeTotal >= ACTIVE_ROSTER_BALANCE.limit) return teams;
  const updatePlayer = (candidate: Player): Player =>
    candidate.id === player.id ? { ...candidate, activeRoster: nextActive } : candidate;
  return {
    ...teams,
    [teamKey]: {
      ...team,
      fielders: team.fielders.map(updatePlayer),
      pitchers: team.pitchers.map(updatePlayer),
    },
  };
}

/** A full 一軍 trades one player for another: the total never passes the limit. */
function withSwappedActiveRoster(
  teams: Teams,
  teamKey: TeamKey,
  promoted: Player,
  demoted: Player,
): Teams {
  const team = teams[teamKey];
  if (promoted.activeRoster !== false || demoted.activeRoster === false) return teams;
  const updatePlayer = (candidate: Player): Player =>
    candidate.id === promoted.id
      ? { ...candidate, activeRoster: true }
      : candidate.id === demoted.id
        ? { ...candidate, activeRoster: false }
        : candidate;
  return {
    ...teams,
    [teamKey]: {
      ...team,
      fielders: team.fielders.map(updatePlayer),
      pitchers: team.pitchers.map(updatePlayer),
    },
  };
}

export function SquadTab() {
  const game = useGameState();
  if (!game.teams || !game.playerTeam) return null;

  const teams = game.teams;
  const playerTeam = game.playerTeam;

  return (
    <>
      <SquadBoard
        team={teams[playerTeam]}
        statsSource={game.accumulated}
        year={game.season.year}
        teamGamesPlayed={game.standings[playerTeam]?.g ?? 0}
        restDate={nextGameDate(game.season.schedule, playerTeam)}
        onSelectPlayer={game.selectPlayer}
        onSwap={(promoted, demoted) =>
          game.replaceTeams(withSwappedActiveRoster(teams, playerTeam, promoted, demoted), {
            autosave: true,
          })
        }
        onAutoAssign={() =>
          game.replaceTeams(
            { ...teams, [playerTeam]: assignActiveRoster(teams[playerTeam]) },
            { autosave: true },
          )
        }
        onToggleActive={(player) =>
          game.replaceTeams(withToggledActiveRoster(teams, playerTeam, player), {
            autosave: true,
          })
        }
      />
      <TrainingPolicyBulkCard
        team={teams[playerTeam]}
        onApply={(team) => game.replaceTeams({ ...teams, [playerTeam]: team }, { autosave: true })}
      />
    </>
  );
}
