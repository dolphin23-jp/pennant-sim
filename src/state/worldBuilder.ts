import { buildNewWorld, type BuiltWorld, type WorldBuildStage } from './openingWorld';

/**
 * Builds a new game's world off the page: in a Web Worker where the browser has one, so the
 * team select screen keeps drawing (and shows how far it has got) through the seconds the
 * twenty years take. Where there is none, or it fails to start, the same build runs here
 * after the screen has had a moment to paint. Either way the result is the same world.
 */

export type WorldBuildRequest = { seed: number };
export type WorldBuildReply =
  | { kind: 'stage'; stage: WorldBuildStage }
  | { kind: 'done'; built: BuiltWorld }
  | { kind: 'failed'; message: string };

export interface WorldBuild {
  promise: Promise<BuiltWorld>;
  /** Stops a build no longer wanted (another seed, back to the title); its promise never
   * settles. */
  cancel(): void;
}

/** Long enough for the browser to paint the progress before a build that blocks it. */
const PAINT_DELAY_MS = 50;

function startWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./worldBuilder.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

export function buildWorld(seed: number, onStage: (stage: WorldBuildStage) => void): WorldBuild {
  let cancelled = false;
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    worker?.terminate();
    worker = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const promise = new Promise<BuiltWorld>((resolve, reject) => {
    const here = () => {
      stop();
      onStage('settling');
      timer = setTimeout(() => {
        timer = null;
        if (cancelled) return;
        try {
          resolve(buildNewWorld(seed));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      }, PAINT_DELAY_MS);
    };
    worker = startWorker();
    if (!worker) {
      here();
      return;
    }
    worker.onmessage = (event: MessageEvent<WorldBuildReply>) => {
      if (cancelled) return;
      const reply = event.data;
      if (reply.kind === 'stage') onStage(reply.stage);
      else if (reply.kind === 'done') {
        stop();
        resolve(reply.built);
      } else {
        stop();
        reject(new Error(reply.message));
      }
    };
    // The worker could not load (an older browser without module workers, a blocked
    // script): build here instead.
    worker.onerror = (event) => {
      event.preventDefault();
      if (!cancelled) here();
    };
    worker.postMessage({ seed } satisfies WorldBuildRequest);
  });
  return {
    promise,
    cancel: () => {
      cancelled = true;
      stop();
    },
  };
}
