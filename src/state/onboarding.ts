import { useSyncExternalStore } from 'react';

import { readJsonPreference, writePreference } from './preferenceStore';

// はじめてのガイド: which of its steps the user has taken, and whether they closed it. 8a: kept
// per save (by its world), so a new game starts the guide afresh; in this browser, not in
// the save file itself, since it is about how the player finds their way, not the club.

export type GuideStep = 'game' | 'lineup' | 'squad' | 'news' | 'glossary';

export const GUIDE_STEPS: readonly GuideStep[] = ['game', 'lineup', 'squad', 'news', 'glossary'];

export interface GuideState {
  dismissed: boolean;
  done: GuideStep[];
}

const KEY = 'pennant-sim:guide:v2';
/** How many worlds' progress is kept; the oldest goes first. */
export const GUIDE_WORLDS_KEPT = 12;
const EMPTY: GuideState = { dismissed: false, done: [] };

type Stored = Record<string, GuideState & { at?: number }>;

function parse(raw: unknown): GuideState {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const value = raw as Partial<GuideState>;
  return {
    dismissed: value.dismissed === true,
    done: Array.isArray(value.done)
      ? value.done.filter((step): step is GuideStep => GUIDE_STEPS.includes(step as GuideStep))
      : [],
  };
}

function readAll(): Stored {
  const raw = readJsonPreference(KEY);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Stored) : {};
}

let world: string | null = null;
let current: GuideState = EMPTY;
let stamp = 0;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

/** The save the guide follows (its world id); null on the title screen. */
export function setGuideWorld(worldId: string | null): void {
  const next = worldId || null;
  if (next === world) return;
  world = next;
  current = next ? parse(readAll()[next]) : EMPTY;
  notify();
}

function write(next: GuideState) {
  current = next;
  if (world) {
    const all = readAll();
    // Newest last written: a timestamp, and a counter for writes in the same millisecond.
    all[world] = { ...next, at: Date.now() + (stamp += 1) / 1000 };
    const kept = Object.entries(all)
      .sort(([, first], [, second]) => (second.at ?? 0) - (first.at ?? 0))
      .slice(0, GUIDE_WORLDS_KEPT);
    // A full or blocked storage only forgets the guide's progress (see preferenceStore).
    writePreference(KEY, JSON.stringify(Object.fromEntries(kept)));
  }
  notify();
}

export const guideActions = {
  /** Ticks a step: from the guide's own buttons, or from doing it (opening the screen). */
  complete(step: GuideStep) {
    if (!world || current.done.includes(step)) return;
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

/** The guide as it stands for the save in play (useGuide outside React). */
export const guideSnapshot = (): GuideState => current;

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
