import type { LiveFrame } from '../liveTimeline';
import { ballAt, figureAt, type FigureFrame, type SceneEnv } from './broadcastScene';
import { cameraBasis, fitFov, NEAR, project, type CameraPose, type Viewport } from './camera';
import { coveringFigure } from './framing';
import {
  BASES,
  angleOf,
  batterSpot,
  distance,
  type FenceProfile,
  type P2,
  type P3,
} from './fieldGeometry';
import type { Highlight, PlayScript } from './playScript';

/*
 * The broadcast's second looks at a play: the slow-motion replay of its highlight from
 * another camera, and the low camera on a bang-bang play at a base.
 */

export interface ReplayPlan {
  kind: Highlight;
  /** The stretch of the play replayed (the play's own clock, seconds). */
  from: number;
  to: number;
  /** The play's seconds per second on screen (slow motion). */
  pace: number;
  /** Where the camera looks. */
  focus: P2;
  /** Where it looks next, moving over between two moments of the play (a double play's
   * second out). */
  then?: { at: P2; from: number; to: number };
  /** Which way the low camera stands from the spot (chosen once, by `chooseLens`). */
  lens?: P2;
}

/** Seconds on screen of each wipe, in and out of the replay. */
export const WIPE = 0.5;

/** Replay seconds on screen: the wipes and the slowed stretch. */
export const replayLength = (plan: ReplayPlan) => WIPE * 2 + (plan.to - plan.from) / plan.pace;

const HOME: P2 = BASES[0];
const HITS = new Set(['1B', '2B', '3B', 'HR']);
const OUTFIELD = new Set<string>(['左翼手', '中堅手', '右翼手']);
const near = (a: P2, b: P2, metres: number) => distance(a, b) <= metres;

/** What a replay needs to know of the play beyond its script. */
export type ReplayContext = Pick<
  LiveFrame,
  'result' | 'runs' | 'outs' | 'basesBefore' | 'inning' | 'home' | 'away'
>;

/**
 * The replay for a play's best moment, or null for a play with none. A home run, a play at
 * the plate and a double play always get one; a ball off the wall, a diving catch and a
 * bang-bang play at a base only when the play mattered: a run in, runners on, the side
 * retired, or late in a close game.
 */
export function replayPlan(script: PlayScript, play: ReplayContext): ReplayPlan | null {
  const { result } = play;
  const has = (kind: Highlight) => script.highlights.includes(kind);
  const mattered =
    play.runs > 0 ||
    play.outs >= 3 ||
    play.basesBefore.some(Boolean) ||
    (play.inning >= 8 && Math.abs(play.home - play.away) <= 2);
  const window = (
    kind: Highlight,
    from: number,
    to: number,
    focus: P2,
    pace = 0.45,
  ): ReplayPlan => {
    // A home run's replay starts with the pitch coming in (before the play's own clock).
    const start = kind === 'homeRun' ? from : Math.max(0, from);
    const end = Math.min(script.duration, to, start + 2.4);
    return { kind, from: start, to: Math.max(start + 0.6, end), pace, focus };
  };
  if (has('homeRun') && result === 'HR' && script.landing)
    return window('homeRun', -0.5, Math.min(script.landing.t, 0.62), script.landing.at, 0.42);
  const home = script.calls.find((call) => near(call.at, HOME, 3));
  if (has('homeThrow') && home) return window('homeThrow', home.t - 1.7, home.t + 0.6, HOME);
  if (has('wall') && script.landing && mattered)
    return window('wall', script.landing.t - 0.8, script.landing.t + 1.1, script.landing.at);
  // A dive earns a replay when an outfielder took a hit away with it.
  if (has('dive') && !HITS.has(result) && result !== 'E' && mattered) {
    for (const actor of script.actors.filter((candidate) => OUTFIELD.has(candidate.slot ?? '')))
      for (const move of actor.moves)
        if (move.action === 'dive') return window('dive', move.t0 - 0.8, move.t1 + 0.5, move.to);
  }
  if (has('doublePlay')) {
    const outs = script.calls.filter((call) => call.kind === 'out').sort((a, b) => a.t - b.t);
    if (outs.length >= 2) {
      const [first, second] = [outs[0]!, outs[1]!];
      const plan = window('doublePlay', first.t - 0.9, second.t + 0.4, first.at);
      return { ...plan, then: { at: second.at, from: first.t + 0.1, to: second.t - 0.15 } };
    }
  }
  if (has('slide')) {
    const close = script.calls.find((call) => call.close);
    if (close && (mattered || close.kind === 'out'))
      return window('slide', close.t - 1.2, close.t + 0.5, close.at);
  }
  return null;
}

