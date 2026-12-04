// Every open dialog, in the order it opened, so that each knows whether it is the one on top:
// only the top dialog keeps Tab inside it and answers Escape. A dialog that knows another one
// sits above it although it opened first (a celebration waiting behind 選手詳細) steps aside
// and is skipped. Kept free of React and the DOM so the rules can be tested on their own.

type Listener = () => void;

export interface ModalStack {
  /** A fresh id for a dialog, before it opens. */
  createId(): number;
  /** Puts an opening dialog on top of the others. */
  push(id: number, yielding?: boolean): void;
  /** A dialog stepping aside (or back) keeps its place in the order. */
  setYielding(id: number, yielding: boolean): void;
  remove(id: number): void;
  /** The dialog on top: the last one opened that has not stepped aside. */
  top(): number | null;
  subscribe(listener: Listener): () => void;
}

export function createModalStack(): ModalStack {
  const entries: Array<{ id: number; yielding: boolean }> = [];
  const listeners = new Set<Listener>();
  let lastId = 0;
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    createId: () => {
      lastId += 1;
      return lastId;
    },
    push: (id, yielding = false) => {
      if (entries.some((entry) => entry.id === id)) return;
      entries.push({ id, yielding });
      notify();
    },
    setYielding: (id, yielding) => {
      const entry = entries.find((candidate) => candidate.id === id);
      if (!entry || entry.yielding === yielding) return;
      entry.yielding = yielding;
      notify();
    },
    remove: (id) => {
      const index = entries.findIndex((entry) => entry.id === id);
      if (index < 0) return;
      entries.splice(index, 1);
      notify();
    },
    top: () => {
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index]!;
        if (!entry.yielding) return entry.id;
      }
      return null;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const modalStack = createModalStack();

export interface ScrollLock {
  /** Locks the page; the returned function lets go (once, however often it is called). */
  acquire(): () => void;
  /** How many dialogs hold the lock. */
  readonly holders: number;
}

/**
 * The page behind the dialogs stays still while any of them is open. The lock counts its
 * holders: a dialog closing under another one that is still open leaves the page locked, and
 * the last one out puts back whatever the page had before the first one came.
 */
export function createScrollLock(target: () => { overflow: string } | null): ScrollLock {
  let holders = 0;
  let previous = '';
  return {
    acquire: () => {
      const style = target();
      if (!style) return () => {};
      if (holders === 0) {
        previous = style.overflow;
        style.overflow = 'hidden';
      }
      holders += 1;
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        holders -= 1;
        if (holders === 0) style.overflow = previous;
      };
    },
    get holders() {
      return holders;
    },
  };
}

export const bodyScrollLock = createScrollLock(() =>
  typeof document === 'undefined' ? null : document.body.style,
);
