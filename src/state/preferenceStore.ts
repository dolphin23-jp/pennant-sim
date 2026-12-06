/**
 * The small preferences this browser keeps between visits (theme, sound, how the live viewer
 * opens, …), in localStorage. A browser can refuse it: site data blocked (reading
 * `window.localStorage` then throws), a private window with no room, a full quota. None of
 * that may stop the game: a value that cannot be stored is kept for this session, and a
 * value that cannot be read is the default.
 */

const session = new Map<string, string>();

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    // Blocked by the browser (a SecurityError on the getter itself).
    return null;
  }
}

/** The stored value, or null when there is none (or none can be read). A value written in
 * this session wins over the browser's copy, which may not have taken it. */
export function readPreference(key: string): string | null {
  const kept = session.get(key);
  if (kept !== undefined) return kept;
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Keeps `value` for this session, and in the browser where it can. */
export function writePreference(key: string, value: string): void {
  session.set(key, value);
  try {
    storage()?.setItem(key, value);
  } catch {
    // Full or blocked: kept for this session only.
  }
}

/** Whether a value was ever stored (by the user's choice: defaults are not written). */
export function hasPreference(key: string): boolean {
  return readPreference(key) !== null;
}

/** A JSON value, or null when there is none or it does not parse. */
export function readJsonPreference(key: string): unknown {
  const raw = readPreference(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** For the tests: forget this session's values. */
export function clearSessionPreferences(): void {
  session.clear();
}
