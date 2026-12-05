import { FREE_AGENCY_BALANCE, PLAYER_DEVELOPMENT_BALANCE } from '../data';
import { rehabGamesFor } from './farmLeague';
import { applyInSeasonAwakening, growthParameters as developmentParameters } from './growth';
import { fielderInjuryMultiplier } from './pitcherUsage';
import { clamp, random, randomChoice, randomInt } from './random';
import type {
  GrowthChange,
  InjuryEvent,
  Player,
  PostGameEvents,
  Team,
  TeamKey,
  Teams,
} from './types';

function recoverPlayer(player: Player): Player {
  const remaining = player.injuryDays ?? 0;
  if (remaining <= 0) return player;
  const nextDays = Math.max(0, remaining - 1);
  // Healed in the farm after a longer injury: a few rehab games there come first.
  const rehab =
    nextDays === 0 && player.activeRoster === false ? rehabGamesFor(player.injurySeverity) : 0;
  return {
    ...player,
    injuryDays: nextDays,
    injurySeverity: nextDays > 0 ? player.injurySeverity : undefined,
    ...(rehab > 0 ? { rehabGames: rehab } : {}),
  };
}

/**
 * A player after the winter off: injuries heal by the winter's recovery
 * (PLAYER_DEVELOPMENT_BALANCE.injury.winterRecoveryGames, longer than any injury), and the
 * fatigue, the run of starts behind the plate and the form of the last games are gone, as are
 * the season's registration moves and rehab (every club registers afresh for opening day).
 * The same object when there is nothing to rest.
 */
export function restPlayerOverWinter(player: Player): Player {
  const injury = player.injuryDays ?? 0;
  if (
    injury <= 0 &&
    !player.fatigue &&
    !player.catcherStreak &&
    !player.form &&
    !player.postingRefused &&
    !player.demotedOn &&
    !player.rehabGames
  )
    return player;
  const injuryDays = Math.max(0, injury - PLAYER_DEVELOPMENT_BALANCE.injury.winterRecoveryGames);
  const { postingRefused, demotedOn: _demoted, rehabGames: _rehab, ...rest } = player;
  void _demoted;
  void _rehab;
  return {
    ...rest,
    injuryDays,
    injurySeverity: injuryDays > 0 ? player.injurySeverity : undefined,
    fatigue: 0,
    catcherStreak: 0,
    // A player kept home against their wish opens the season out of sorts.
    form: postingRefused ? FREE_AGENCY_BALANCE.postingRefusalForm : 0,
  };
}

/** Every club after the winter off (restPlayerOverWinter); unchanged clubs keep their
 * object. */
export function restTeamsOverWinter(teams: Teams): Teams {
  let changed = false;
  const next = { ...teams };
  for (const key of Object.keys(teams) as TeamKey[]) {
    const team = teams[key];
    const pitchers = team.pitchers.map(restPlayerOverWinter);
    const fielders = team.fielders.map(restPlayerOverWinter);
    if (
      pitchers.every((player, index) => player === team.pitchers[index]) &&
      fielders.every((player, index) => player === team.fielders[index])
    )
      continue;
    changed = true;
    next[key] = { ...team, pitchers, fielders };
  }
  return changed ? next : teams;
}

function chooseSeverity(): NonNullable<Player['injurySeverity']> {
  const roll = random(),
    weights = PLAYER_DEVELOPMENT_BALANCE.injury.severityWeights;
  if (roll < weights.light) return 'light';
  if (roll < weights.light + weights.mid) return 'mid';
  return 'heavy';
}

export function applyHeavyPermanentLoss(player: Player): {
  player: Player;
  changes: GrowthChange[];
} {
  const balance = PLAYER_DEVELOPMENT_BALANCE.injury.heavyPermanentLoss,
    candidates = developmentParameters(player).filter(
      (parameter) => typeof player.p[parameter] === 'number',
    ),
    params = { ...player.p },
    changes: GrowthChange[] = [],
    count = randomInt(balance.parameterMinimum, balance.parameterMaximum);
  for (let index = 0; index < count && candidates.length; index += 1) {
    const selected = randomChoice(candidates),
      selectedIndex = candidates.indexOf(selected);
    candidates.splice(selectedIndex, 1);
    const before = Number(params[selected] ?? 50),
      loss = randomInt(balance.amountMinimum, balance.amountMaximum),
      // A loss takes the rating down from where it is: a 115 loses a point or two, not
      // everything above 99.
      after = Math.max(
        PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.minimumRating,
        before - loss,
      );
    (params as unknown as Record<string, unknown>)[selected] = after;
    changes.push({ param: selected, before, after, diff: after - before });
  }
  return { player: { ...player, p: params }, changes };
}

