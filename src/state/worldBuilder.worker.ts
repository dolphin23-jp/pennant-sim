// Makes a new game's world away from the page (see worldBuilder.ts), so the screen keeps
// drawing, and says which step it is on.
import { buildNewWorld } from './openingWorld';
import type { WorldBuildReply, WorldBuildRequest } from './worldBuilder';

// The worker's own global (typed by hand: the app is compiled against the page's DOM).
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorldBuildRequest>) => void) | null;
  postMessage(message: WorldBuildReply): void;
};

scope.onmessage = (event: MessageEvent<WorldBuildRequest>) => {
  const { seed } = event.data;
  const reply = (message: WorldBuildReply) => scope.postMessage(message);
  try {
    const built = buildNewWorld(seed, (stage) => reply({ kind: 'stage', stage }));
    reply({ kind: 'done', built });
  } catch (error) {
    reply({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};