const unit2 = (p: P2): P2 => {
  const size = Math.hypot(p.x, p.y) || 1;
  return { x: p.x / size, y: p.y / size };
};
const turn = (p: P2, angle: number): P2 => ({
  x: p.x * Math.cos(angle) - p.y * Math.sin(angle),
  y: p.x * Math.sin(angle) + p.y * Math.cos(angle),
});

/**
 * Where the ball comes into a spot from: the start of the last throw (or hit) that ends
 * there by `by`, or null when none does (a tag with the ball already there).
 */
export function incomingTo(script: PlayScript, at: P2, by: number): P2 | null {
  let found: P2 | null = null;
  let latest = -Infinity;
  for (const segment of script.ball) {
    if (segment.kind !== 'fly' && segment.kind !== 'roll') continue;
    if (segment.t1 > by + 0.35 || segment.t1 <= latest) continue;
    if (distance({ x: segment.to.x, y: segment.to.y }, at) > 4) continue;
    latest = segment.t1;
    found = { x: segment.from.x, y: segment.from.y };
  }
  return found && distance(found, at) > 3 ? found : null;
}

/** The base a runner comes into a bag from (null off the bags). */
function previousBase(at: P2): P2 | null {
  const index = BASES.findIndex((base) => near(base, at, 2.5));
  if (index < 0) return null;
  return BASES[(index + 3) % 4]!;
}

/**
 * Which way a low camera on a spot looks from: facing where the ball comes from, so the
 * throw flies in toward the lens; turned off the runner's line, so the runner and the one
 * waiting for them do not stand in a row.
 */
function facingFrom(at: P2, source: P2, runnerFrom: P2 | null): P2 {
  let from = unit2({ x: at.x - source.x, y: at.y - source.y });
  if (runnerFrom) {
    const path = unit2({ x: runnerFrom.x - at.x, y: runnerFrom.y - at.y });
    const along = (p: P2) => Math.abs(p.x * path.x + p.y * path.y);
    if (along(from) > 0.72) {
      const left = turn(from, 0.65);
      const right = turn(from, -0.65);
      from = along(left) < along(right) ? left : right;
    }
  }
  return from;
}

const LENS_TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2];
const SCORE_VIEW = { width: 960, height: 540 };

/**
 * The way a low camera on a spot stands from it, for a stretch of the play: of the
 * directions round the one facing the ball's way in, the one where the ones at the spot
 * cover each other least, the ball stays in the picture as it comes, and the lens has
 * turned least. Chosen once for the shot, so the camera does not swing about.
 */