export interface StarterInjuryContext {
  starterId?: string;
  pitches?: number;
}

function injuryChanceFor(player: Player, starterContext?: StarterInjuryContext): number {
  const balance = PLAYER_DEVELOPMENT_BALANCE.injury;
  if (player.isP && starterContext?.starterId === player.id) {
    const pitches = starterContext.pitches ?? 85;
    const overwork =
      Math.max(0, pitches - balance.starterOverworkPitchThreshold) *
      balance.starterOverworkPerPitch;
    const fatigue = clamp((player.fatigue ?? 0) / 100, 0, 1) * balance.starterFatigueScale;
    return balance.starterGameRate + overwork + fatigue;
  }
  // A position player worn down by playing every day gets hurt more often.
  return balance.participantGameRate * fielderInjuryMultiplier(player);
}

function applyInjury(
  teamKey: TeamKey,
  player: Player,
  starterContext?: StarterInjuryContext,
): { player: Player; event: InjuryEvent | null } {
  if ((player.injuryDays ?? 0) > 0 || random() >= injuryChanceFor(player, starterContext))
    return { player, event: null };
  const severity = chooseSeverity(),
    range = PLAYER_DEVELOPMENT_BALANCE.injury.recoveryDays[severity],
    // A heavy injury's length leans to the short end with a long tail (one draw either way).
    days =
      severity === 'heavy'
        ? range.minimum +
          Math.floor(
            random() ** PLAYER_DEVELOPMENT_BALANCE.injury.heavyLengthSkew *
              (range.maximum - range.minimum + 1),
          )
        : randomInt(range.minimum, range.maximum),
    heavyResult =
      severity === 'heavy'
        ? applyHeavyPermanentLoss(player)
        : { player, changes: [] as GrowthChange[] },
    injuredPlayer: Player = {
      ...heavyResult.player,
      injuryDays: days,
      injurySeverity: severity,
    };
  return {
    player: injuredPlayer,
    event: {
      teamKey,
      playerId: player.id,
      name: player.name,
      isP: player.isP,
      severity,
      days,
      permanentChanges: heavyResult.changes,
    },
  };
}

export function applyPostGamePlayerEvents(
  team: Team,
  participantIds: ReadonlySet<string>,
  starterContext?: StarterInjuryContext,
): { team: Team; events: PostGameEvents } {
  const recoveries: NonNullable<PostGameEvents['recoveries']> = [];
  const recover = (player: Player): Player => {
    if (participantIds.has(player.id)) return player;
    const recovered = recoverPlayer(player);
    if ((player.injuryDays ?? 0) > 0 && recovered.injuryDays === 0)
      recoveries.push({ teamKey: team.key, playerId: player.id, name: player.name });
    return recovered;
  };
  const recoveredTeam: Team = {
      ...team,
      pitchers: team.pitchers.map((player) => recover(player)),
      fielders: team.fielders.map((player) => recover(player)),
    },
    awakening = applyInSeasonAwakening(recoveredTeam, participantIds),
    injuries: InjuryEvent[] = [];
  const applyToPlayer = (player: Player): Player => {
    if (!participantIds.has(player.id)) return player;
    const result = applyInjury(team.key, player, starterContext);
    if (result.event) injuries.push(result.event);
    return result.player;
  };
  return {
    team: {
      ...awakening.team,
      pitchers: awakening.team.pitchers.map(applyToPlayer),
      fielders: awakening.team.fielders.map(applyToPlayer),
    },
    events: {
      awakenings: awakening.events.map((event) => ({
        teamKey: team.key,
        playerId: event.player.id,
        name: event.name,
        isP: event.isP,
        isBreakthrough: event.isBreakthrough,
        newSpecial: event.newSpecial?.n ?? null,
        changes: event.events.map((change) => ({ param: change.param, boost: change.boost })),
      })),
      injuries,
      recoveries,
    },
  };
}
