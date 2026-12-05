import { FIELDER_FATIGUE_BALANCE, PITCHER_USAGE_BALANCE } from '../data';
import { clamp } from './random';
import { calcOVR } from './ratings';
import { specialLevel } from './specials';
import type { FieldPosition, Player, Team, AtBatLogEntry } from './types';

const MILLISECONDS_PER_DAY = 86_400_000;

/** Whole calendar days from `first` to `second` (0 when `second` is not later). */
export function calendarDaysBetween(first: string, second: string): number {
  const firstTime = Date.parse(`${first}T00:00:00Z`);
  const secondTime = Date.parse(`${second}T00:00:00Z`);
  if (!Number.isFinite(firstTime) || !Number.isFinite(secondTime)) return 0;
  return Math.max(0, Math.round((secondTime - firstTime) / MILLISECONDS_PER_DAY));
}

export function recoverPitcherForGame(player: Player, gameDate: string): Player {
  if (!player.isP) return player;
  const previousUpdate = player.fatigueUpdatedOn;
  if (!previousUpdate)
    return {
      ...player,
      fatigueUpdatedOn: gameDate,
      consecutivePitchingGames:
        player.lastPitchedOn && calendarDaysBetween(player.lastPitchedOn, gameDate) <= 1
          ? (player.consecutivePitchingGames ?? 0)
          : 0,
    };
  const elapsedDays = calendarDaysBetween(previousUpdate, gameDate),
    // 鉄人 shrugs off a workload faster than everyone else.
    recoveryPerDay =
      PITCHER_USAGE_BALANCE.fatigue.recoveryPerCalendarDay *
      (1 + specialLevel(player, 'iron') * PITCHER_USAGE_BALANCE.fatigue.ironRecoveryPerLevel),
    fatigue = clamp((player.fatigue ?? 0) - elapsedDays * recoveryPerDay, 0, 100),
    appearanceGap = player.lastPitchedOn
      ? calendarDaysBetween(player.lastPitchedOn, gameDate)
      : Number.POSITIVE_INFINITY;
  return {
    ...player,
    fatigue,
    fatigueUpdatedOn: gameDate,
    consecutivePitchingGames: appearanceGap <= 1 ? (player.consecutivePitchingGames ?? 0) : 0,
  };
}

/**
 * A position player's fatigue on `gameDate`: each calendar day since it was last set takes
 * off FIELDER_FATIGUE_BALANCE.recoveryBase and recoveryShare of what is left. The same
 * object for one with nothing to recover.
 */
export function recoverFielderForGame(player: Player, gameDate: string): Player {
  if (player.isP || !player.fatigueUpdatedOn) return player;
  const days = calendarDaysBetween(player.fatigueUpdatedOn, gameDate);
  if (days <= 0) return player;
  let fatigue = player.fatigue ?? 0;
  for (let day = 0; day < days && fatigue > 0; day += 1)
    fatigue = Math.max(
      0,
      fatigue -
        (FIELDER_FATIGUE_BALANCE.recoveryBase + fatigue * FIELDER_FATIGUE_BALANCE.recoveryShare),
    );
  return { ...player, fatigue: Math.round(fatigue * 10) / 10, fatigueUpdatedOn: gameDate };
}

/** Both clubs' players rested up to `gameDate`: pitchers and position players. */
export function prepareTeamPitchersForGame(team: Team, gameDate?: string): Team {
  if (!gameDate) return team;
  return {
    ...team,
    pitchers: team.pitchers.map((pitcher) => recoverPitcherForGame(pitcher, gameDate)),
    fielders: team.fielders.map((fielder) => recoverFielderForGame(fielder, gameDate)),
  };
}

const fielderTiredness = (player: Pick<Player, 'fatigue'>): number =>
  clamp(
    ((player.fatigue ?? 0) - FIELDER_FATIGUE_BALANCE.effectFrom) /
      (100 - FIELDER_FATIGUE_BALANCE.effectFrom),
    0,
    1,
  );

/** What a position player's fatigue takes off the batter's side of a plate appearance (1 = none). */
export function fielderBattingMultiplier(player: Player): number {
  if (player.isP) return 1;
  return 1 - fielderTiredness(player) * FIELDER_FATIGUE_BALANCE.maximumBattingPenalty;
}

