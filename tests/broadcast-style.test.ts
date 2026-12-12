import assert from 'node:assert/strict';
import test from 'node:test';

import { configureRandom, initTeams, resetRandom, type Player } from '../src/engine';
import { withRandomSource } from '../src/engine/random';
import { buildSkeleton } from '../src/components/live/broadcast/figures';
import { RUNNER_SPEED, TROT_SPEED } from '../src/components/live/broadcast/playScript';
import {
  DELIVERY_PLAIN,
  RELEASE_PHASE,
  SWING_PLAIN,
  deliveryPose,
  swingPose,
  type Pose,
} from '../src/components/live/broadcast/poses';
import { lookOf, styleFor, type ArmSlot } from '../src/components/live/broadcast/style';

/*
 * Every player's own form (style.ts): drawn from the player's id and ratings alone, never
 * from the game's dice; the same player always moves the same way; the league's forms
 * spread about as a real league's do; and every form is one the body can make.
 */

function league(): Player[] {
  let state = 11;
  configureRandom(
    () => (state = (state * 16807) % 2147483647) / 2147483647,
    () => Date.UTC(2026, 0, 1),
  );
  try {
    return Object.values(initTeams()).flatMap((team) => [...team.pitchers, ...team.fielders]);
  } finally {
    resetRandom();
  }
}

const PLAYERS = league();
const PITCHERS = PLAYERS.filter((player) => player.p.vel !== undefined);
const formOf = (player: Player) => styleFor(player.id, lookOf(player));

test('a form comes from the player alone, never from the game dice', () => {
  const first = PLAYERS.slice(0, 40).map((player) => JSON.stringify(formOf(player)));
  // New keys (nothing memoized): any draw from the game's own stream would throw.
  const fresh = withRandomSource(
    () => {
      throw new Error('a form drew from the game dice');
    },
    () => PLAYERS.slice(0, 40).map((player) => styleFor(`again:${player.id}`, lookOf(player))),
  );
  assert.equal(fresh.length, 40);
  // The same player, asked again, moves the same way.
  assert.deepEqual(
    PLAYERS.slice(0, 40).map((player) => JSON.stringify(formOf(player))),
    first,
  );
});

test('what the broadcast knows of a player changes only what it rates', () => {
  for (const player of PLAYERS.slice(0, 60)) {
    const known = formOf(player);
    const unknown = styleFor(player.id);
    // Habits (not ratings) are the player's own either way.
    assert.equal(known.stance.waggleRate, unknown.stance.waggleRate);
    assert.equal(known.stance.wagglePhase, unknown.stance.wagglePhase);
    assert.equal(known.run.gait, unknown.run.gait);
    assert.equal(known.field.throwSlot, unknown.field.throwSlot);
    assert.equal(known.delivery.kickAt, unknown.delivery.kickAt);
  }
  // A player the broadcast cannot rate runs, throws and covers ground at the standard pace.
  const anyone = styleFor('away:三塁手');
  assert.equal(anyone.run.speed, RUNNER_SPEED);
  assert.equal(anyone.run.trot, TROT_SPEED);
  assert.equal(anyone.field.arm, 1);
  assert.equal(anyone.field.range, 1);
});

test('the league throws from every arm slot, three-quarter most, submarine seldom', () => {
  const count: Record<ArmSlot, number> = { over: 0, three: 0, side: 0, under: 0 };
  for (const pitcher of PITCHERS) count[formOf(pitcher).kind.arm] += 1;
  const share = (slot: ArmSlot) => count[slot] / PITCHERS.length;
  assert.ok(share('three') > share('over') && share('over') > share('side'), JSON.stringify(count));
  assert.ok(share('side') > share('under'), JSON.stringify(count));
  assert.ok(count.under >= 1 && share('under') < 0.05, JSON.stringify(count));
});

test('batters lift the leg every way, and slugger and contact habits lean their way', () => {
  const kicks = new Map<string, number>();
  for (const player of PLAYERS) {
    const kick = formOf(player).kind.legKick;
    kicks.set(kick, (kicks.get(kick) ?? 0) + 1);
  }
  for (const kind of ['high', 'lift', 'toe', 'slide']) assert.ok(kicks.get(kind)! > 20, kind);
  // A big leg kick is more common among the league's top power than its bottom.
  const hitters = PLAYERS.filter((player) => player.p.vel === undefined).sort(
    (a, b) => (b.p.pw ?? 0) - (a.p.pw ?? 0),
  );
  const third = Math.floor(hitters.length / 3);
  const high = (players: Player[]) =>
    players.filter((player) => formOf(player).kind.legKick === 'high').length;
  assert.ok(high(hitters.slice(0, third)) > high(hitters.slice(-third)));
});

