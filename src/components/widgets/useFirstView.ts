import { useEffect, useRef, useState, type RefObject } from 'react';

import { readJsonPreference, writePreference } from '../../state/preferenceStore';
import { useSettings } from '../../state/settings';
import { FIRST_VIEW_KEY, parseSeen, rememberSeen } from './firstView';

/** 'still': shown as it is; 'waiting': not yet scrolled into view, held at the entrance's
 * first frame; 'showing': the entrance is playing (and stays on this state once it ends). */
export type FirstViewState = 'still' | 'waiting' | 'showing';

let seen: string[] | null = null;

function seenList(): string[] {
  seen ??= parseSeen(readJsonPreference(FIRST_VIEW_KEY));
  return seen;
}

function remember(key: string): void {
  seen = rememberSeen(seenList(), key);
  // Where the browser keeps nothing, the entrance plays again on the next visit.
  writePreference(FIRST_VIEW_KEY, JSON.stringify(seen));
}

/**
 * An entrance played once, the first time a thing is seen: when the element first comes
 * into view its key is remembered in this browser and the state turns 'showing'; on every
 * later visit it is 'still'. Without a key, with effects reduced, or in a browser that cannot
 * tell what is on screen, it is 'still' from the start.
 */
export function useFirstView<T extends Element>(
  seenKey: string | null,
): { ref: RefObject<T>; state: FirstViewState } {
  const { reduceEffects } = useSettings();
  const ref = useRef<T>(null);
  const [state, setState] = useState<FirstViewState>(() =>
    !seenKey || typeof IntersectionObserver === 'undefined' || seenList().includes(seenKey)
      ? 'still'
      : 'waiting',
  );
  const waiting = state === 'waiting' && !reduceEffects;

  useEffect(() => {
    const element = ref.current;
    if (!waiting || !seenKey || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        remember(seenKey);
        setState('showing');
      },
      // A quarter in view: a tall card on a short phone screen still counts.
      { threshold: 0.25 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [waiting, seenKey]);

  return { ref, state: reduceEffects ? 'still' : state };
}
