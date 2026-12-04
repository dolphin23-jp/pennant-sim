import assert from 'node:assert/strict';
import test from 'node:test';

import { createStore } from '../src/state/store';

test('a store tells its listeners of each change, and only of changes', () => {
  const store = createStore({ skip: null as number | null });
  const heard: Array<number | null> = [];
  const stop = store.subscribe(() => heard.push(store.get().skip));
  const first = { skip: 1 };
  store.set(first);
  store.set(first); // the same value: no news
  store.set({ skip: 2 });
  stop();
  store.set({ skip: 3 });
  assert.deepEqual(heard, [1, 2]);
  assert.equal(store.get().skip, 3);
});

test('a listener that unsubscribes while being told does not stop the others', () => {
  const store = createStore(0);
  const heard: string[] = [];
  const stopA = store.subscribe(() => {
    heard.push('a');
    stopA();
  });
  store.subscribe(() => heard.push('b'));
  store.set(1);
  store.set(2);
  assert.deepEqual(heard, ['a', 'b', 'b']);
});
