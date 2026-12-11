import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  CONFETTI_ATLAS_PIECES,
  STREAK_SIGNAL_FROM,
  allStarConfetti,
  magicLampKey,
  magicLampStep,
  monthlyMvpCalendar,
  parseMagicLamp,
  streakSignal,
} from '../src/components/widgets/seasonSignals';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('the magic lamp is remembered per world, season and club', () => {
  assert.equal(magicLampKey('w1', 2026, 'giants'), 'pennant-sim:magicLamp:w1:2026:giants');
  assert.notEqual(magicLampKey('w1', 2026, 'giants'), magicLampKey('w1', 2027, 'giants'));
  assert.notEqual(magicLampKey('w1', 2026, 'giants'), magicLampKey('w2', 2026, 'giants'));
  assert.notEqual(magicLampKey('w1', 2026, 'giants'), magicLampKey('w1', 2026, 'tigers'));
  // No world id yet: nothing to remember it under.
  assert.equal(magicLampKey('', 2026, 'giants'), null);
  assert.equal(magicLampKey('w1', Number.NaN, 'giants'), null);
});

test('a stored lamp reads back only as lit or out', () => {
  assert.equal(parseMagicLamp('lit'), 'lit');
  assert.equal(parseMagicLamp('out'), 'out');
  assert.equal(parseMagicLamp(null), null);
  assert.equal(parseMagicLamp(undefined), null);
  assert.equal(parseMagicLamp('true'), null);
});

test('the board lights up the first time the number is shown, not again while it stays lit', () => {
  assert.deepEqual(magicLampStep(null, true), { lightUp: true, memory: 'lit' });
  assert.deepEqual(magicLampStep('lit', true), { lightUp: false, memory: 'lit' });
  // Not shown yet: nothing to remember.
  assert.deepEqual(magicLampStep(null, false), { lightUp: false, memory: null });
});

test('a magic number that went out lights up again when it is re-lit', () => {
  const out = magicLampStep('lit', false);
  assert.deepEqual(out, { lightUp: false, memory: 'out' });
  assert.deepEqual(magicLampStep(out.memory, false), { lightUp: false, memory: 'out' });
  assert.deepEqual(magicLampStep(out.memory, true), { lightUp: true, memory: 'lit' });
});

test('three straight wins burn, three straight losses rain', () => {
  assert.equal(STREAK_SIGNAL_FROM, 3);
  assert.equal(streakSignal('3連勝'), 'fire');
  assert.equal(streakSignal('3連敗'), 'rain');
  assert.equal(streakSignal('10連勝'), 'fire');
  assert.equal(streakSignal('12連敗'), 'rain');
  assert.equal(streakSignal(' 4連勝 '), 'fire');
});

test('shorter runs, ties and no games show no streak icon', () => {
  assert.equal(streakSignal('1連勝'), null);
  assert.equal(streakSignal('2連勝'), null);
  assert.equal(streakSignal('2連敗'), null);
  assert.equal(streakSignal('0連勝'), null);
  // A tie ends a run: deriveTeamForm writes "1分", "2分".
  assert.equal(streakSignal('1分'), null);
  assert.equal(streakSignal('3分'), null);
  assert.equal(streakSignal('-'), null);
  assert.equal(streakSignal('—'), null);
  assert.equal(streakSignal('―'), null);
  assert.equal(streakSignal(''), null);
  assert.equal(streakSignal(undefined), null);
  assert.equal(streakSignal('連勝'), null);
  assert.equal(streakSignal('3連勝中'), null);
});

test('the All-Star confetti is mostly stars, fixed, and spread across the card', () => {
  const pieces = allStarConfetti(16);
  assert.equal(pieces.length, 16);
  assert.deepEqual(allStarConfetti(16), pieces, 'the same layout on every render');
  for (const piece of pieces) {
    assert.ok(Number.isInteger(piece.piece));
    assert.ok(piece.piece >= 0 && piece.piece < CONFETTI_ATLAS_PIECES);
    assert.ok(piece.x >= 0 && piece.x <= 100);
    assert.ok(piece.delay <= 0, 'each piece starts part-way through its fall');
    assert.ok(piece.duration >= 6);
    assert.ok(piece.size >= 10 && piece.size <= 24);
    assert.ok(Math.abs(piece.drift) <= 30);
  }
  const ribbons = pieces.filter((piece) => piece.piece < 3).length;
  assert.ok(ribbons > 0 && ribbons < pieces.length / 3);
  assert.ok(new Set(pieces.map((piece) => piece.piece)).size >= 10, 'a mix of stars');
  assert.ok(Math.min(...pieces.map((piece) => piece.x)) < 20);
  assert.ok(Math.max(...pieces.map((piece) => piece.x)) > 80);
});

test('a monthly MVP notice turns the calendar to its month', () => {
  assert.deepEqual(monthlyMvpCalendar('mmvp:2026:5月:central:bat'), {
    year: 2026,
    month: '5',
    kind: '打者',
  });
  assert.deepEqual(monthlyMvpCalendar('mmvp:2027:3・4月:pacific:pit'), {
    year: 2027,
    month: '3・4',
    kind: '投手',
  });
  assert.equal(monthlyMvpCalendar('mmvp:2026:9・10月:central:pit')?.month, '9・10');
  assert.equal(monthlyMvpCalendar('mmvp:2026:7月:central')?.kind, '');
});

test('other notices and unreadable ids get no calendar', () => {
  assert.equal(monthlyMvpCalendar('magic:2026:giants'), null);
  assert.equal(monthlyMvpCalendar('midmile:abc'), null);
  assert.equal(monthlyMvpCalendar('mmvp:'), null);
  assert.equal(monthlyMvpCalendar('mmvp:2026'), null);
  assert.equal(monthlyMvpCalendar('mmvp:year:5月:central:bat'), null);
  assert.equal(monthlyMvpCalendar('mmvp:2026:五月:central:bat'), null);
});

test('every new animation stands still when effects are reduced', () => {
  const css = readFileSync(join(root, 'src/styles/season-signals.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  const firstReduced = css.indexOf(":root[data-effects='reduced']");
  assert.ok(firstReduced > 0);
  const main = css.slice(0, firstReduced);
  const reduced = css.slice(firstReduced);
  const media = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  const animated = new Set<string>();
  for (const block of main.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/\banimation\s*:/.test(block[2]!)) continue;
    for (const selector of block[1]!.split(',')) animated.add(selector.trim());
  }
  assert.ok(animated.size >= 8);
  for (const selector of animated) {
    assert.ok(
      reduced.includes(`:root[data-effects='reduced'] ${selector}`),
      `${selector} is still under data-effects='reduced'`,
    );
    assert.ok(media.includes(selector), `${selector} is still under prefers-reduced-motion`);
  }
  // Continuous animations move only transform and opacity.
  for (const name of ['streak-icon-flicker', 'streak-icon-drift', 'all-star-confetti-fall']) {
    const body = css.slice(css.indexOf(`@keyframes ${name}`));
    const keyframes = body.slice(0, body.indexOf('\n}\n'));
    for (const prop of keyframes.matchAll(/^\s*([a-z-]+)\s*:/gm))
      assert.ok(['transform', 'opacity'].includes(prop[1]!), `${name} animates ${prop[1]}`);
  }
});
