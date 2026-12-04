import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  mainRandomState,
  random,
  resetRandom,
  restoreMainRandom,
  seedMainRandom,
  seededRandom,
  uid,
} from '../src/engine';
import { migrateRandomState } from '../src/state/storage';

test('the main stream: the same seed draws the same numbers and hands out the same ids', () => {
  try {
    seedMainRandom(12345);
    const first = [random(), random(), uid(), random()];
    seedMainRandom(12345);
    const second = [random(), random(), uid(), random()];
    assert.deepEqual(second, first);
    // The stream is mulberry32, as seededRandom is.
    const reference = seededRandom(12345);
    seedMainRandom(12345);
    assert.equal(random(), reference());
  } finally {
    resetRandom();
  }
});

test('the main stream: a saved state continues exactly where it was (no reroll by reloading)', () => {
  try {
    seedMainRandom(987654321);
    for (let draw = 0; draw < 1000; draw += 1) random();
    uid();
    const saved = mainRandomState();
    assert.ok(saved);
    // Through JSON, as a save goes.
    const restored = JSON.parse(JSON.stringify(saved)) as typeof saved;
    const ahead = [random(), uid(), random(), uid()];
    // Elsewhere (another game, Math.random) in between.
    seedMainRandom(1);
    random();
    restoreMainRandom(restored);
    assert.deepEqual([random(), uid(), random(), uid()], ahead);
    assert.equal(mainRandomState()?.seed, 987654321);
  } finally {
    resetRandom();
  }
});

test('ids stay one draw each and never clash within a game', () => {
  try {
    seedMainRandom(7);
    const ids = new Set(Array.from({ length: 5000 }, () => uid()));
    assert.equal(ids.size, 5000);
    // One draw per id, as before, so seeded runs and the baseline keep their streams.
    seedMainRandom(99);
    uid();
    const afterId = random();
    seedMainRandom(99);
    random();
    assert.equal(random(), afterId);
  } finally {
    resetRandom();
  }
});

test('a test stream or Math.random has no state to save', () => {
  try {
    assert.equal(mainRandomState(), null);
    seedMainRandom(5);
    configureRandom(seededRandom(5));
    assert.equal(mainRandomState(), null);
  } finally {
    resetRandom();
  }
});

test('a saved stream is kept only when it is whole', () => {
  assert.deepEqual(migrateRandomState({ seed: 1, state: 2, uidCount: 3 }), {
    rng: { seed: 1, state: 2, uidCount: 3 },
  });
  assert.deepEqual(migrateRandomState(undefined), {});
  assert.deepEqual(migrateRandomState({ seed: -1, state: 2, uidCount: 0 }), {});
  assert.deepEqual(migrateRandomState({ seed: 1, state: 2 ** 32, uidCount: 0 }), {});
  assert.deepEqual(migrateRandomState({ seed: 1, state: 2, uidCount: 1.5 }), {});
  assert.deepEqual(migrateRandomState({ seed: '1', state: 2, uidCount: 0 }), {});
});
