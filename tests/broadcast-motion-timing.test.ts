import assert from 'node:assert/strict';
import test from 'node:test';

import { BALLPARKS } from '../src/data/ballparks';
import type { TeamKey } from '../src/engine';
import { STRIDE } from '../src/components/live/broadcast/broadcastScene';
import { fittedScript } from '../src/components/live/broadcast/director';
import { BASES, fenceProfile } from '../src/components/live/broadcast/fieldGeometry';
import { DELIVERY, flightTime } from '../src/components/live/broadcast/pitchFlight';
import { RUNNER_SPEED, TRANSFER, hasFieldPlay } from '../src/components/live/broadcast/playScript';
import {
  PLANT_PHASE,
  RELEASE_PHASE,
  SWING_CONTACT,
  SWING_LOAD,
  SWING_SECONDS,
} from '../src/components/live/broadcast/poses';
import { playedGames } from './helpers/playedGames';

/*
 * The broadcast's motions against how long the real ones take: the ranges sports
 * biomechanics and scouting commonly give for professional players (round figures, not one
 * player's: no real player's motion is copied). A change that pushes a motion out of its
 * range shows up here.
 */

test('a sprint takes real steps', () => {
  const step = STRIDE.run! / 2;
  // Top speed: about 1.7-2.4 m a step, 4-5 steps a second.
  assert.ok(step >= 1.7 && step <= 2.4, `step ${step} m`);
  const rate = RUNNER_SPEED / step;
  assert.ok(rate >= 4 && rate <= 5, `${rate.toFixed(2)} steps a second`);
});

test('the swing, the delivery and the pitch take as long as real ones', () => {
  // From the load to contact: about 0.13-0.20 s.
  const swing = (SWING_CONTACT - SWING_LOAD) * SWING_SECONDS;
  assert.ok(swing >= 0.13 && swing <= 0.2, `swing ${swing.toFixed(3)} s`);
  // From the stride foot coming down to the release: about 0.09-0.16 s.
  const arm = (RELEASE_PHASE - PLANT_PHASE) * DELIVERY;
  assert.ok(arm >= 0.09 && arm <= 0.16, `foot plant to release ${arm.toFixed(3)} s`);
  // Release to the plate: about 0.40-0.46 s at 140 km/h, 0.38-0.43 at 150.
  const at140 = flightTime(140);
  const at150 = flightTime(150);
  assert.ok(at140 >= 0.4 && at140 <= 0.46, `140 km/h in ${at140.toFixed(3)} s`);
  assert.ok(at150 >= 0.38 && at150 <= 0.43, `150 km/h in ${at150.toFixed(3)} s`);
});

test('an infielder gets rid of it, and a batter gets down the line, in real time', () => {
  // Glove to release on a routine ground ball: about 0.5-1.0 s.
  assert.ok(TRANSFER >= 0.5 && TRANSFER <= 1, `transfer ${TRANSFER} s`);
  // Home to first from the swing: about 3.9-4.7 s.
  const arrivals: number[] = [];
  for (const game of playedGames(3, 5)) {
    const fence = fenceProfile(BALLPARKS[game.homeKey as TeamKey]);
    for (const frame of game.frames) {
      if (!hasFieldPlay(frame) || frame.result !== 'GO') continue;
      const script = fittedScript(game.gameId, frame, 'R', fence, {
        battingHome: frame.battingTeam === game.homeKey,
        throws: 'R',
      });
      const batter = script.actors.find((actor) => actor.id === 'batter')!;
      const reach = batter.moves.find(
        (move) => Math.hypot(move.to.x - BASES[1].x, move.to.y - BASES[1].y) < 0.5,
      );
      if (reach) arrivals.push(reach.t1);
    }
  }
  assert.ok(arrivals.length > 20);
  const fastest = Math.min(...arrivals);
  assert.ok(fastest >= 3.9 && fastest <= 4.7, `home to first in ${fastest.toFixed(2)} s`);
});
