import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { HeroPodiumCard } from '../src/components/live/HeroPodiumCard';
import { heroPodiumFor } from '../src/components/live/heroPodium';
import {
  flightFrames,
  flightMs,
  pitchMovement,
  pitchPath,
  pointOnPath,
  releasePoint,
} from '../src/components/live/pitchPath';
import { PITCH_TYPES } from '../src/data/constants';
import type { Player } from '../src/engine';
import { batter, box, pitcher } from './featFixtures';

// The test runner compiles the app's JSX to React.createElement (Vite uses the automatic
// runtime), so React is put where the compiled component looks for it.
(globalThis as { React?: typeof React }).React = React;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'src/styles/live-moments.css'), 'utf8');

/* ---------------------------------------------------------------- F1 投球の軌道 */

test('every pitch type in the game has its own movement', () => {
  const seen = new Set<string>();
  for (const type of PITCH_TYPES) {
    const move = pitchMovement(type);
    assert.ok(move.late > 0 && move.late < 1, type);
    seen.add(`${move.arm}:${move.drop}:${move.late}`);
  }
  assert.equal(seen.size, PITCH_TYPES.length);
  // An unknown type still flies, nearly straight.
  assert.ok(Math.abs(pitchMovement('ナックル').arm) <= 1);
});

test('a pitch leaves from the arm side of the mound and ends where it crossed the plate', () => {
  const end = { x: 60, y: 50 };
  for (const throws of ['R', 'L'] as const) {
    const path = pitchPath({ type: '直球', kmh: 148 }, throws, end);
    assert.deepEqual(path.start, releasePoint(throws));
    assert.deepEqual(pointOnPath(path, 0), path.start);
    const last = pointOnPath(path, 1);
    assert.ok(Math.abs(last.x - end.x) < 1e-9 && Math.abs(last.y - end.y) < 1e-9);
    assert.match(path.d, /^M [\d.]+ [\d.]+ C [\d.]+ [\d.]+ [\d.]+ [\d.]+ 60 50$/);
  }
  // Seen from behind the catcher, a right-hander's arm is on the left.
  assert.ok(releasePoint('R').x < 50 && releasePoint('L').x > 50);
  assert.ok(releasePoint('R').y < 30, 'released high and far');
});

test('a slider breaks to the glove side, a shuuto to the arm side, mirrored for a lefty', () => {
  const end = { x: 50, y: 50 };
  // Where the pitch is heading just before its break, against where it ends.
  const headedX = (type: string, throws: 'R' | 'L') =>
    pitchPath({ type, kmh: 135 }, throws, end).c2.x;
  // A right-hander's slider moves toward first base (right): it was headed left of the spot.
  assert.ok(headedX('スライダー', 'R') < end.x);
  assert.ok(headedX('スライダー', 'L') > end.x);
  assert.ok(headedX('シュート', 'R') > end.x);
  assert.ok(headedX('シュート', 'L') < end.x);
});

test('a curveball loops and drops early, a forkball drops late', () => {
  const end = { x: 50, y: 60 };
  const curve = pitchPath({ type: 'カーブ', kmh: 112 }, 'R', end);
  const fork = pitchPath({ type: 'フォーク', kmh: 138 }, 'R', end);
  const straight = pitchPath({ type: '直球', kmh: 150 }, 'R', end);
  // The curve rises out of the hand: its first control point sits above the release.
  assert.ok(curve.c1.y < curve.start.y);
  // Both drop far more than a fastball: on its way in, each was aimed well above the spot.
  const aimedAbove = (p: typeof curve, type: string) =>
    p.start.y + (end.y - p.start.y) * pitchMovement(type).late - p.c2.y;
  assert.ok(aimedAbove(curve, 'カーブ') > aimedAbove(straight, '直球') + 4);
  assert.ok(aimedAbove(fork, 'フォーク') > aimedAbove(straight, '直球') + 4);
  // The fork keeps its line for longer: its second control point is nearer the plate.
  const along = (p: typeof curve) => (p.c2.y - p.start.y) / (end.y - p.start.y);
  assert.ok(pitchMovement('フォーク').late > pitchMovement('カーブ').late);
  assert.ok(along(fork) > along(curve));
});