/** How much more likely a tired position player is to get hurt in a game (1 = rested). */
export function fielderInjuryMultiplier(player: Player): number {
  if (player.isP) return 1;
  return 1 + fielderTiredness(player) * (FIELDER_FATIGUE_BALANCE.maximumInjuryMultiplier - 1);
}

/**
 * How much of a position's load a player carries: more with little スタミナ, more for a
 * veteran (7a). 1 for a 60-スタミナ player under 31.
 */
export function fielderLoadMultiplier(player: Pick<Player, 'age' | 'p'>): number {
  const { staminaLoad, ageLoad } = FIELDER_FATIGUE_BALANCE;
  const stamina = clamp(
    1 + (staminaLoad.pivot - Number(player.p.stam ?? 50)) * staminaLoad.perPoint,
    staminaLoad.minimum,
    staminaLoad.maximum,
  );
  const age = Math.min(
    ageLoad.maximum,
    Math.max(0, (player.age ?? 0) - ageLoad.from + 1) * ageLoad.perYear,
  );
  return stamina * (1 + age);
}

/**
 * The fatigue from which a club gives a regular a day off: its fatigue reaction (0.55 to
 * 0.9, aiStrategy) runs it from FIELDER_FATIGUE_BALANCE.restFrom.maximum down to minimum.
 */
export function restDayThreshold(fatigueReaction: number): number {
  const { minimum, maximum } = FIELDER_FATIGUE_BALANCE.restFrom;
  return maximum - clamp((fatigueReaction - 0.55) / 0.35, 0, 1) * (maximum - minimum);
}

/** 休養日: a regular this tired sits when someone else can play his position. */
export function needsRestDay(
  player: Pick<Player, 'fatigue' | 'isP'>,
  fatigueReaction: number,
): boolean {
  return !player.isP && (player.fatigue ?? 0) >= restDayThreshold(fatigueReaction);
}

/**
 * The club's position players after a game: each who played carries the load of the
 * position played (`positions`: 'DH' or a field position, by player id), a substitute
 * `substituteShare` of it, times his own multiplier (fielderLoadMultiplier).
 */
export function applyFielderWorkloads(
  team: Team,
  played: ReadonlyMap<string, { position: FieldPosition | 'DH'; substitute: boolean }>,
  gameDate?: string,
): Team {
  if (!gameDate || !played.size) return team;
  return {
    ...team,
    fielders: team.fielders.map((fielder) => {
      const game = played.get(fielder.id);
      if (!game) return fielder;
      const load =
        FIELDER_FATIGUE_BALANCE.load[game.position] *
        (game.substitute ? FIELDER_FATIGUE_BALANCE.substituteShare : 1) *
        fielderLoadMultiplier(fielder);
      return {
        ...fielder,
        fatigue: Math.round(clamp((fielder.fatigue ?? 0) + load, 0, 100) * 10) / 10,
        fatigueUpdatedOn: gameDate,
      };
    }),
  };
}

function workloadFor(
  player: Player,
  pitchCount: number,
  consecutiveGames: number,
  startedGame: boolean,
): number {
  const balance = PITCHER_USAGE_BALANCE.fatigue,
    base = startedGame
      ? balance.starterBaseLoad
      : player.role === 'クローザー'
        ? balance.closerBaseLoad
        : balance.relieverBaseLoad,
    pitchLoad = startedGame
      ? balance.starterPitchLoad
      : player.role === 'クローザー'
        ? balance.closerPitchLoad
        : balance.relieverPitchLoad,
    staminaMultiplier = clamp(
      1 - ((player.p.stam ?? 50) - 50) * balance.staminaLoadAdjustment,
      balance.minimumStaminaMultiplier,
      balance.maximumStaminaMultiplier,
    ),
    consecutivePenalty = Math.max(0, consecutiveGames - 1) * balance.consecutiveAppearancePenalty;
  return (base + pitchCount * pitchLoad) * staminaMultiplier + consecutivePenalty;
}

