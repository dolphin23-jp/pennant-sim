import { useSyncExternalStore } from 'react';

// はじめてのガイド: which of its steps the user has taken, and whether they closed it. Kept in
// this browser (not in a save): it is about the player, not the club.

export type GuideStep = 'game' | 'lineup' | 'squad' | 'news' | 'glossary';

export const GUIDE_STEPS: readonly GuideStep[] = ['game', 'lineup', 'squad', 'news', 'glossary'];

export interface GuideState {
  dismissed: boolean;
  done: GuideStep[];
}

const KEY = 'pennant-sim:guide:v1';
const EMPTY: GuideState = { dismissed: false, done: [] };

function read(): GuideState {
  if (typeof window === 'undefined') return EMPTY;
  try {
    const raw = JSON.parse(
      window.localStorage.getItem(KEY) ?? 'null',
    ) as Partial<GuideState> | null;
    if (!raw || typeof raw !== 'object') return EMPTY;
    return {
      dismissed: raw.dismissed === true,
      done: Array.isArray(raw.done)
        ? raw.done.filter((step): step is GuideStep => GUIDE_STEPS.includes(step as GuideStep))
        : [],
    };
  } catch {
    return EMPTY;
  }
}

let current: GuideState = read();
const listeners = new Set<() => void>();

function write(next: GuideState) {
  current = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // A full or blocked storage only forgets the guide's progress.
  }
  for (const listener of listeners) listener();
}

export const guideActions = {
  complete(step: GuideStep) {
    if (current.done.includes(step)) return;
    write({ ...current, done: [...current.done, step] });
  },
  dismiss() {
    write({ ...current, dismissed: true });
  },
  /** Shows the guide again from the first step. */
  restart() {
    write(EMPTY);
  },
};

export function useGuide(): GuideState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => EMPTY,
  );
}
