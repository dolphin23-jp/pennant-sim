// 6c: the game keeps going when the browser refuses it something (site data blocked, a full
// quota), a page that does not hold the saves cannot play on, and a phone's screen (sideways,
// narrow) shows what it should.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  clearSessionPreferences,
  hasPreference,
  readJsonPreference,
  readPreference,
  writePreference,
} from '../src/state/preferenceStore';
import { canWrite, isReadOnly } from '../src/state/tabLock';
import { bubbleShift } from '../src/components/bubbleShift';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Runs `body` with `window` standing in for a browser whose storage behaves as given. */
function withWindow(storage: () => Partial<Storage>, body: () => void): void {
  const previous = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    get localStorage() {
      return storage();
    },
  };
  clearSessionPreferences();
  try {
    body();
  } finally {
    clearSessionPreferences();
    (globalThis as { window?: unknown }).window = previous;
  }
}

test('preferences: site data blocked (reading localStorage throws) keeps them for the session', () => {
  withWindow(
    () => {
      throw new Error('SecurityError: The operation is insecure.');
    },
    () => {
      assert.equal(readPreference('pennant-sim-theme'), null);
      assert.equal(hasPreference('pennant-sim-theme'), false);
      writePreference('pennant-sim-theme', 'light');
      assert.equal(readPreference('pennant-sim-theme'), 'light');
      assert.equal(hasPreference('pennant-sim-theme'), true);
      writePreference('pennant-sim:guide:v1', JSON.stringify({ dismissed: true }));
      assert.deepEqual(readJsonPreference('pennant-sim:guide:v1'), { dismissed: true });
    },
  );
});

test('preferences: a full quota (setItem throws) still reads back what was set', () => {
  const stored = new Map<string, string>([['pennant-sim:liveSpeed', '2']]);
  const storage: Partial<Storage> = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  withWindow(
    () => storage,
    () => {
      assert.equal(readPreference('pennant-sim:liveSpeed'), '2');
      writePreference('pennant-sim:liveSpeed', '4');
      // The browser kept the old value; this session's is the one that counts.
      assert.equal(stored.get('pennant-sim:liveSpeed'), '2');
      assert.equal(readPreference('pennant-sim:liveSpeed'), '4');
    },
  );
});

test('preferences: a working storage is written through, and bad JSON reads as nothing', () => {
  const stored = new Map<string, string>([['broken', '{not json']]);
  const storage: Partial<Storage> = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  };
  withWindow(
    () => storage,
    () => {
      writePreference('pennant-sim:managerFrequency', 'few');
      assert.equal(stored.get('pennant-sim:managerFrequency'), 'few');
      assert.equal(readJsonPreference('broken'), null);
    },
  );
  // Without a window at all (the engine's tests, a worker), nothing is stored or read.
  clearSessionPreferences();
  assert.equal(readPreference('anything'), null);
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test('only the preference store and the save backends touch localStorage', () => {
  // Anything else would be one more place where a blocked storage can stop the game.
  const allowed = new Set(['src/state/preferenceStore.ts', 'src/state/save/backends.ts']);
  const offenders = sourceFiles(join(root, 'src'))
    .map((path) => relative(root, path).split('\\').join('/'))
    .filter((path) => !allowed.has(path))
    .filter((path) =>
      readFileSync(join(root, path), 'utf8')
        .split('\n')
        .some((line) => /\blocalStorage\b/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)),
    );
  assert.deepEqual(offenders, []);
});

test('a tab that does not hold the saves is read-only; one still asking is not held back', () => {
  assert.equal(isReadOnly('elsewhere'), true);
  assert.equal(isReadOnly('lost'), true);
  assert.equal(isReadOnly('held'), false);
  assert.equal(isReadOnly('unsupported'), false);
  assert.equal(isReadOnly('pending'), false);
  // Read-only and writing never overlap; 'pending' is neither (it settles in a moment).
  for (const access of ['pending', 'held', 'elsewhere', 'lost', 'unsupported'] as const)
    assert.ok(!(isReadOnly(access) && canWrite(access)), access);
});

test('a term bubble near the edge of a phone slides back inside the screen', () => {
  // A 260px bubble centred on a term at x=65 on a 360px screen starts at -65.
  assert.equal(bubbleShift({ left: -65, right: 195 }, 360), 73);
  // Near the right edge it slides left; in the middle it stays put.
  assert.equal(bubbleShift({ left: 200, right: 460 }, 360), -108);
  assert.equal(bubbleShift({ left: 50, right: 310 }, 360), 0);
  // Wider than the room (cannot happen with its max-width): starts at the left margin.
  assert.equal(bubbleShift({ left: -20, right: 400 }, 360), 28);
});

test('the おまかせ report keeps its chronicle in the scrolling body', () => {
  // As a row of its own it took the dialog's stretchy row and was squeezed to 0px.
  const source = readFileSync(join(root, 'src/components/widgets/AutoAdvanceReport.tsx'), 'utf8');
  const body = source.indexOf('className="auto-report__body"');
  const chronicle = source.indexOf('className="prose-era-chronicle"');
  const footer = source.indexOf('className="auto-report__footer"');
  assert.ok(body > 0 && chronicle > body && chronicle < footer);
});

test('short screens have their own layout, loaded after the others', () => {
  const main = readFileSync(join(root, 'src/main.tsx'), 'utf8');
  const imports = [...main.matchAll(/import '\.\/(styles[^']*\.css)';/g)].map((match) => match[1]);
  assert.equal(imports.at(-1), 'styles/short-screen.css');
  const css = readFileSync(join(root, 'src/styles/short-screen.css'), 'utf8');
  assert.match(css, /@media \(max-height: 500px\)/);
  for (const part of ['.player-modal__body', '.live > .live__stage', '.live > .live-end'])
    assert.ok(css.includes(part), part);
});
