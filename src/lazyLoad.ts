import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

// React's own constraint for lazy(): a component of any props.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponent = ComponentType<any>;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A component that lives in its own chunk, loaded the first time it is rendered (or
 * preloaded): the title screen paints without the code of every screen and dialog. A load
 * that fails (a dropped connection) is tried once more; one that fails again reaches the
 * error boundary, which offers a reload, and the next render tries afresh.
 */
export function lazyNamed<M extends Record<K, AnyComponent>, K extends keyof M & string>(
  load: () => Promise<M>,
  name: K,
): LazyExoticComponent<M[K]> & { preload(): void } {
  let pending: Promise<M> | null = null;
  const loadOnce = (): Promise<M> => {
    pending ??= load()
      .catch(() => wait(800).then(load))
      .catch((error: unknown) => {
        pending = null;
        throw error;
      });
    return pending;
  };
  const component = lazy(async () => ({ default: (await loadOnce())[name] }));
  return Object.assign(component, {
    preload() {
      loadOnce().catch(() => {});
    },
  });
}

/** Run `task` once the browser is idle (or soon, where it has no idle callback). */
export function whenIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(task, { timeout: 3000 });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(task, 500);
  return () => window.clearTimeout(handle);
}