test('the fast get down the line faster: home to first about 3.8-4.9 s', () => {
  const rated = PLAYERS.filter((player) => player.p.sp !== undefined);
  const pairs = rated.map((player) => [player.p.sp ?? 0, formOf(player).run.speed] as const);
  // Speed follows the rating (Pearson's r).
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const ratings = pairs.map(([rating]) => rating);
  const speeds = pairs.map(([, speed]) => speed);
  const [mr, ms] = [mean(ratings), mean(speeds)];
  const cov = mean(pairs.map(([rating, speed]) => (rating - mr) * (speed - ms)));
  const sd = (values: number[], m: number) => Math.sqrt(mean(values.map((x) => (x - m) ** 2)));
  assert.ok(cov / (sd(ratings, mr) * sd(speeds, ms)) > 0.9);
  // Out of the box (0.42 s) and up to speed (about 0.35 s lost), then 27.4 m flat out.
  const homeToFirst = (speed: number) => 0.42 + 0.35 + 27.43 / speed;
  assert.ok(homeToFirst(Math.max(...speeds)) >= 3.7, 'fastest');
  assert.ok(homeToFirst(Math.max(...speeds)) <= 4.0, 'fastest');
  assert.ok(homeToFirst(Math.min(...speeds)) >= 4.5, 'slowest');
  assert.ok(homeToFirst(Math.min(...speeds)) <= 5.0, 'slowest');
});

const AT = { x: 0, y: 0 };
const FACING = { x: 0, y: 1 };
/** How far the body falls short of where a pose puts the hands (metres). */
function shortfall(pose: Pose): number {
  const body = buildSkeleton(pose, AT, FACING);
  const miss = (hand: typeof body.handL, target: Pose['handL']) =>
    Math.hypot(hand.x - target.u, hand.y - target.v, hand.z - target.w);
  return Math.max(miss(body.handL, pose.handL), miss(body.handR, pose.handR));
}
const PHASES = Array.from({ length: 41 }, (_, index) => index / 40);
const worst = (poses: (phase: number) => Pose) =>
  Math.max(...PHASES.map((phase) => shortfall(poses(phase))));

test('every form is one the body can make', () => {
  // The standard forms' own stretch (an arm flung back as far as it goes) is the limit.
  const delivery = worst((phase) => deliveryPose(phase));
  const swing = worst((phase) => swingPose(phase));
  for (const pitcher of PITCHERS) {
    const form = formOf(pitcher);
    const reach = worst((phase) => deliveryPose(phase, form.delivery, form.quick));
    assert.ok(reach <= delivery + 0.08, `${pitcher.id} ${form.kind.arm}: ${reach.toFixed(3)}`);
  }
  for (const player of PLAYERS.slice(0, 200)) {
    const form = formOf(player);
    const reach = worst((phase) => swingPose(phase, false, form.swing));
    assert.ok(reach <= swing + 0.04, `${player.id} ${form.kind.legKick}: ${reach.toFixed(3)}`);
  }
});

test('the arm slot shows at the release: over the top high, submarine near the ground', () => {
  const hand = (slot: number) =>
    buildSkeleton(deliveryPose(RELEASE_PHASE, { ...DELIVERY_PLAIN, slot }), AT, FACING).handR;
  const [over, three, side, under] = [0, 1, 2, 3].map(hand);
  assert.ok(over!.z > three!.z && three!.z > side!.z && side!.z > under!.z);
  assert.ok(over!.z > 1.75 && under!.z < 0.8, `${over!.z} ${under!.z}`);
  // Over the top, the arm comes straight up from the shoulder.
  assert.ok(Math.abs(over!.x) < 0.05, `${over!.x}`);
  // A sidearm and a submarine come from out wide.
  assert.ok(side!.x > three!.x + 0.2 && under!.x > three!.x + 0.2);
});

/** The largest difference between two poses' numbers. */
function apart(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (a && b && typeof a === 'object' && typeof b === 'object')
    return Math.max(
      0,
      ...Object.keys(a).map((key) =>
        apart((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
      ),
    );
  return a === b ? 0 : Infinity;
}

test('the standard forms are the standard keyframes', () => {
  // A form with the standard numbers (not the standard object itself) is worked out from
  // them, and comes out the same.
  for (const phase of PHASES) {
    assert.ok(apart(swingPose(phase, false, { ...SWING_PLAIN }), swingPose(phase)) < 1e-9);
    assert.ok(apart(deliveryPose(phase, { ...DELIVERY_PLAIN }), deliveryPose(phase)) < 1e-9);
  }
});
