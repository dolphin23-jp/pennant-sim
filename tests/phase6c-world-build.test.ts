// 6c: a new game's world is made in a Web Worker, so the page does not freeze for the
// seconds it takes. What comes back must be the very world the page would have made itself,
// and the page must go on from it as if it had.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  generateBatter,
  mainRandomState,
  random,
  resetRandom,
  seedMainRandom,
} from '../src/engine';
import { adoptBuiltWorld, buildNewWorld, type BuiltWorld } from '../src/state/openingWorld';
import { buildWorld } from '../src/state/worldBuilder';

const SEED = 20260405;

/** What the page draws next: a few numbers and a new player (whose name keeps clear of
 * everyone already in the world, which can take extra draws). */
function nextDraws(): { numbers: number[]; name: string; id: string } {
  const numbers = [random(), random(), random()];
  const batter = generateBatter('giants', 22, '遊撃手', 190);
  return { numbers, name: batter.name, id: batter.id };
}

let reference: { built: BuiltWorld; next: ReturnType<typeof nextDraws> } | null = null;
function built(): NonNullable<typeof reference> {
  if (!reference) {
    const world = buildNewWorld(SEED);
    reference = { built: structuredClone(world), next: nextDraws() };
    resetRandom();
  }
  return reference;
}

test('the world crosses from the worker whole (nothing a message cannot carry)', () => {
  const { built: world } = built();
  const again = structuredClone(world);
  assert.equal(JSON.stringify(again), JSON.stringify(world));
  assert.equal(world.seed, SEED);
  assert.equal(world.random.seed, SEED);
  assert.ok(Object.keys(world.opening.openingTeams).length === 12);
});

test('the page goes on from a world made in the worker exactly as from its own', () => {
  const { built: world, next } = built();
  // The page has been drawing for something else meanwhile (an earlier game).
  seedMainRandom(7);
  random();
  generateBatter('tigers', 30, '捕手', 190);
  adoptBuiltWorld(structuredClone(world));
  assert.deepEqual(mainRandomState(), world.random);
  assert.deepEqual(nextDraws(), next);
  resetRandom();
});

test('the same seed makes the same world, and the stages are reported in order', async () => {
  const { built: world } = built();
  const stages: string[] = [];
  // Node has no Worker: the client builds here after a moment, as an old browser would.
  const result = await buildWorld(SEED, (stage) => stages.push(stage)).promise;
  assert.equal(JSON.stringify(result), JSON.stringify(world));
  assert.deepEqual(stages, ['settling']);
  resetRandom();
});

test('a build no longer wanted is dropped before it starts', async () => {
  const run = buildWorld(SEED + 1, () => {});
  run.cancel();
  const outcome = await Promise.race([
    run.promise.then(() => 'built'),
    new Promise((resolve) => setTimeout(() => resolve('dropped'), 200)),
  ]);
  assert.equal(outcome, 'dropped');
});
