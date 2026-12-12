import { figureAt, type SceneEnv } from './broadcastScene';
import { bodyOf } from './figures';
import type { P2, P3 } from './fieldGeometry';
import { gloveSide } from './playFrame';
import type { Actor, BallSegment, Move, PlayScript } from './playScript';
import { THROW_RELEASE } from './poses';

/*
 * The ball meets the hands: a play's script fitted to the bodies that act it out. The
 * script (playScript.ts) knows where the ball goes and when, but not where a hand is in a
 * pose; here each throw's arm is timed to come through as the ball leaves, each throw leaves
 * from the throwing hand, each ball caught or picked up ends in the glove that takes it, and
 * the batted ball leaves from the bat's barrel (the batter's own size and swing).
 * Only the ends of the ball's flights move (a metre or so); every time stays as it was.
 */

const EPSILON = 1e-3;

function copyScript(script: PlayScript): PlayScript {
  return {
    ...script,
    actors: script.actors.map((actor) => ({ ...actor, moves: actor.moves.map((m) => ({ ...m })) })),
    ball: script.ball.map((segment) => ({ ...segment })),
  };
}

/** A throw's usual length (seconds): wind back, come through, follow through. */
const THROW_SPAN = 0.45;
const still = (move: Move | undefined) =>
  move !== undefined && move.from.x === move.to.x && move.from.y === move.to.y;

/**
 * Shift a throw so its release comes at `release`, inside the moves either side of it. A
 * pose held either side (the catch, a dive's landing) gives way to it, down to a moment of
 * its own; a move on the ground does not.
 */
function timeThrow(actor: Actor, move: Move, release: number) {
  const index = actor.moves.indexOf(move);
  const before = actor.moves[index - 1];
  const after = actor.moves[index + 1];
  const low = before ? (still(before) ? before.t0 + 0.15 : before.t1) : 0;
  const high = after ? (still(after) ? after.t1 - 0.15 : after.t0) : Number.POSITIVE_INFINITY;
  let span = Math.max(move.t1 - move.t0, THROW_SPAN);
  // Shorten it if it does not fit either side of the release.
  span = Math.min(span, (release - low) / THROW_RELEASE, (high - release) / (1 - THROW_RELEASE));
  if (span < 0.25) return;
  move.t0 = release - THROW_RELEASE * span;
  move.t1 = move.t0 + span;
  if (before && before.t1 > move.t0) before.t1 = move.t0;
  if (after && after.t0 < move.t1) after.t0 = move.t1;
}

function handAt(script: PlayScript, id: string, t: number, env: SceneEnv, hand: 'L' | 'R'): P3 {
  const actor = script.actors.find((candidate) => candidate.id === id);
  if (!actor) return { x: 0, y: 0, z: 0 };
  const figure = figureAt(actor, t, env);
  const skeleton = bodyOf(figure);
  return hand === 'L' ? skeleton.handL : skeleton.handR;
}

const near = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05;

/** Move where a flight (and the rest on the ground before a pick-up) ends. */
function endAt(ball: BallSegment[], index: number, point: P3) {
  const segment = ball[index];
  if (!segment) return;
  if (segment.kind === 'fly') {
    segment.to = point;
    return;
  }
  if (segment.kind !== 'roll') return;
  const resting = near(segment.from, segment.to);
  const before = ball[index - 1];
  const ground = { x: point.x, y: point.y };
  if (resting) {
    segment.from = { ...segment.from, ...ground };
    segment.to = ground;
    // The roll (or hop) that brought it there ends there too.
    if (
      before &&
      (before.kind === 'roll' || before.kind === 'fly') &&
      before.t1 >= segment.t0 - EPSILON
    )
      endAt(ball, index - 1, { ...point, z: before.kind === 'fly' ? before.to.z : point.z });
    return;
  }
  segment.to = ground;
}

/** Where on the bat (from the knob, as a share of its length) the ball can be met. */
const BARREL: readonly [number, number] = [0.62, 0.92];

/** The point of the batter's barrel nearest `point`, at contact. */
function barrelAt(script: PlayScript, env: SceneEnv, point: P3): P3 | null {
  const batter = script.actors.find((actor) => actor.role === 'batter');
  if (!batter) return null;
  const bat = bodyOf(figureAt(batter, 0, env)).bat;
  if (!bat) return null;
  const along = { x: bat.tip.x - bat.knob.x, y: bat.tip.y - bat.knob.y, z: bat.tip.z - bat.knob.z };
  const length = along.x ** 2 + along.y ** 2 + along.z ** 2;
  const k =
    ((point.x - bat.knob.x) * along.x +
      (point.y - bat.knob.y) * along.y +
      (point.z - bat.knob.z) * along.z) /
    Math.max(1e-6, length);
  const on = Math.min(BARREL[1], Math.max(BARREL[0], k));
  return {
    x: bat.knob.x + along.x * on,
    y: bat.knob.y + along.y * on,
    z: bat.knob.z + along.z * on,
  };
}

/** The script with the ball fitted to the hands (pure: a new script). */
export function fitContacts(script: PlayScript, env: SceneEnv): PlayScript {
  const fitted = copyScript(script);
  const look: SceneEnv = { ...env, ball: script.ball };

  // Off the bat: the batted ball starts on the barrel as the swing meets it.
  const first = fitted.ball[0];
  if (env.batted && !env.bunt && first && first.t0 <= 0.01) {
    if (first.kind === 'fly' || first.kind === 'roll') {
      const barrel = barrelAt(fitted, look, first.from);
      if (barrel) first.from = barrel;
    }
  }
  const actorOf = (id: string) => fitted.actors.find((actor) => actor.id === id);
  const glove = (id: string) => gloveSide(actorOf(id), env.throws);
  const throwing = (id: string) => (glove(id) === 'L' ? 'R' : 'L');

  // Each throw's arm on time with its ball.
  for (let index = 1; index < fitted.ball.length; index++) {
    const held = fitted.ball[index - 1]!;
    const flight = fitted.ball[index]!;
    if (held.kind !== 'held' || flight.kind !== 'fly') continue;
    const actor = fitted.actors.find((candidate) => candidate.id === held.by);
    // The throw that goes with this ball: begun once they had it.
    const arm = actor?.moves
      .filter(
        (move) => move.action === 'throw' && move.t0 <= flight.t0 + 0.6 && move.t1 >= held.t0 - 0.3,
      )
      .at(-1);
    if (actor && arm) timeThrow(actor, arm, flight.t0);
  }

  // Out of the hand, into the glove.
  for (let index = 1; index < fitted.ball.length; index++) {
    const before = fitted.ball[index - 1]!;
    const segment = fitted.ball[index]!;
    if (before.kind === 'held' && segment.kind === 'fly')
      segment.from = handAt(fitted, before.by, segment.t0, look, throwing(before.by));
    if (segment.kind === 'held' && (before.kind === 'fly' || before.kind === 'roll'))
      endAt(
        fitted.ball,
        index - 1,
        handAt(fitted, segment.by, segment.t0, look, glove(segment.by)),
      );
  }
  return fitted;
}
