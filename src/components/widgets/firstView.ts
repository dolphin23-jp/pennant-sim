/** Where the honours that have made their entrance are remembered (preferenceStore). */
export const FIRST_VIEW_KEY = 'pennant-sim:honoursSeen';
/** Enough for every hall of famer and retired number of a long career, and then some. */
export const FIRST_VIEW_LIMIT = 300;

/**
 * The list with `key` added once, at the end; the oldest fall off past `limit`, so a key
 * forgotten that way only plays its entrance again.
 */
export function rememberSeen(list: readonly string[], key: string, limit = FIRST_VIEW_LIMIT) {
  const next = [...list.filter((item) => item !== key), key];
  return next.slice(Math.max(0, next.length - limit));
}

/** The stored list, whatever the browser gave back: only its strings. */
export function parseSeen(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** A hall of famer's entrance, once per world: a player is inducted only once. */
export const hallSeenKey = (worldId: string, playerId: string) => `${worldId}:hall:${playerId}`;

/** A retired number's entrance, once per world and club. */
export const retiredSeenKey = (worldId: string, teamKey: string, number: number) =>
  `${worldId}:retired:${teamKey}:${number}`;
