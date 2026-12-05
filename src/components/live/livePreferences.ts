import { readPreference, writePreference } from '../../state/preferenceStore';
import type { Speed } from './useLivePlayback';

/**
 * What the live viewer remembers between games: the speed last chosen, whether the at-bat
 * card is open on a phone, and whether 采配モード's guide has been shown (see preferenceStore:
 * where the browser keeps nothing, for this session only).
 */
const SPEED_KEY = 'pennant-sim:liveSpeed';
const CARD_OPEN_KEY = 'pennant-sim:liveCardOpen';
const MANAGER_GUIDE_KEY = 'pennant-sim:managerGuideSeen';

const SPEEDS: readonly Speed[] = [1, 2, 4];

export function readLiveSpeed(): Speed {
  const stored = Number(readPreference(SPEED_KEY));
  return SPEEDS.find((speed) => speed === stored) ?? 1;
}

export function storeLiveSpeed(speed: Speed): void {
  writePreference(SPEED_KEY, String(speed));
}

/** Whether the at-bat card is open on a phone (it starts folded to one line there). */
export function readCardOpen(): boolean {
  return readPreference(CARD_OPEN_KEY) === '1';
}

export function storeCardOpen(open: boolean): void {
  writePreference(CARD_OPEN_KEY, open ? '1' : '0');
}

/** Whether the first managed game's guide (when the game stops for a call) has been shown. */
export function readManagerGuideSeen(): boolean {
  return readPreference(MANAGER_GUIDE_KEY) === '1';
}

export function storeManagerGuideSeen(): void {
  writePreference(MANAGER_GUIDE_KEY, '1');
}
