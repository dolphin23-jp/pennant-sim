/**
 * Who may write the saves. Every tab of the game shares the save slots, and two tabs
 * saving over each other lost one tab's progress without a word (and could leave a root
 * pointing at chunks the other had cleaned up). The first tab holds a Web Lock for as long
 * as it is open; another tab opens read-only until it takes over, which hands it the lock
 * and leaves the first read-only in turn.
 *
 * - pending: asking for the lock.
 * - held: this tab saves.
 * - elsewhere: another tab saves; this one does not.
 * - lost: another tab took over from this one.
 * - unsupported: no Web Locks here (an old browser, a page not served securely); saves go
 *   ahead as before.
 */
export type WriteAccess = 'pending' | 'held' | 'elsewhere' | 'lost' | 'unsupported';

export const canWrite = (access: WriteAccess): boolean =>
  access === 'held' || access === 'unsupported';

/** Another tab writes the saves: this one only looks. Games, skips, おまかせ進行, the
 * postseason and the end of the winter do not go ahead here (what was played would be lost
 * at the takeover's reload, or never saved). While the lock is still being asked for, they
 * do: it settles in a moment, and a first tab should not wait for it. */
export const isReadOnly = (access: WriteAccess): boolean =>
  access === 'elsewhere' || access === 'lost';

const LOCK_NAME = 'pennant-sim:save-writer';

/** The part of the Web Locks API this uses (navigator.locks). */
export interface LockManagerLike {
  request(
    name: string,
    options: { ifAvailable?: boolean; steal?: boolean },
    callback: (lock: unknown) => Promise<void> | void,
  ): Promise<unknown>;
}

function browserLocks(): LockManagerLike | null {
  if (typeof navigator === 'undefined') return null;
  const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return locks && typeof locks.request === 'function' ? locks : null;
}

/**
 * Ask for the save lock; `onChange` hears how it went and, later, if it is taken away.
 * With `steal`, take it from whichever tab holds it. Returns a release for the page's end.
 */
export function claimWriteAccess(
  onChange: (access: WriteAccess) => void,
  options: { steal?: boolean; locks?: LockManagerLike | null } = {},
): () => void {
  const locks = options.locks === undefined ? browserLocks() : options.locks;
  if (!locks) {
    onChange('unsupported');
    return () => {};
  }
  let release: () => void = () => {};
  let released = false;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  onChange('pending');
  locks
    .request(LOCK_NAME, options.steal ? { steal: true } : { ifAvailable: true }, async (lock) => {
      if (released) return;
      if (!lock) {
        onChange('elsewhere');
        return;
      }
      onChange('held');
      await held;
    })
    .catch((error: unknown) => {
      if (released) return;
      // A lock taken by another tab's steal ends this tab's request with an AbortError.
      const name = error instanceof Error || error instanceof DOMException ? error.name : '';
      onChange(name === 'AbortError' ? 'lost' : 'unsupported');
    });
  return () => {
    released = true;
    release();
  };
}