export function chooseLens(
  script: PlayScript,
  spot: P2,
  window: { from: number; to: number },
  env: SceneEnv,
  fence?: FenceProfile,
): P2 {
  const source = incomingTo(script, spot, window.to);
  const runnerFrom = previousBase(spot);
  const base = source
    ? facingFrom(spot, source, runnerFrom)
    : near(spot, HOME, 1)
      ? { x: 0, y: -1 }
      : turn(unit2({ x: spot.x, y: spot.y - 18.44 }), spot.x < -1 ? 0.7 : -0.7);
  // The play round the spot, once: who is near it, and the ball.
  const samples: Array<{ figures: FigureFrame[]; ball: P3 }> = [];
  for (let t = window.from; t <= window.to + 1e-9; t += 0.1) {
    const ball = ballAt(script.ball, Math.max(0, t)).at;
    const ground = { x: ball.x, y: ball.y };
    const figures = script.actors
      .map((actor) => figureAt(actor, Math.max(0, t), { ...env, ballGround: ground }))
      .filter((figure) => figure.alpha > 0.5 && distance(figure.at, spot) < 5);
    samples.push({ figures, ball });
  }
  let best = base;
  let bestScore = Infinity;
  for (const angle of LENS_TURNS) {
    const from = turn(base, angle);
    const length = insidePark(spot, from, 12, fence);
    const pose: CameraPose = {
      position: { x: spot.x + from.x * length, y: spot.y + from.y * length, z: 2.4 },
      target: { x: spot.x, y: spot.y, z: 0.9 },
      fov: 26,
    };
    const basis = cameraBasis(pose, SCORE_VIEW);
    let score = Math.abs(angle) * 1.5 + (12 - length) * 0.3;
    for (const { figures, ball } of samples) {
      for (const figure of figures) if (coveringFigure(basis, figure, figures)) score += 1;
      const seen = project(basis, ball);
      if (
        distance({ x: ball.x, y: ball.y }, spot) < 20 &&
        (seen.depth <= NEAR ||
          seen.x < 0 ||
          seen.x > SCORE_VIEW.width ||
          seen.y < 0 ||
          seen.y > SCORE_VIEW.height)
      )
        score += 1;
    }
    if (score < bestScore - 1e-9) {
      bestScore = score;
      best = from;
    }
  }
  return best;
}

/** Pull a camera in from beyond the fence (it would see the back of the wall). */
function insidePark(at: P2, from: P2, length: number, fence?: FenceProfile): number {
  if (!fence) return length;
  let out = length;
  for (; out > 6; out -= 1) {
    const spot = { x: at.x + from.x * out, y: at.y + from.y * out };
    if (spot.y < 0 || Math.hypot(spot.x, spot.y) < fence.at(angleOf(spot)) - 3) break;
  }
  return out;
}

/** The low camera on a base for a bang-bang play there: facing the throw coming in (when
 * there is one); otherwise off to the side, from foul ground at first and third, from
 * behind second, from the first-base side at home. */
export function baseCamera(base: P2, lens: P2 | null = null, fence?: FenceProfile): CameraPose {
  if (lens) {
    const from = lens;
    const length = insidePark(base, from, 12, fence);
    return {
      position: { x: base.x + from.x * length, y: base.y + from.y * length, z: 2.4 },
      target: { x: base.x - from.x * 1.5, y: base.y - from.y * 1.5, z: 0.8 },
      fov: 24 * (12 / length) ** 0.5,
    };
  }
  const out =
    base === HOME || near(base, HOME, 1)
      ? { x: 0, y: -1 }
      : unit2({ x: base.x, y: base.y - 18.44 });
  const side = base.x < -1 ? 1 : -1;
  const from = turn(out, side * 0.7);
  return {
    position: { x: base.x + from.x * 12, y: base.y + from.y * 12, z: 2.6 },
    target: { x: base.x, y: base.y, z: 0.8 },
    fov: 21,
  };
}

/** Where the replay looks at a moment of the play: between a double play's two outs it
 * rides along with the throw. */
function focusAt(plan: ReplayPlan, script: PlayScript, t: number): P2 {
  if (!plan.then) return plan.focus;
  const k = Math.min(
    1,
    Math.max(0, (t - plan.then.from) / Math.max(0.1, plan.then.to - plan.then.from)),
  );
  const ease = k * k * (3 - 2 * k);
  const along = {
    x: plan.focus.x + (plan.then.at.x - plan.focus.x) * ease,
    y: plan.focus.y + (plan.then.at.y - plan.focus.y) * ease,
  };
  const ball = ballAt(script.ball, t).at;
  // Half-way to the ball: the throw is followed, the ones throwing and catching it kept.
  const ride = Math.sin(Math.PI * k) * 0.55;
  return { x: along.x + (ball.x - along.x) * ride, y: along.y + (ball.y - along.y) * ride };
}

