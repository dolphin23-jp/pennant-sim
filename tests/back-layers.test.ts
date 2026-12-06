import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TRAVERSAL_TIMEOUT_MS,
  createBackLayers,
  type BackLayer,
} from '../src/components/widgets/backLayers';

/**
 * A browser history as Chromium behaves: the page before the game is entry 0 and the game is
 * entry 1. A traversal lands later than the call, at the entry it aimed for when it was called,
 * and an entry added while one is on its way is lost (checked in the browser: history.back()
 * then pushState in the same task leaves the length unchanged, and the next back leaves the page).
 */
function fakeBrowser() {
  const state = {
    length: 2,
    index: 1,
    lowest: 1,
    pending: [] as number[],
    soon: [] as Array<() => void>,
    timers: [] as Array<() => void>,
  };
  const layers = createBackLayers({
    push: () => {
      if (state.pending.length) return;
      state.index += 1;
      state.length = state.index + 1;
    },
    back: (count) => {
      state.pending.push(state.index - count);
    },
    soon: (run) => {
      state.soon.push(run);
    },
    after: (_ms, run) => {
      state.timers.push(run);
    },
  });
  const goTo = (index: number) => {
    state.index = Math.max(0, index);
    state.lowest = Math.min(state.lowest, state.index);
  };
  return {
    state,
    layers,
    /** The render is over: the microtasks run. */
    endRender() {
      while (state.soon.length) state.soon.shift()!();
    },
    /** Our traversals land, each with its popstate. */
    land() {
      while (state.pending.length) {
        goTo(state.pending.shift()!);
        layers.popped();
      }
    },
    /** The player presses the browser's back button. */
    pressBack() {
      goTo(state.index - 1);
      layers.popped();
    },
    runTimers() {
      while (state.timers.length) state.timers.shift()!();
    },
  };
}

const layer = (close: () => boolean | void = () => undefined): BackLayer => ({ close });
const settle = async () => {
  for (let i = 0; i < 3; i += 1) await Promise.resolve();
};

test('one dialog closing as the next opens hands over its entry, and the game is not left', () => {
  const browser = fakeBrowser();
  const first = layer();
  browser.layers.open(first);
  browser.endRender();
  assert.equal(browser.state.index, 2);
  // FA補償 owed twice: the first answered, the second opens in the same render.
  const second = layer();
  browser.layers.release(first);
  browser.layers.open(second);
  browser.endRender();
  browser.land();
  assert.equal(browser.state.index, 2, 'the second dialog has the entry');
  browser.layers.release(second);
  browser.endRender();
  browser.land();
  assert.equal(browser.state.index, 1, 'back on the game, with no dialog open');
  assert.equal(browser.state.lowest, 1, 'the page before the game was never reached');
});

test('a dialog opening while our traversal is on its way gets its entry once it lands', () => {
  const browser = fakeBrowser();
  const first = layer();
  browser.layers.open(first);
  browser.layers.release(first);
  browser.endRender();
  // The traversal for the first one has started; the next dialog opens in a later task.
  const second = layer();
  browser.layers.open(second);
  browser.land();
  assert.equal(browser.state.index, 2);
  browser.layers.release(second);
  browser.endRender();
  browser.land();
  assert.equal(browser.state.index, 1);
  assert.equal(browser.state.lowest, 1);
});

test('closing several at once goes back once, by all of their entries', () => {
  const browser = fakeBrowser();
  const [below, above] = [layer(), layer()];
  browser.layers.open(below);
  browser.layers.open(above);
  assert.equal(browser.state.index, 3);
  browser.layers.release(above);
  browser.layers.release(below);
  browser.endRender();
  assert.deepEqual(browser.state.pending, [1]);
  browser.land();
  assert.equal(browser.state.index, 1);
});

test('the back button closes the top layer, and one that must stay open gets its entry back', async () => {
  const browser = fakeBrowser();
  let closed = 0;
  const answerable = layer(() => {
    closed += 1;
  });
  const mustAnswer = layer(() => false);
  browser.layers.open(answerable);
  browser.layers.open(mustAnswer);
  browser.pressBack();
  await settle();
  assert.equal(browser.state.index, 3, 'still open, with its entry back');
  assert.equal(closed, 0);
  // Answered: it gives its entry back, and the back button now reaches the one below.
  browser.layers.release(mustAnswer);
  browser.endRender();
  browser.land();
  assert.equal(browser.state.index, 2);
  browser.pressBack();
  await settle();
  assert.equal(closed, 1);
  // Its component then unmounts: the entry is already gone, so nothing more goes back.
  browser.layers.release(answerable);
  browser.endRender();
  assert.deepEqual(browser.state.pending, []);
  assert.equal(browser.state.index, 1);
});

test('a dialog closed before its entry was added adds none', () => {
  const browser = fakeBrowser();
  const first = layer();
  browser.layers.open(first);
  browser.layers.release(first);
  browser.endRender();
  const brief = layer();
  browser.layers.open(brief);
  browser.layers.release(brief);
  browser.endRender();
  browser.land();
  assert.equal(browser.state.index, 1);
  assert.equal(browser.state.lowest, 1);
});

test('a traversal that never lands stops holding the next entries back', () => {
  assert.ok(TRAVERSAL_TIMEOUT_MS >= 500);
  const browser = fakeBrowser();
  const first = layer();
  browser.layers.open(first);
  browser.layers.release(first);
  browser.endRender();
  // Its popstate never comes (nothing to go back to).
  browser.state.pending.length = 0;
  const second = layer();
  browser.layers.open(second);
  assert.equal(browser.state.index, 2, 'still waiting');
  browser.runTimers();
  assert.equal(browser.state.index, 3, 'the waiting entry is added');
});
