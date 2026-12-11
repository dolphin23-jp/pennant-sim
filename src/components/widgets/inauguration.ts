import { useCallback, useEffect, useSyncExternalStore } from 'react';

import type { TeamKey } from '../../engine';
import { readJsonPreference, writePreference } from '../../state/preferenceStore';
import { INAUGURATION_KEY, inauguratedWorlds, rememberInauguration } from './careerMoments';

/*
 * K1: the new manager's press conference, once per world. The team select screen asks for it
 * as a club is chosen (requestInauguration); the app shows it once the season screen of that
 * same world is up (useInauguration) and remembers the world in this browser, so it never
 * plays again for it. While it is asked for or showing, the first-season guide waits
 * (useInaugurationPhase), so the two never stand on the screen together.
 */

export type InaugurationPhase = 'idle' | 'pending' | 'showing';

interface InaugurationState {
  phase: InaugurationPhase;
  worldId: string | null;
  team: TeamKey | null;
}

const IDLE: InaugurationState = { phase: 'idle', worldId: null, team: null };
let current: InaugurationState = IDLE;
const listeners = new Set<() => void>();

function set(next: InaugurationState) {
  current = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether this world's new manager has already been introduced in this browser. */
export function hasInaugurated(worldId: string): boolean {
  return inauguratedWorlds(readJsonPreference(INAUGURATION_KEY)).includes(worldId);
}

function rememberWorld(worldId: string) {
  const list = rememberInauguration(
    inauguratedWorlds(readJsonPreference(INAUGURATION_KEY)),
    worldId,
  );
  // Where the browser keeps nothing, the session still remembers it (preferenceStore).
  writePreference(INAUGURATION_KEY, JSON.stringify(list));
}

/** The team select screen: a new game in `worldId` starts at `team`; introduce its manager. */
export function requestInauguration(worldId: string, team: TeamKey): void {
  if (!worldId || hasInaugurated(worldId)) return;
  set({ phase: 'pending', worldId, team });
}

/** Where the press conference stands: the guide holds back until it is 'idle'. */
export function useInaugurationPhase(): InaugurationPhase {
  return useSyncExternalStore(
    subscribe,
    () => current.phase,
    () => 'idle',
  );
}

/**
 * For the app: the club whose new manager to introduce now (null when there is none), and
 * the close. It opens only on the season screen of the world it was asked for, with that
 * club, and only once: the world is remembered as it opens. Anywhere else (a save loaded
 * instead, the title screen) the request lapses.
 */
export function useInauguration(game: {
  loading: boolean;
  screen: string;
  worldId: string;
  playerTeam: TeamKey | null;
}): { team: TeamKey | null; close(): void } {
  const state = useSyncExternalStore(
    subscribe,
    () => current,
    () => IDLE,
  );
  const { loading, screen, worldId, playerTeam } = game;

  useEffect(() => {
    // Shown, and the season screen gone from under it (a save loaded): it closes with it.
    if (state.phase === 'showing' && (screen !== 'season' || worldId !== state.worldId)) {
      set(IDLE);
      return;
    }
    if (state.phase !== 'pending' || loading) return;
    // The team select screen itself: the club is being chosen; wait for the season.
    if (screen === 'teamSelect' && worldId === state.worldId) return;
    const ready =
      screen === 'season' && worldId === state.worldId && playerTeam === state.team && worldId;
    if (!ready || hasInaugurated(worldId)) {
      set(IDLE);
      return;
    }
    rememberWorld(worldId);
    set({ ...state, phase: 'showing' });
  }, [state, loading, screen, worldId, playerTeam]);

  const close = useCallback(() => set(IDLE), []);
  return { team: state.phase === 'showing' ? state.team : null, close };
}
