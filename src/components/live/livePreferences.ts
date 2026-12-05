import type { Speed } from './useLivePlayback';

/**
 * What the live viewer remembers between games: the speed last chosen, whether the at-bat
 * card is open on a phone, and whether 采配モード's guide has been shown. Kept in localStorage; where that is unavailable (private
 * windows, blocked site data) for this session only.
 */
const SPEED_KEY = 'pennant-sim:liveSpeed';
const CARD_OPEN_KEY = 'pennant-sim:liveCardOpen';
const MANAGER_GUIDE_KEY = 'pennant-sim:managerGuideSeen';

const session = new Map<string, string>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? session.get(key) ?? null;
  } catch {
    return session.get(key) ?? null;
  }
}

function write(key: string, value: string): void {
  session.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Kept for this session only (see above).
  }
}

const SPEEDS: readonly Speed[] = [1, 2, 4];

export function readLiveSpeed(): Speed {
  const stored = Number(read(SPEED_KEY));
  return SPEEDS.find((speed) => speed === stored) ?? 1;
}

export function storeLiveSpeed(speed: Speed): void {
  write(SPEED_KEY, String(speed));
}

/** Whether the at-bat card is open on a phone (it starts folded to one line there). */
export function readCardOpen(): boolean {
  return read(CARD_OPEN_KEY) === '1';
}

export function storeCardOpen(open: boolean): void {
  write(CARD_OPEN_KEY, open ? '1' : '0');
}

/** Whether the first managed game's guide (when the game stops for a call) has been shown. */
export function readManagerGuideSeen(): boolean {
  return read(MANAGER_GUIDE_KEY) === '1';
}

export function storeManagerGuideSeen(): void {
  write(MANAGER_GUIDE_KEY, '1');
}