test('slower pitches stay in the air longer, within bounds', () => {
  assert.ok(flightMs(110) > flightMs(135));
  assert.ok(flightMs(135) > flightMs(155));
  assert.equal(flightMs(300), 380);
  assert.equal(flightMs(20), 900);
  assert.equal(flightMs(Number.NaN), flightMs(140));
});

test('the flight frames run from the hand to the spot, evenly by distance, the ball growing', () => {
  const path = pitchPath({ type: 'スライダー', kmh: 132 }, 'R', { x: 62, y: 40 });
  const frames = flightFrames(path, 12);
  assert.equal(frames.length, 12);
  assert.equal(frames[0]!.offset, 0);
  assert.equal(frames.at(-1)!.offset, 1);
  assert.deepEqual([frames.at(-1)!.dx, frames.at(-1)!.dy], [0, 0]);
  assert.ok(Math.abs(frames[0]!.dx - (path.start.x - 62)) < 0.05);
  assert.ok(Math.abs(frames[0]!.dy - (path.start.y - 40)) < 0.05);
  for (let i = 1; i < frames.length; i += 1) {
    assert.ok(frames[i]!.scale >= frames[i - 1]!.scale, 'grows as it comes closer');
    assert.ok(frames[i]!.offset > frames[i - 1]!.offset);
  }
  assert.ok(frames[0]!.scale < 0.3 && frames.at(-1)!.scale === 1);
  // Evenly spaced along the curve: neighbouring steps cover about the same distance.
  const steps = frames
    .slice(1)
    .map((frame, i) => Math.hypot(frame.dx - frames[i]!.dx, frame.dy - frames[i]!.dy));
  const mean = steps.reduce((sum, step) => sum + step, 0) / steps.length;
  for (const step of steps) assert.ok(Math.abs(step - mean) < mean * 0.15);
});

/* ---------------------------------------------------------------- F3 お立ち台 */

const heroBatter = batter({
  playerId: 'bat-hero',
  name: '轟 大輔',
  teamKey: 'giants',
  h: 3,
  hr: 2,
  rbi: 5,
});

const players = new Map<string, Player>([
  ['bat-hero', { id: 'bat-hero', name: '轟 大輔', age: 27, jerseyNumber: 55 } as Player],
]);

test('the win goes to the podium with its hero and uniform number', () => {
  const game = box({
    homeScore: 6,
    awayScore: 2,
    batterLines: [heroBatter],
    pitcherLines: [
      pitcher({ ip3: 18, er: 2, k: 4 }),
      pitcher({ playerId: 'pit-9', teamKey: 'tigers', decision: 'L' }),
    ],
  });
  const podium = heroPodiumFor(game, 'giants', players);
  assert.ok(podium);
  assert.equal(podium.hero.heroName, '轟 大輔');
  assert.equal(podium.hero.teamKey, 'giants');
  assert.equal(podium.number, 55);
  assert.equal(podium.walkoff, false);
  assert.equal(podium.shutout, false);
});

test('no podium after a loss, a tie or without a box score', () => {
  const game = box({ homeScore: 6, awayScore: 2, batterLines: [heroBatter] });
  // The user's club is the one that lost.
  assert.equal(heroPodiumFor(game, 'tigers', players), null);
  assert.equal(heroPodiumFor(box({ tie: true, homeScore: 2, awayScore: 2 }), 'giants'), null);
  assert.equal(heroPodiumFor(null, 'giants'), null);
  // A game the user's club was not in (an All-Star Game, another club's): the winners' hero.
  assert.ok(heroPodiumFor(game, null, players));
  assert.ok(heroPodiumFor(game, 'carp', players));
});

test('a walk-off and a shutout are marked; the number is left out when unknown', () => {
  const walkoff = box({
    homeScore: 4,
    awayScore: 3,
    batterLines: [heroBatter],
    notableEvents: [
      { type: 'walkoffHr', teamKey: 'giants', playerId: 'bat-hero', text: 'サヨナラ本塁打' },
    ] as never,
  });
  const podium = heroPodiumFor(walkoff, 'giants');
  assert.ok(podium);
  assert.equal(podium.walkoff, true);
  assert.equal(podium.shutout, false);
  assert.equal(podium.number, null);
  // The losers' walk-off does not count (it cannot happen, but the check is by team).
  const shutout = heroPodiumFor(box(), 'giants');
  assert.ok(shutout);
  assert.equal(shutout.shutout, true);
  assert.equal(shutout.walkoff, false);
});

