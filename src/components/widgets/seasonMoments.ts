import { displayOVR, type Player, type Team } from '../../engine';
import { readJsonPreference, readPreference, writePreference } from '../../state/preferenceStore';
import { parseSeen, rememberSeen } from './firstView';

/*
 * Wave 7's once-only overlays (the postseason series' opening card, 球春到来) remember what
 * they have shown in this browser, through the preference store. Their own list, apart from
 * useFirstView's (FIRST_VIEW_KEY): that one is cached in memory by its hook, which would
 * write over anything added to it from here.
 */

/** Where the overlays that have been shown are remembered. */
export const SEASON_MOMENTS_KEY = 'pennant-sim:seasonMomentsSeen';
/** Two overlays a year at most: decades of play fit with room to spare. */
export const SEASON_MOMENTS_LIMIT = 200;

/** Whether the overlay under `key` has been shown in this browser. */
export function momentSeen(key: string): boolean {
  return parseSeen(readJsonPreference(SEASON_MOMENTS_KEY)).includes(key);
}

/** Remember the overlay under `key` as shown (where the browser keeps nothing, it shows
 * again on a later visit). */
export function rememberMoment(key: string): void {
  const list = parseSeen(readJsonPreference(SEASON_MOMENTS_KEY));
  writePreference(
    SEASON_MOMENTS_KEY,
    JSON.stringify(rememberSeen(list, key, SEASON_MOMENTS_LIMIT)),
  );
}

/** A postseason series' opening card: once per world, year and series. */
export const seriesOpeningKey = (worldId: string, year: number, seriesId: string) =>
  worldId && Number.isFinite(year) ? `${worldId}:series-open:${year}:${seriesId}` : null;

/** 球春到来: once per world and season. */
export const springOpeningKey = (worldId: string, year: number) =>
  worldId && Number.isFinite(year) ? `${worldId}:spring:${year}` : null;

// --- 球春到来 -------------------------------------------------------------------

/** One name on the spring card: a player who grew over the winter, or a young prospect. */
export interface SpringName {
  id: string;
  name: string;
  /** 投手 or the fielder's position. */
  pos: string;
  age: number;
  ovr: number;
  /** The OVR gained over the winter; missing for a prospect. */
  gain?: number;
}

/** What the offseason screen leaves for the season screen when the winter is done. */
export interface SpringOpeningPending {
  worldId: string;
  /** The season about to open. */
  year: number;
  /** The club's players who grew most this winter (may be empty). */
  risers: SpringName[];
}

/** Where the finished winter's 球春到来 waits for the season screen. */
export const SPRING_OPENING_KEY = 'pennant-sim:springOpening';
/** Names on the card. */
export const SPRING_NAMES = 3;

const ovrOf = (player: Player) => displayOVR(player, player.isP ? undefined : player.pos);

const springName = (player: Player, gain?: number): SpringName => ({
  id: player.id,
  name: player.name,
  pos: player.isP ? '投手' : (player.pos ?? '野手'),
  age: player.age,
  ovr: ovrOf(player),
  ...(gain === undefined ? {} : { gain }),
});

/**
 * The club's players who gained the most OVR over the winter (as the growth step and the
 * notices measure it), best first: only players on the roster both before and after, and
 * only real gains. Newcomers (draftees, signings) have no winter to compare.
 */
export function springRisers(
  before: Iterable<Player>,
  after: Pick<Team, 'pitchers' | 'fielders'>,
  limit = SPRING_NAMES,
): SpringName[] {
  const earlier = new Map([...before].map((player) => [player.id, player]));
  return [...after.pitchers, ...after.fielders]
    .flatMap((player) => {
      const was = earlier.get(player.id);
      if (!was) return [];
      const gain = ovrOf(player) - ovrOf(was);
      return gain > 0 ? [springName(player, gain)] : [];
    })
    .sort((first, second) => second.gain! - first.gain! || second.ovr - first.ovr)
    .slice(0, limit);
}

/** The youngest players worth watching when nobody grew: 23 or under, best OVR first. */
export const SPRING_PROSPECT_AGE = 23;

export function springProspects(
  team: Pick<Team, 'pitchers' | 'fielders'>,
  limit = SPRING_NAMES,
): SpringName[] {
  return [...team.pitchers, ...team.fielders]
    .filter((player) => player.age <= SPRING_PROSPECT_AGE)
    .map((player) => springName(player))
    .sort((first, second) => second.ovr - first.ovr || first.age - second.age)
    .slice(0, limit);
}

const isSpringName = (value: unknown): value is SpringName => {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.pos === 'string' &&
    typeof entry.age === 'number' &&
    typeof entry.ovr === 'number' &&
    (entry.gain === undefined || typeof entry.gain === 'number')
  );
};

/** The stored record, whatever the browser gave back; null when it is not one. */
export function parseSpringOpening(value: unknown): SpringOpeningPending | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  if (typeof entry.worldId !== 'string' || !entry.worldId) return null;
  if (typeof entry.year !== 'number' || !Number.isFinite(entry.year)) return null;
  const risers = Array.isArray(entry.risers) ? entry.risers.filter(isSpringName) : [];
  return { worldId: entry.worldId, year: entry.year, risers };
}

/** Called as the winter is completed: the season screen shows the card once it opens. */
export function queueSpringOpening(pending: SpringOpeningPending): void {
  writePreference(SPRING_OPENING_KEY, JSON.stringify(pending));
}

/**
 * The 球春到来 waiting for this world's season `year`, or null: none was left by the
 * offseason screen (a new game, a winter handed to おまかせ進行), it is for another world
 * or season, or it has been shown already.
 */
export function pendingSpringOpening(worldId: string, year: number): SpringOpeningPending | null {
  const key = springOpeningKey(worldId, year);
  if (!key || readPreference(SPRING_OPENING_KEY) === null) return null;
  const pending = parseSpringOpening(readJsonPreference(SPRING_OPENING_KEY));
  if (!pending || pending.worldId !== worldId || pending.year !== year) return null;
  return momentSeen(key) ? null : pending;
}