/**
 * A replay low on a spot the ball is thrown or hit into (a dive, a play at the plate, a
 * slide): facing where it comes from, so it flies in toward the lens, with the ones at the
 * spot big in the frame and the ball taken in as it comes near.
 */
function facingCamera(
  plan: ReplayPlan,
  script: PlayScript,
  source: P2,
  t: number,
  env: SceneEnv,
  viewport: Viewport,
  fence?: FenceProfile,
): CameraPose {
  const focus = plan.focus;
  const from =
    plan.lens ?? facingFrom(focus, source, plan.kind === 'dive' ? null : previousBase(focus));
  const length = insidePark(focus, from, near(focus, HOME, 3) ? 11 : 13, fence);
  const position: P3 = { x: focus.x + from.x * length, y: focus.y + from.y * length, z: 2.2 };
  // The lens holds steady: the frame is fitted over a moment either side.
  let fov = 0;
  let tx = 0;
  let ty = 0;
  let tz = 0;
  const offsets = [-0.3, 0, 0.3];
  for (const offset of offsets) {
    const time = Math.max(plan.from, Math.min(plan.to, t + offset));
    const ball = ballAt(script.ball, Math.max(0, time)).at;
    const ground = { x: ball.x, y: ball.y };
    const points: P3[] = [
      { ...focus, z: 0 },
      { ...focus, z: 2.1 },
    ];
    for (const actor of script.actors) {
      const figure = figureAt(actor, time, { ...env, ballGround: ground });
      if (distance(figure.at, focus) < 7)
        points.push({ ...figure.at, z: 0 }, { ...figure.at, z: 2.1 });
    }
    // The ball once it is near enough to see (a catcher's throw to second from its
    // release: the replay starts with it on its way).
    const coming = distance(ground, focus) < 34 && ball.z < 9;
    if (coming) points.push(ball);
    const pull = coming ? Math.min(1, distance(ground, focus) / 34) * 0.3 : 0;
    const target: P3 = {
      x: focus.x - from.x * 1.5 + (ball.x - focus.x) * pull,
      y: focus.y - from.y * 1.5 + (ball.y - focus.y) * pull,
      z: 0.9 + Math.min(4, ball.z) * pull,
    };
    tx += target.x;
    ty += target.y;
    tz += target.z;
    fov += fitFov({ position, target }, viewport, points, 0.74);
  }
  const n = offsets.length;
  return {
    position,
    target: { x: tx / n, y: ty / n, z: tz / n },
    fov: Math.max(16, Math.min(44, fov / n)),
  };
}

