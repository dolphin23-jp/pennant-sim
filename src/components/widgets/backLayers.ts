// The browser's back button closes the top layer (a dialog, or a screen opened over the home
// tab) instead of leaving the game. Each open layer owns one history entry: opening adds it, the
// back button pops it and closes the layer, and a layer closed any other way takes its entry
// back, with a traversal whose popstate is then not treated as the back button.
//
// The traversal lands later than the call that starts it, and an entry added before it lands
// can be the one it removes: the next back then leaves the game. That happened whenever one
// dialog closed and the next opened in the same render (FA補償 owed twice): the second one's
// entry was dropped and closing it went back past the game's first entry. So a layer opening
// as another closes takes over its entry, and an entry is added only once our own traversals
// have landed. Kept free of React and the DOM so the rules can be tested on their own.

export interface BackLayer {
  /** Closes the layer; false (or a promise of false) keeps it open, and its entry is restored. */
  close(): boolean | void | Promise<boolean | void>;
}

export interface HistoryPort {
  /** Adds an entry above the current one (history.pushState). */
  push(): void;
  /** Moves back `count` entries (history.go(-count)); its popstate comes later. */
  back(count: number): void;
  /** Runs `run` once the current render has finished (a microtask). */
  soon(run: () => void): void;
  /** Runs `run` after `ms` milliseconds. */
  after(ms: number, run: () => void): void;
}

/** How long to wait for a traversal of our own before no longer holding entries back for it. */
export const TRAVERSAL_TIMEOUT_MS = 1500;

export interface BackLayers {
  /** A layer opens: it takes the entry of one that just closed, or a new one. */
  open(layer: BackLayer): void;
  /** A layer closed without the back button gives its entry back (once the render is over). */
  release(layer: BackLayer): void;
  /** The popstate of a back press, or of our own traversal landing. */
  popped(): void;
}

export function createBackLayers(port: HistoryPort): BackLayers {
  const layers: BackLayer[] = [];
  // Entries of layers closed in this render, not handed back yet: a layer opening now takes one.
  let released = 0;
  let flushQueued = false;
  // Our own traversals whose popstate has not come yet, and the entries waiting for them.
  let inFlight = 0;
  let waitingEntries = 0;
  let generation = 0;

  const addEntry = () => {
    if (inFlight > 0) waitingEntries += 1;
    else port.push();
  };
  const landed = () => {
    inFlight -= 1;
    if (inFlight > 0) return;
    while (waitingEntries > 0) {
      waitingEntries -= 1;
      port.push();
    }
  };
  const flush = () => {
    flushQueued = false;
    if (released === 0) return;
    const count = released;
    released = 0;
    inFlight += 1;
    generation += 1;
    const started = generation;
    port.back(count);
    // A traversal that never lands (no entries left to go back to) must not hold the next
    // layers' entries back for good.
    port.after(TRAVERSAL_TIMEOUT_MS, () => {
      if (started === generation && inFlight > 0) {
        inFlight = 1;
        landed();
      }
    });
  };

  return {
    open: (layer) => {
      layers.push(layer);
      if (released > 0) released -= 1;
      else addEntry();
    },
    release: (layer) => {
      const index = layers.indexOf(layer);
      // Closed by the back button: its entry is already gone.
      if (index < 0) return;
      layers.splice(index, 1);
      // Its entry was never added (it opened while a traversal of ours was landing).
      if (waitingEntries > 0) {
        waitingEntries -= 1;
        return;
      }
      released += 1;
      if (!flushQueued) {
        flushQueued = true;
        port.soon(flush);
      }
    },
    popped: () => {
      if (inFlight > 0) {
        landed();
        return;
      }
      const top = layers.pop();
      if (!top) return;
      void Promise.resolve(top.close()).then((closed) => {
        if (closed !== false) return;
        layers.push(top);
        addEntry();
      });
    },
  };
}
