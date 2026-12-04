import type { SaveOutcome } from './storage';

/**
 * Autosaves, one at a time and only the newest: a save asked for while another is running
 * waits, and a newer request replaces it. Five games played in a row used to queue five
 * full saves, so the save that mattered (the last) landed long after the screen said done;
 * now it is at most one save behind.
 */
export interface AutosaveQueue<T> {
  /** Save `item`, the state at sequence number `seq`. */
  request(seq: number, item: T): void;
  /** Resolves once nothing is saving or waiting. */
  idle(): Promise<void>;
}

export function createAutosaveQueue<T>(
  save: (item: T) => Promise<SaveOutcome>,
  onResult: (seq: number, outcome: SaveOutcome) => void,
  /** What a waiting item and its replacement make together (default: the newer). */
  merge: (older: T, newer: T) => T = (_older, newer) => newer,
): AutosaveQueue<T> {
  let running = false;
  let waiting: { seq: number; item: T } | null = null;
  const idleWaiters: Array<() => void> = [];

  async function drain(): Promise<void> {
    running = true;
    while (waiting) {
      const next = waiting;
      waiting = null;
      let outcome: SaveOutcome;
      try {
        outcome = await save(next.item);
      } catch (error) {
        outcome = {
          ok: false,
          kind: 'other',
          message: error instanceof Error ? error.message : String(error),
        };
      }
      onResult(next.seq, outcome);
    }
    running = false;
    for (const resolve of idleWaiters.splice(0)) resolve();
  }

  return {
    request(seq, item) {
      waiting = waiting ? { seq, item: merge(waiting.item, item) } : { seq, item };
      if (!running) void drain();
    },
    idle() {
      return running || waiting
        ? new Promise((resolve) => idleWaiters.push(resolve))
        : Promise.resolve();
    },
  };
}