/** The replay's camera at a moment of the replayed stretch. */
export function replayCamera(
  plan: ReplayPlan,
  script: PlayScript,
  t: number,
  env: SceneEnv,
  viewport: Viewport,
  fence?: FenceProfile,
): CameraPose {
  const ball = ballAt(script.ball, Math.max(0, t));
  if (plan.kind === 'homeRun') {
    // Low on the side the batter faces: the swing, then the lens swings after the ball.
    const from = env.batterSide === 'R' ? 1 : -1;
    const batter = batterSpot(env.batterSide);
    const position: P3 = { x: batter.x + from * 8.5, y: -3.2, z: 1.3 };
    const follow = Math.min(1, Math.max(0, (t - 0.08) / 0.55));
    const ease = follow * follow * (3 - 2 * follow) * 0.6;
    const start: P3 = { x: batter.x + from * 0.3, y: batter.y + 0.2, z: 1.05 };
    const target: P3 = {
      x: start.x + (ball.at.x - start.x) * ease,
      y: start.y + (ball.at.y - start.y) * ease,
      z: start.z + (ball.at.z - start.z) * ease,
    };
    // Tilt up after it, but not so far that the stands leave the picture.
    const reach = Math.hypot(target.x - position.x, target.y - position.y);
    target.z = Math.min(target.z, position.z + reach * 0.3);
    return { position, target, fov: 26 + 8 * ease };
  }
  if (plan.kind === 'wall') return wallCamera(plan, script, t, env, viewport);
  if (plan.kind === 'dive' || plan.kind === 'homeThrow' || plan.kind === 'slide') {
    const source = incomingTo(script, plan.focus, plan.to);
    if (source) return facingCamera(plan, script, source, t, env, viewport, fence);
  }
  // Elsewhere: low and close on the spot, from the infield's side, following the ball a
  // little.
  const focus = focusAt(plan, script, t);
  const toward = unit2(near(focus, HOME, 3) ? { x: -0.6, y: 1 } : { x: -focus.x, y: -focus.y });
  const across = turn(toward, plan.kind === 'doublePlay' ? -0.9 : 0.45);
  const distanceOut = near(focus, HOME, 3) ? 11 : 15;
  const position: P3 = {
    x: focus.x + across.x * distanceOut,
    y: focus.y + across.y * distanceOut,
    z: 2.6,
  };
  const ground = { x: ball.at.x, y: ball.at.y };
  const pull = Math.min(1, distance(ground, focus) / 25) * 0.35;
  const target: P3 = {
    x: focus.x + (ball.at.x - focus.x) * pull,
    y: focus.y + (ball.at.y - focus.y) * pull,
    z: 0.9 + Math.min(4, ball.at.z) * pull,
  };
  // Keep whoever is near the spot in the frame, and the ball (and who has it) once near.
  const points: P3[] = [
    { ...focus, z: 0 },
    { ...focus, z: 2.1 },
  ];
  const holder = ball.holder;
  // A double play's throw between its outs: the pivot and the one at the next bag too.
  const ends =
    plan.then && t > plan.then.from && t < plan.then.to ? [plan.focus, plan.then.at] : [];
  for (const actor of script.actors) {
    const figure = figureAt(actor, t, { ...env, ballGround: ground });
    if (
      distance(figure.at, focus) < 6 ||
      (actor.id === holder && distance(figure.at, focus) < 30) ||
      (actor.role === 'fielder' && ends.some((end) => distance(figure.at, end) < 3))
    )
      points.push({ ...figure.at, z: 0 }, { ...figure.at, z: 2.1 });
  }
  if (!holder && distance(ground, focus) < 30)
    points.push({ ...ball.at, z: Math.min(ball.at.z, 6) });
  return {
    position,
    target,
    fov: Math.max(16, Math.min(44, fitFov({ position, target }, viewport, points, 0.72))),
  };
}

/**
 * Off the wall: a camera out on the grass short of where the ball comes down and off to the
 * side, so the ball drops in ahead of it and the fielder chasing it runs across the frame;
 * the lens pans after the two of them as the ball runs on to the wall.
 */
function wallCamera(
  plan: ReplayPlan,
  script: PlayScript,
  t: number,
  env: SceneEnv,
  viewport: Viewport,
): CameraPose {
  const settled = { ...env, ballGround: plan.focus };
  let chaser = script.actors[0];
  for (const actor of script.actors)
    if (
      actor.role === 'fielder' &&
      distance(figureAt(actor, plan.to, settled).at, plan.focus) <
        distance(figureAt(chaser!, plan.to, settled).at, plan.focus)
    )
      chaser = actor;
  const out = unit2(plan.focus);
  // Off toward the middle of the field (a ball down the line has the line on its other side).
  const middle = plan.focus.x < 0 ? -1 : 1;
  const side = turn(out, (middle * Math.PI) / 2);
  const back = Math.min(36, Math.hypot(plan.focus.x, plan.focus.y) * 0.45);
  const position: P3 = {
    x: plan.focus.x - out.x * back + side.x * 9,
    y: plan.focus.y - out.y * back + side.y * 9,
    z: 4,
  };
  let fov = 0;
  let tx = 0;
  let ty = 0;
  let tz = 0;
  const offsets = [-0.3, 0, 0.3];
  for (const offset of offsets) {
    const time = Math.max(plan.from, Math.min(plan.to + 0.6, t + offset));
    const ball = ballAt(script.ball, time).at;
    const ground = { x: ball.x, y: ball.y };
    const runner = chaser ? figureAt(chaser, time, { ...env, ballGround: ground }).at : plan.focus;
    const points: P3[] = [
      { ...runner, z: 0 },
      { ...runner, z: 2.1 },
      { ...ground, z: 0 },
      { ...ball, z: Math.min(ball.z, 14) },
    ];
    const target: P3 = {
      x: (runner.x + ball.x * 2) / 3,
      y: (runner.y + ball.y * 2) / 3,
      z: 1 + Math.min(ball.z, 10) * 0.4,
    };
    tx += target.x;
    ty += target.y;
    tz += target.z;
    fov += fitFov({ position, target }, viewport, points, 0.72);
  }
  const n = offsets.length;
  return {
    position,
    target: { x: tx / n, y: ty / n, z: tz / n },
    fov: Math.max(10, Math.min(46, fov / n)),
  };
}

