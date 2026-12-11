import type { LiveFrame } from '../liveTimeline';
import { ballAt, figureAt, type SceneEnv } from './broadcastScene';
import { fitFov, type CameraPose, type Viewport } from './camera';
import { BASES, distance, type P2, type P3 } from './fieldGeometry';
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

/** The low camera on a base for a bang-bang play there: off to the side, from foul ground
 * at first and third, from behind second, from the first-base side at home. */
export function baseCamera(base: P2): CameraPose {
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
  const ride = Math.sin(Math.PI * k);
  return { x: along.x + (ball.x - along.x) * ride, y: along.y + (ball.y - along.y) * ride };
}

/** The replay's camera at a moment of the replayed stretch. */
export function replayCamera(
  plan: ReplayPlan,
  script: PlayScript,
  t: number,
  env: SceneEnv,
  viewport: Viewport,
): CameraPose {
  const ball = ballAt(script.ball, Math.max(0, t));
  if (plan.kind === 'homeRun') {
    // Low on the side the batter faces: the swing, then the lens swings after the ball.
    const from = env.batterSide === 'R' ? 1 : -1;
    const batter = { x: env.batterSide === 'R' ? -0.95 : 0.95, y: 0.25 };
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
  // Keep whoever is near the spot in the frame.
  const points: P3[] = [
    { ...focus, z: 0 },
    { ...focus, z: 2.1 },
  ];
  for (const actor of script.actors) {
    const figure = figureAt(actor, t, { ...env, ballGround: ground });
    if (distance(figure.at, focus) < 6)
      points.push({ ...figure.at, z: 0 }, { ...figure.at, z: 2.1 });
  }
  return {
    position,
    target,
    fov: Math.max(16, Math.min(36, fitFov({ position, target }, viewport, points, 0.72))),
  };
}

/** Off the wall: a camera running with the fielder who chases it down, looking past them
 * at the ball. */
function wallCamera(
  plan: ReplayPlan,
  script: PlayScript,
  t: number,
  env: SceneEnv,
  viewport: Viewport,
): CameraPose {
  const ball = ballAt(script.ball, t).at;
  const ground = { x: ball.x, y: ball.y };
  const settled = { ...env, ballGround: plan.focus };
  let chaser = script.actors[0];
  for (const actor of script.actors)
    if (
      distance(figureAt(actor, plan.to, settled).at, plan.focus) <
      distance(figureAt(chaser!, plan.to, settled).at, plan.focus)
    )
      chaser = actor;
  const runner = chaser ? figureAt(chaser, t, { ...env, ballGround: ground }).at : plan.focus;
  const out = unit2(plan.focus);
  const side = turn(out, Math.PI / 2);
  const position: P3 = {
    x: runner.x - out.x * 12 + side.x * 4,
    y: runner.y - out.y * 12 + side.y * 4,
    z: 2.4,
  };
  // Look out past the fielder toward the ball, never back over the camera's shoulder.
  const ahead = (p: P2) => (p.x - position.x) * out.x + (p.y - position.y) * out.y;
  const middle = { x: (runner.x + ground.x) / 2, y: (runner.y + ground.y) / 2 };
  const short = Math.max(0, 10 - ahead(middle));
  const target: P3 = {
    x: middle.x + out.x * short,
    y: middle.y + out.y * short,
    z: 1.2 + Math.min(5, ball.z) * 0.3,
  };
  const points: P3[] = [
    { ...runner, z: 0 },
    { ...runner, z: 2.1 },
  ];
  if (ahead(ground) > 5) points.push({ ...ground, z: Math.min(8, ball.z) }, { ...ground, z: 0 });
  return {
    position,
    target,
    fov: Math.max(14, Math.min(36, fitFov({ position, target }, viewport, points, 0.72))),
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
