import { calcOVR, topStarters } from './ratings';
import type { Player, Team } from './types';

export interface PitcherPlanInput {
  rotationOrder: string[];
  closerPriority: string[];
  /** CPU-only middle-relief order. Optional so existing saves and user plans stay compatible. */
  bullpenPriority?: string[];
}

function eligibleStarterPool(team: Team): Player[] {
  // A starter sent to the farm no longer takes his turn, even if the saved order names him.
  const healthy = team.pitchers.filter(
    (pitcher) =>
      pitcher.role === '先発' &&
      pitcher.activeRoster !== false &&
      (pitcher.injuryDays ?? 0) <= 0 &&
      (pitcher.fatigue ?? 0) < 85,
  );
  return healthy.length
    ? healthy
    : team.pitchers.filter((pitcher) => pitcher.role === '先発' && (pitcher.injuryDays ?? 0) <= 0);
}

export function resolveStarterRotation(team: Team, rotationOrder: string[] = []): Player[] {
  const automatic = topStarters(team);
  if (!rotationOrder.length) return automatic;

  const eligible = eligibleStarterPool(team);
  const byId = new Map(eligible.map((pitcher) => [pitcher.id, pitcher]));
  const resolved: Player[] = [];
  const used = new Set<string>();
  const append = (pitcher: Player | undefined) => {
    if (!pitcher || used.has(pitcher.id)) return;
    used.add(pitcher.id);
    resolved.push(pitcher);
  };

  for (const pitcherId of rotationOrder) append(byId.get(pitcherId));
  for (const pitcher of automatic) append(pitcher);
  for (const pitcher of [...eligible].sort((first, second) => calcOVR(second) - calcOVR(first))) {
    append(pitcher);
  }

  return resolved.slice(0, team.rotSize || 6);
}

/** How many arms the manager lines up to close games (抑え第1・第2). */
export const CLOSER_SLOT_COUNT = 2;

const closerRatingCache = new WeakMap<Player, number>();

/** A pitcher's value as a closer: his overall graded with the closer's weights, whatever
 * his listed role, so the bullpen's best arm can close rather than whoever is labelled. */
export function closerRating(pitcher: Player): number {
  const cached = closerRatingCache.get(pitcher);
  if (cached !== undefined) return cached;
  const rating = calcOVR(
    pitcher.role === 'クローザー' ? pitcher : { ...pitcher, role: 'クローザー' },
  );
  closerRatingCache.set(pitcher, rating);
  return rating;
}

const isBullpenArm = (pitcher: Player): boolean => pitcher.role !== '先発';
const isAvailableArm = (pitcher: Player): boolean =>
  pitcher.activeRoster !== false && (pitcher.injuryDays ?? 0) <= 0;

/**
 * The whole bullpen in closing order: the manager's priority first (any reliever, not only
 * those listed as クローザー, so an old save's closer order keeps working), then healthy
 * 一軍 arms by closerRating (labelled closers first among equals), then the rest. The first
 * CLOSER_SLOT_COUNT healthy 一軍 arms are the closers (see resolveClosers).
 */
export function resolveCloserOrder(team: Team, closerPriority: string[] = []): Player[] {
  const bullpen = team.pitchers.filter(isBullpenArm);
  const rating = new Map(bullpen.map((pitcher) => [pitcher.id, closerRating(pitcher)]));
  const byQuality = [...bullpen].sort(
    (first, second) =>
      Number(isAvailableArm(second)) - Number(isAvailableArm(first)) ||
      (rating.get(second.id) ?? 0) - (rating.get(first.id) ?? 0) ||
      Number(second.role === 'クローザー') - Number(first.role === 'クローザー'),
  );
  if (!closerPriority.length) return byQuality;
  const byId = new Map(bullpen.map((pitcher) => [pitcher.id, pitcher]));
  const ordered: Player[] = [];
  const used = new Set<string>();
  for (const pitcherId of closerPriority) {
    const pitcher = byId.get(pitcherId);
    if (!pitcher || used.has(pitcher.id)) continue;
    used.add(pitcher.id);
    ordered.push(pitcher);
  }
  for (const pitcher of byQuality) {
    if (!used.has(pitcher.id)) ordered.push(pitcher);
  }
  return ordered;
}

/** The arms in the closer slots: the first healthy 一軍 arms of the closing order. */
export function resolveClosers(team: Team, closerPriority: string[] = []): Player[] {
  return resolveCloserOrder(team, closerPriority)
    .filter(isAvailableArm)
    .slice(0, CLOSER_SLOT_COUNT);
}

export function selectCloserByPriority(
  availableClosers: Player[],
  closerPriority: string[] = [],
): Player | undefined {
  if (!availableClosers.length) return undefined;
  if (!closerPriority.length) return availableClosers[0];
  const availableById = new Map(availableClosers.map((pitcher) => [pitcher.id, pitcher]));
  for (const pitcherId of closerPriority) {
    const pitcher = availableById.get(pitcherId);
    if (pitcher) return pitcher;
  }
  return availableClosers[0];
}