export function applyPitcherWorkloads(
  team: Team,
  atBatLog: AtBatLogEntry[],
  gameDate?: string,
  startingPitcherId?: string,
): Team {
  if (!gameDate) return team;
  const pitchesByPitcher = new Map<string, number>();
  for (const entry of atBatLog) {
    if (entry.pSide !== team.key || typeof entry.pc !== 'number') continue;
    pitchesByPitcher.set(entry.pitcherId, (pitchesByPitcher.get(entry.pitcherId) ?? 0) + entry.pc);
  }
  return {
    ...team,
    pitchers: team.pitchers.map((pitcher) => {
      const pitchCount = pitchesByPitcher.get(pitcher.id);
      if (pitchCount === undefined) return pitcher;
      const appearanceGap = pitcher.lastPitchedOn
          ? calendarDaysBetween(pitcher.lastPitchedOn, gameDate)
          : Number.POSITIVE_INFINITY,
        consecutiveGames = appearanceGap <= 1 ? (pitcher.consecutivePitchingGames ?? 0) + 1 : 1;
      return {
        ...pitcher,
        fatigue: clamp(
          (pitcher.fatigue ?? 0) +
            workloadFor(pitcher, pitchCount, consecutiveGames, pitcher.id === startingPitcherId),
          0,
          100,
        ),
        fatigueUpdatedOn: gameDate,
        lastPitchedOn: gameDate,
        consecutivePitchingGames: consecutiveGames,
      };
    }),
  };
}

export function isPitcherSelectable(player: Player, emergency = false): boolean {
  const maximum = emergency
    ? PITCHER_USAGE_BALANCE.fatigue.emergencyMaximum
    : PITCHER_USAGE_BALANCE.fatigue.maximumSelectable;
  // A reliever who pitched the last two days sits out the third (三連投回避) unless the
  // bullpen is otherwise empty. recoverPitcherForGame has already reset the streak for
  // anyone who had a day off, so a live streak means yesterday and the day before.
  const streakRest =
    !emergency &&
    player.role !== '先発' &&
    (player.consecutivePitchingGames ?? 0) >= PITCHER_USAGE_BALANCE.fatigue.maximumConsecutiveDays;
  return (
    !player.isP || ((player.injuryDays ?? 0) <= 0 && (player.fatigue ?? 0) < maximum && !streakRest)
  );
}

/**
 * Display only: the fatigue a player carries into a game on `gameDate`, after the same
 * day-by-day recovery the game applies before it (recoverPitcherForGame for a pitcher,
 * recoverFielderForGame for a position player). The stored value is the one left by the
 * last game, so it reads high for anyone who has rested since.
 */
export function projectedFatigue(player: Player, gameDate: string): number {
  const recovered = player.isP
    ? recoverPitcherForGame(player, gameDate)
    : recoverFielderForGame(player, gameDate);
  return Math.round(recovered.fatigue ?? 0);
}

/** Display only: projected fatigue from which a pitcher who can still go reads as tired. */
export const TIRED_FATIGUE = 35;

export interface PitcherAvailability {
  /** ready: can pitch / tired: can, but carries fatigue / rest: sits the game out. */
  status: 'ready' | 'tired' | 'rest';
  /** Projected fatigue going into the game, 0-100. */
  fatigue: number;
  /** Days in a row he will have pitched going into the game. */
  consecutive: number;
  reason?: 'injury' | 'fatigue' | 'streak';
}

/**
 * Display only, no RNG: whether a pitcher can pitch in a game on `gameDate`, by the same
 * recovery and the same thresholds (PITCHER_USAGE_BALANCE) the game uses to pick its
 * pitchers. A reliever who sits out the game reads as rest.
 */
export function pitcherAvailability(player: Player, gameDate: string): PitcherAvailability {
  const ready = recoverPitcherForGame(player, gameDate);
  const fatigue = Math.round(ready.fatigue ?? 0);
  const consecutive = ready.consecutivePitchingGames ?? 0;
  if ((ready.injuryDays ?? 0) > 0)
    return { status: 'rest', fatigue, consecutive, reason: 'injury' };
  if (!isPitcherSelectable(ready))
    return {
      status: 'rest',
      fatigue,
      consecutive,
      reason:
        (ready.fatigue ?? 0) >= PITCHER_USAGE_BALANCE.fatigue.maximumSelectable
          ? 'fatigue'
          : 'streak',
    };
  return { status: fatigue >= TIRED_FATIGUE ? 'tired' : 'ready', fatigue, consecutive };
}

export function bullpenSelectionScore(player: Player): number {
  return (
    calcOVR(player) -
    (player.fatigue ?? 0) * PITCHER_USAGE_BALANCE.fatigue.selectionPenaltyPerPoint -
    Math.max(0, (player.consecutivePitchingGames ?? 0) - 1) *
      PITCHER_USAGE_BALANCE.fatigue.consecutiveAppearancePenalty
  );
}
