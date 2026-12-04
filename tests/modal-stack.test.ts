import assert from 'node:assert/strict';
import test from 'node:test';

import { createModalStack, createScrollLock } from '../src/components/widgets/modalStack';

test('the last dialog opened is on top, and the one below takes over when it closes', () => {
  const stack = createModalStack();
  const below = stack.createId();
  const above = stack.createId();
  assert.equal(stack.top(), null);
  stack.push(below);
  assert.equal(stack.top(), below);
  stack.push(above);
  assert.equal(stack.top(), above);
  stack.remove(above);
  assert.equal(stack.top(), below);
  stack.remove(below);
  assert.equal(stack.top(), null);
});

test('a dialog that steps aside keeps its place but is skipped for the top', () => {
  const stack = createModalStack();
  const [first, second, third] = [stack.createId(), stack.createId(), stack.createId()];
  stack.push(first);
  stack.push(second);
  stack.push(third, true);
  // The third opened last but waits for the second (a celebration behind the player dialog).
  assert.equal(stack.top(), second);
  stack.setYielding(second, true);
  assert.equal(stack.top(), first);
  stack.setYielding(third, false);
  assert.equal(stack.top(), third);
  // Stepping back keeps the order the dialogs opened in.
  stack.setYielding(second, false);
  assert.equal(stack.top(), third);
});

test('the stack tells its listeners about changes only', () => {
  const stack = createModalStack();
  let calls = 0;
  const unsubscribe = stack.subscribe(() => {
    calls += 1;
  });
  const id = stack.createId();
  stack.push(id);
  stack.push(id);
  stack.setYielding(id, false);
  stack.setYielding(id, true);
  stack.remove(id);
  stack.remove(id);
  assert.equal(calls, 3);
  unsubscribe();
  stack.push(stack.createId());
  assert.equal(calls, 3);
});

test('the scroll lock holds while any dialog holds it and restores the page after the last', () => {
  const style = { overflow: 'auto' };
  const lock = createScrollLock(() => style);
  const releaseOuter = lock.acquire();
  assert.equal(style.overflow, 'hidden');
  const releaseInner = lock.acquire();
  assert.equal(lock.holders, 2);
  // The outer dialog closing first must not unlock the page under the inner one.
  releaseOuter();
  assert.equal(style.overflow, 'hidden');
  releaseOuter();
  assert.equal(lock.holders, 1);
  releaseInner();
  assert.equal(style.overflow, 'auto');
  assert.equal(lock.holders, 0);
});

test('the scroll lock does nothing without a page', () => {
  const lock = createScrollLock(() => null);
  const release = lock.acquire();
  assert.equal(lock.holders, 0);
  release();
  assert.equal(lock.holders, 0);
});
