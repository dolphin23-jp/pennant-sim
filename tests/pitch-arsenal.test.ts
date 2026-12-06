import assert from 'node:assert/strict';
import test from 'node:test';

import type { Player } from '../src/engine';
import { breakLevel, describePitchArsenal } from '../src/components/widgets/pitchArsenal';

function pitcher(throwsHand: '右' | '左'): Player {
  return {
    id: 'p1',
    name: '投手',
    age: 27,
    tk: 'G',
    isP: true,
    role: '先発',
    mat: '通常',
    hand: { th: throwsHand, bat: throwsHand },
    p: {
      vel: 60,
      ctrl: 55,
      stam: 60,
      nobi: 52,
      fld: 50,
      pitches: [
        { type: 'スライダー', shr: 70, brk: 64, ctl: 48 },
        { type: '直球', shr: 60, brk: 0, ctl: 57 },
        { type: 'フォーク', shr: 58, brk: 80, ctl: 40 },
      ],
    },
  } as unknown as Player;
}

test('break levels run from 1 to 7 around the settled-league median', () => {
  assert.equal(breakLevel(1), 1);
  assert.equal(breakLevel(24), 1);
  assert.equal(breakLevel(45), 3);
  assert.equal(breakLevel(70), 5);
  assert.equal(breakLevel(90), 7);
  assert.equal(breakLevel(130), 7);
});

test('the arsenal lists the fastball first and marks the breaking ball with the most stuff', () => {
  const arsenal = describePitchArsenal(pitcher('右'));
  assert.deepEqual(
    arsenal.entries.map((entry) => entry.type),
    ['直球', 'スライダー', 'フォーク'],
  );
  const [fastball, slider, fork] = arsenal.entries;
  assert.equal(fastball.isFastball, true);
  assert.equal(fastball.breakLevel, 0);
  // The fastball is graded on movement (ノビ), not on the velocity its entry mirrors.
  assert.equal(fastball.sharpness, 52);
  // キレ and 変化量 together (7a): the fork's 58/80 edges the slider's 70/64.
  assert.equal(slider.isOutPitch, false);
  assert.equal(fork.isOutPitch, true);
  assert.equal(fork.breakLevel, 6);
  assert.equal(slider.sharpnessGrade, 'B');
  assert.equal(arsenal.fastballKmh != null && arsenal.fastballKmh > 120, true);
});

test('a left-hander sees the break chart mirrored', () => {
  const right = describePitchArsenal(pitcher('右')).entries.find((e) => e.type === 'スライダー');
  const left = describePitchArsenal(pitcher('左')).entries.find((e) => e.type === 'スライダー');
  assert.ok(right && left);
  assert.equal(left.angle, 180 - right.angle);
  // A drop keeps going straight down whichever arm throws it.
  const rightFork = describePitchArsenal(pitcher('右')).entries.find((e) => e.type === 'フォーク');
  const leftFork = describePitchArsenal(pitcher('左')).entries.find((e) => e.type === 'フォーク');
  assert.equal(rightFork?.angle, 90);
  assert.equal(leftFork?.angle, 90);
});