test('the podium names the hero on the backdrop and gives their words, still without effects', () => {
  const podium = heroPodiumFor(
    box({
      homeScore: 4,
      awayScore: 3,
      batterLines: [heroBatter],
      notableEvents: [
        { type: 'walkoff', teamKey: 'giants', playerId: 'bat-hero', text: 'サヨナラ' },
      ] as never,
    }),
    'giants',
    players,
  )!;
  const still = renderToStaticMarkup(createElement(HeroPodiumCard, { podium, animate: false }));
  assert.match(still, /hero-podium__name[^>]*>轟 大輔</);
  assert.match(still, /#55/);
  assert.match(still, /hero-podium__seal">サヨナラ</);
  assert.ok(still.includes(podium.hero.quote));
  assert.ok(still.includes(podium.hero.statSummary));
  // Without effects: no flashes, no confetti, no entrance.
  assert.doesNotMatch(still, /hero-podium__flash|hero-podium__confetti|hero-podium--live/);
  const live = renderToStaticMarkup(createElement(HeroPodiumCard, { podium, animate: true }));
  assert.equal(live.match(/hero-podium__flash/g)?.length, 3);
  assert.match(live, /hero-podium__confetti/);
  assert.match(live, /hero-podium--live/);
});

test('nine scoreless innings without the decision are not a complete-game win', () => {
  // A 1-0 walk-off in the 12th: the starter threw nine scoreless innings and got no decision.
  const starter = pitcher({
    playerId: 'pit-start',
    name: '大塚 優仁',
    decision: null,
    ip3: 27,
    k: 8,
  });
  const reliever = pitcher({
    playerId: 'pit-win',
    name: '救援 投手',
    appearanceOrder: 2,
    role: 'relief',
    decision: 'W',
    ip3: 9,
    k: 2,
    seasonWAfter: 1,
  });
  const hitter = batter({ playerId: 'bat-wo', name: '決勝 打者', h: 1, rbi: 1 });
  const game = box({
    homeScore: 1,
    awayScore: 0,
    extraInnings: true,
    walkoff: true,
    batterLines: [hitter],
    pitcherLines: [
      starter,
      reliever,
      pitcher({ playerId: 'pit-9', teamKey: 'tigers', decision: 'L' }),
    ],
    notableEvents: [
      { type: 'walkoff', teamKey: 'giants', playerId: 'bat-wo', text: 'サヨナラ' },
    ] as never,
  });
  const podium = heroPodiumFor(game, 'giants');
  assert.ok(podium);
  assert.equal(podium.hero.heroName, '決勝 打者');
  assert.equal(podium.walkoff, true);
  // With no batter to choose, the starter stands there for the innings pitched, not a win.
  const pitchersOnly = heroPodiumFor({ ...game, batterLines: [], notableEvents: [] }, 'giants');
  assert.ok(pitchersOnly);
  assert.equal(pitchersOnly.hero.heroId, 'pit-start');
  assert.equal(pitchersOnly.hero.roleBadge, '好投・お立ち台');
  assert.doesNotMatch(pitchersOnly.hero.statSummary, /勝目/);
  assert.doesNotMatch(pitchersOnly.hero.quote, /最後までマウンドを譲らない/);
});

/* ---------------------------------------------------------------- reduced effects */

test('the podium and the pitch flight rest without effects', () => {
  for (const guard of [":root[data-effects='reduced']", '@media (prefers-reduced-motion: reduce)'])
    assert.ok(css.includes(guard), guard);
  for (const part of [
    '.hero-podium__flash',
    '.hero-podium__confetti',
    '.zone__pop',
    '.zone__swing',
  ]) {
    const reduced = css.slice(css.indexOf(":root[data-effects='reduced']"));
    assert.ok(reduced.includes(part), part);
  }
  // Only one-shot animations here; none loops forever.
  assert.doesNotMatch(css, /infinite/);
});
