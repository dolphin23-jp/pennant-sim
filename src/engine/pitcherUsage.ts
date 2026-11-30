import { PITCHER_USAGE_BALANCE } from '../data';
import { clamp } from './random';
import { calcOVR } from './ratings';
import { specialLevel } from './specials';
import type { AtBatLogEntry, Player, Team } from './types';

const MILLISECONDS_PER_DAY = 86_400_000;

function calendarDaysBetween(first: string, second: string): number {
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

export function prepareTeamPitchersForGame(team: Team, gameDate?: string): Team {
  if (!gameDate) return team;
  return {
    ...team,
    pitchers: team.pitchers.map((pitcher) => recoverPitcherForGame(pitcher, gameDate)),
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
 * Display only: the fatigue a pitcher carries into a game on `gameDate`, after the same
 * day-by-day recovery recoverPitcherForGame applies before it. The stored value is the one
 * left by his last game, so it reads high for anyone who has rested since.
 */
export function projectedFatigue(player: Player, gameDate: string): number {
  return Math.round(recoverPitcherForGame(player, gameDate).fatigue ?? 0);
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