const HIGH: P3 = { x: 0, y: -46, z: 27 };
/** Seconds on screen the home-run camera stays on the stands after the ball lands. */
const STANDS = 1.7;

/**
 * A home run live: the high camera after the ball to where it lands, the stands beyond it
 * as the fireworks go up, then the batter's trot round the bases.
 */
export function homeRunCamera(
  script: PlayScript,
  t: number,
  env: SceneEnv,
  viewport: Viewport,
  reach: number,
  shownSinceLanding: number,
): { camera: CameraPose; stage: 'ball' | 'stands' | 'trot' } {
  const landing = script.landing!;
  const landAt: P3 = { ...landing.at, z: 0 };
  if (shownSinceLanding < 0.35) {
    const ball = ballAt(script.ball, t);
    const target: P3 = {
      x: ball.at.x + (landAt.x - ball.at.x) * 0.3,
      y: ball.at.y + (landAt.y - ball.at.y) * 0.3,
      z: ball.at.z * 0.5,
    };
    const points: P3[] = [
      ball.at,
      { ...ball.at, z: ball.at.z + 4 },
      { ...ball.at, z: Math.max(0, ball.at.z - 4) },
      landAt,
      { ...landAt, z: 6 },
    ];
    // The outfielder going back for it.
    let chaser: P2 | null = null;
    for (const actor of script.actors) {
      if (actor.role !== 'fielder') continue;
      const at = figureAt(actor, t, { ...env, ballGround: landing.at }).at;
      if (!chaser || distance(at, landing.at) < distance(chaser, landing.at)) chaser = at;
    }
    if (chaser && distance(chaser, landing.at) < 30)
      points.push({ ...chaser, z: 0 }, { ...chaser, z: 2 });
    const fov = fitFov({ position: HIGH, target }, viewport, points, 0.8);
    return {
      camera: { position: HIGH, target, fov: Math.max(10, Math.min(40, fov)) },
      stage: 'ball',
    };
  }
  // Over the fence and into the seats: long enough to hide the trot's skipped stretch.
  if (shownSinceLanding < STANDS) {
    const angle = Math.atan2(landing.at.x, landing.at.y);
    const out = reach + 20;
    const target: P3 = { x: Math.sin(angle) * out, y: Math.cos(angle) * out, z: 22 };
    return {
      camera: { position: HIGH, target, fov: 26 + shownSinceLanding * 1.8 },
      stage: 'stands',
    };
  }
  // The trot: the batter big in the frame, from a lower camera behind the plate; once home,
  // the field again.
  const runner = script.actors.find((actor) => actor.role === 'batter');
  if (!runner || (runner.exit !== undefined && t > runner.exit - 0.2))
    return { camera: { position: HIGH, target: { x: 0, y: 34, z: 0 }, fov: 40 }, stage: 'ball' };
  const at = runner ? figureAt(runner, t, { ...env, ballGround: null }).at : { x: 0, y: 0 };
  const position: P3 = { x: at.x * 0.35, y: -34, z: 13 };
  const target: P3 = { x: at.x, y: at.y, z: 1.0 };
  const fov = fitFov(
    { position, target },
    viewport,
    [
      { ...at, z: -0.6 },
      { ...at, z: 2.6 },
    ],
    0.5,
  );
  return { camera: { position, target, fov: Math.max(4, Math.min(18, fov)) }, stage: 'trot' };
}
