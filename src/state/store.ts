import { useMemo, useRef, useSyncExternalStore } from 'react';

/**
 * A value outside React's state that components subscribe to a part of: a change re-renders
 * only the components whose part changed (React's useSyncExternalStore), instead of every
 * consumer of a context.
 */
export interface Store<T> {
  get(): T;
  set(next: T): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * The part of `store` that `select` picks, re-rendering only when it changes (compared with
 * `equal`, Object.is by default). A selector that builds a new object every time needs an
 * `equal` that compares its contents, or it re-renders on every change of the store.
 */
export function useStoreSelector<T, S>(
  store: Store<T>,
  select: (value: T) => S,
  equal: (previous: S, next: S) => boolean = Object.is,
): S {
  // The last selection, kept while neither the store's value nor the selector changed; a
  // new selection equal to it keeps the old one's identity, so nothing re-renders for it.
  const last = useRef<{ source: T; select: (value: T) => S; selected: S } | null>(null);
  const getSnapshot = useMemo(
    () => () => {
      const source = store.get();
      const cached = last.current;
      if (cached && Object.is(cached.source, source) && cached.select === select)
        return cached.selected;
      const next = select(source);
      const selected = cached && equal(cached.selected, next) ? cached.selected : next;
      last.current = { source, select, selected };
      return selected;
    },
    [store, select, equal],
  );
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
