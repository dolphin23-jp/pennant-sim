import { hashSeed } from '../../../engine/random';
import { mixRgb, shade, type Rgb } from './colors';
import { CONTACT, MOUND, OUTFIELD_SLOTS, type P2, type P3 } from './fieldGeometry';
import { UMPIRE_KIT, skinTone, teamKit, type Kit } from './figures';
import type { Action, Actor, BallSegment, Ease, Move } from './playScript';
import {
  BUNT,
  CATCH,
  CATCH_HIGH,
  CROUCH,
  LEAD,
  READY,
  READY_OUTFIELD,
  STAND,
  STRETCH,
  TAG,
  WATCH,
  bobblePose,
  callOutPose,
  callSafePose,
  celebratePose,
  divePose,
  fieldPose,
  getUpPose,
  homeRunSignPose,
  mirrorPose,
  mixPose,
  pitchPose,
  runPose,
  shufflePose,
  slidePose,
  swingPose,
  throwPose,
  wavePose,
  type Pose,
} from './poses';

/*
 * The play at a moment: where each figure stands, which way it faces and its pose, and
 * where the ball is. Pure: the same time always gives the same picture, so a replay can run
 * the play again slower.
 */

// --- Kits -----------------------------------------------------------------------------------

export interface Teams {
  home: Rgb;
  away: Rgb;
  battingHome: boolean;
  /** The pitcher's arm (the fielders all throw right-handed). */
  throws: 'R' | 'L';
  seed: string;
}

export function kitFor(actor: Pick<Actor, 'id' | 'role' | 'side' | 'slot'>, teams: Teams): Kit {
  const skin = skinTone(hashSeed(`${teams.seed}:${actor.id}`));
  if (actor.side === 'ump') {
    const home = actor.id === 'u:home';
    return {
      ...UMPIRE_KIT,
      skin,
      headwear: home ? 'catcher' : 'cap',
      gear: home ? [26, 28, 34] : null,
      glove: null,
    };
  }
  const batting = actor.side === 'bat';
  const homeSide = batting === teams.battingHome;
  const kit = teamKit(homeSide ? teams.home : teams.away, homeSide);
  const number = String(1 + (hashSeed(`${teams.seed}:no:${actor.id}`) % 66));
  if (batting) {
    const runner = actor.role === 'batter' || actor.role === 'runner';
    return { ...kit, skin, headwear: runner ? 'helmet' : 'cap', gear: null, glove: null, number };
  }
  if (actor.slot === '捕手')
    return {
      ...kit,
      skin,
      headwear: 'catcher',
      gear: mixRgb(kit.cap, [30, 32, 40], 0.55),
      glove: 'L',
      number,
    };
  const glove = actor.slot === '投手' && teams.throws === 'L' ? 'R' : 'L';
  return { ...kit, skin, headwear: 'cap', gear: null, glove, number };
}

// --- Figures ---------------------------------------------------------------------------------

export interface FigureFrame {
  id: string;
  at: P2;
  facing: P2;
  pose: Pose;
  /** 1 opaque; fading when leaving the field. */
  alpha: number;
  /** The ball is in this figure's throwing hand rather than the glove. */
  ballInHand: boolean;
  /** A fast swing: the poses a moment before, for the bat's smear. */
  smear?: Pose[];
}

export interface SceneEnv {
  /** The batter's side of the plate. */
  batterSide: 'R' | 'L';
  throws: 'R' | 'L';
  /** The ball on the ground (where to look). */
  ballGround: P2 | null;
  /** The play started with the bat (the batter's follow-through comes first). */
  batted: boolean;
  /** The batter squared to bunt. */
  bunt: boolean;
}

const unit2 = (x: number, y: number): P2 => {
  const size = Math.hypot(x, y);
  return size < 1e-6 ? { x: 0, y: 1 } : { x: x / size, y: y / size };
};
const toward2 = (from: P2, to: P2) => unit2(to.x - from.x, to.y - from.y);

function eased(ease: Ease | undefined, p: number): number {
  const t = Math.min(1, Math.max(0, p));
  switch (ease) {
    case 'in': {
      // Up to speed over the first part, then steady.
      const a = 0.3;
      const top = 1 / (1 - a / 2);
      return t < a ? (top * t * t) / (2 * a) : top * (t - a / 2);
    }
    case 'out': {
      const a = 0.3;
      const top = 1 / (1 - a / 2);
      const r = 1 - t;
      return 1 - (r < a ? (top * r * r) / (2 * a) : top * (r - a / 2));
    }
    case 'inOut':
      return t * t * (3 - 2 * t);
    default:
      return t;
  }
}

const STRIDE: Partial<Record<Action, number>> = { run: 3.6, trot: 2.7, jog: 2.2, shuffle: 1.4 };
const EFFORT: Partial<Record<Action, number>> = { run: 1, trot: 0.45, jog: 0.3 };

function moveAt(move: Move, t: number) {
  const span = Math.max(1e-6, move.t1 - move.t0);
  const progress = Math.min(1, Math.max(0, (t - move.t0) / span));
  const s = eased(move.ease, progress);
  const at = {
    x: move.from.x + (move.to.x - move.from.x) * s,
    y: move.from.y + (move.to.y - move.from.y) * s,
  };
  const length = Math.hypot(move.to.x - move.from.x, move.to.y - move.from.y);
  return { at, progress, travelled: s * length, length };
}

function facingFor(move: Move, at: P2, fallback: P2): P2 {
  if (move.face && Math.hypot(move.face.x - at.x, move.face.y - at.y) > 0.3)
    return toward2(at, move.face);
  const dx = move.to.x - move.from.x;
  const dy = move.to.y - move.from.y;
  if (Math.hypot(dx, dy) > 0.05) return unit2(dx, dy);
  return fallback;
}

/** The pose of an action at a moment of its move. */
function actionPose(action: Action, move: Move, t: number, cycle: number): Pose {
  const { progress } = moveAt(move, t);
  switch (action) {
    case 'run':
    case 'trot':
    case 'jog':
      return runPose(cycle, EFFORT[action] ?? 1);
    case 'shuffle':
      return shufflePose(cycle);
    case 'field':
      return fieldPose(progress);
    case 'bobble':
      return bobblePose(progress);
    case 'dive':
      return divePose(progress);
    case 'throw':
      return throwPose(progress);
    case 'slide':
      return slidePose(progress);
    case 'swing':
      return swingPose(0.5 + progress * 0.5);
    case 'pitch':
      return pitchPose(progress);
    case 'callOut':
      return callOutPose(progress);
    case 'callSafe':
      return callSafePose(progress);
    case 'signalHomeRun':
      return homeRunSignPose(t);
    case 'wave':
      return wavePose(t);
    case 'celebrate':
      return celebratePose(t);
    case 'catch':
      return CATCH;
    case 'catchHigh':
      return CATCH_HIGH;
    case 'tag':
      return TAG;
    case 'stretch':
      return STRETCH;
    case 'watch':
      return WATCH;
    case 'bunt':
      return BUNT;
    case 'crouch':
      return CROUCH;
    case 'lead':
      return LEAD;
    case 'ready':
      return READY;
    default:
      return STAND;
  }
}

/** The pose a move leaves behind once it is over (`since` seconds ago). */
function afterPose(move: Move, since: number): Pose | null {
  switch (move.action) {
    case 'dive': {
      const down = divePose(1);
      return since < 0.45 ? down : since < 1.25 ? getUpPose(down, (since - 0.45) / 0.8) : null;
    }
    case 'slide': {
      const down = slidePose(1);
      return since < 0.7 ? down : since < 1.5 ? getUpPose(down, (since - 0.7) / 0.8) : null;
    }
    case 'throw':
      return since < 0.35 ? mixPose(throwPose(1), STAND, since / 0.35) : null;
    case 'field':
    case 'bobble':
      return since < 0.3 ? mixPose(fieldPose(1), STAND, since / 0.3) : null;
    case 'callOut':
    case 'callSafe':
      return since < 1.1 ? actionPose(move.action, move, move.t1, 0) : null;
    case 'watch':
    case 'celebrate':
    case 'signalHomeRun':
    case 'wave':
      return since < 1.5 ? actionPose(move.action, move, move.t1 + since, 0) : null;
    case 'catch':
    case 'catchHigh':
    case 'tag':
    case 'stretch':
      return since < 0.5
        ? mixPose(actionPose(move.action, move, move.t1, 0), STAND, since / 0.5)
        : null;
    default:
      return null;
  }
}

function idlePose(actor: Actor, t: number, env: SceneEnv): Pose {
  if (actor.role === 'batter') {
    if (env.bunt) return BUNT;
    if (env.batted) return swingPose(Math.min(1, 0.5 + (t / 0.42) * 0.5));
    return swingPose(0);
  }
  switch (actor.idle) {
    case 'ready':
      if (t > 0.5) return STAND;
      return actor.slot && OUTFIELD_SLOTS.has(actor.slot) ? READY_OUTFIELD : READY;
    case 'crouch':
      return t > 0.35 ? STAND : CROUCH;
    case 'lead':
      return LEAD;
    default:
      return STAND;
  }
}

function idleFacing(actor: Actor, at: P2, env: SceneEnv): P2 {
  if (actor.role === 'batter') return { x: env.batterSide === 'R' ? 1 : -1, y: 0 };
  if (actor.role === 'runner') return toward2(at, MOUND);
  if (actor.id === 'u:home' || actor.slot === '捕手') return { x: 0, y: 1 };
  if (actor.slot === '投手') return { x: 0, y: -1 };
  if (env.ballGround) return toward2(at, env.ballGround);
  return toward2(at, { x: 0, y: 0 });
}

const angleOf2 = (p: P2) => Math.atan2(p.x, p.y);
function blendFacing(a: P2, b: P2, k: number): P2 {
  if (k >= 1) return b;
  const from = angleOf2(a);
  let delta = angleOf2(b) - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  const angle = from + delta * k;
  return { x: Math.sin(angle), y: Math.cos(angle) };
}

/** One figure of the play at time `t` (seconds of the play). */
export function figureAt(actor: Actor, t: number, env: SceneEnv): FigureFrame {
  const moves = actor.moves;
  let index = -1;
  for (let k = 0; k < moves.length; k++) if (moves[k]!.t0 <= t) index = k;
  const mirror = (pose: Pose) =>
    (actor.role === 'batter' && env.batterSide === 'L') ||
    (actor.slot === '投手' && env.throws === 'L')
      ? mirrorPose(pose)
      : pose;
  const alpha =
    actor.exit !== undefined && t > actor.exit ? Math.max(0, 1 - (t - actor.exit) / 0.5) : 1;

  if (index < 0) {
    const at = actor.start;
    return {
      id: actor.id,
      at,
      facing: idleFacing(actor, at, env),
      pose: mirror(idlePose(actor, t, env)),
      alpha,
      ballInHand: false,
    };
  }
  const move = moves[index]!;
  const state = moveAt(move, t);
  const lookAt = idleFacing(actor, state.at, env);
  const stride = STRIDE[move.action];
  // Strides counted from the start of the play, so the legs keep their rhythm across moves.
  let travelled = state.travelled;
  for (let k = 0; k < index; k++) {
    const earlier = moves[k]!;
    if (STRIDE[earlier.action])
      travelled += Math.hypot(earlier.to.x - earlier.from.x, earlier.to.y - earlier.from.y);
  }
  const offset = (hashSeed(actor.id) % 100) / 100;
  const cycle = stride
    ? state.length > 0.05
      ? travelled / stride + offset
      : (t - move.t0) * 2.2 + offset
    : 0;

  let pose: Pose;
  let facing: P2;
  if (t <= move.t1) {
    pose = actionPose(move.action, move, t, cycle % 1);
    facing = facingFor(move, state.at, lookAt);
  } else {
    const since = t - move.t1;
    const held = afterPose(move, since);
    const settled = actor.role === 'runner' || actor.role === 'batter' ? STAND : STAND;
    pose =
      held ??
      (since < 0.25
        ? mixPose(actionPose(move.action, move, move.t1, cycle % 1), settled, since / 0.25)
        : settled);
    const lastFacing = facingFor(move, move.to, lookAt);
    facing = held ? lastFacing : blendFacing(lastFacing, lookAt, Math.min(1, (since - 0.2) / 0.4));
  }
  // Ease from the previous move's pose and facing into this one.
  const into = t - move.t0;
  if (into < 0.14 && t <= move.t1) {
    const previous = index > 0 ? moves[index - 1]! : null;
    const before = previous
      ? (afterPose(previous, move.t0 - previous.t1) ??
        actionPose(previous.action, previous, Math.min(previous.t1, move.t0), cycle % 1))
      : idlePose(actor, move.t0, env);
    pose = mixPose(before, pose, into / 0.14);
    const beforeFacing = previous
      ? facingFor(previous, previous.to, lookAt)
      : idleFacing(actor, actor.start, env);
    facing = blendFacing(beforeFacing, facing, Math.min(1, into / 0.2));
  }
  const ballInHand = move.action === 'throw' && t <= move.t1 && state.progress < 0.55;
  return { id: actor.id, at: state.at, facing, pose: mirror(pose), alpha, ballInHand };
}

// --- The ball -------------------------------------------------------------------------------

export interface BallFrame {
  at: P3;
  /** In someone's hand or glove (the drawing puts it there). */
  holder: string | null;
  visible: boolean;
  /** Metres per second, for the streak. */
  speed: number;
}

const GRAVITY = 9.8;
const BALL_RADIUS = 0.037;

function segmentAt(segment: BallSegment, t: number): P3 {
  const span = Math.max(1e-6, segment.t1 - segment.t0);
  const s = Math.min(1, Math.max(0, (t - segment.t0) / span));
  switch (segment.kind) {
    case 'fly': {
      const k = segment.drag ?? 0;
      const h = k > 0 ? (1 - Math.exp(-k * s)) / (1 - Math.exp(-k)) : s;
      const z =
        segment.from.z +
        (segment.to.z - segment.from.z) * s +
        0.5 * GRAVITY * span * span * s * (1 - s);
      return {
        x: segment.from.x + (segment.to.x - segment.from.x) * h,
        y: segment.from.y + (segment.to.y - segment.from.y) * h,
        z: Math.max(BALL_RADIUS, z),
      };
    }
    case 'roll': {
      const h = 1 - (1 - s) * (1 - s);
      return {
        x: segment.from.x + (segment.to.x - segment.from.x) * h,
        y: segment.from.y + (segment.to.y - segment.from.y) * h,
        z: BALL_RADIUS,
      };
    }
    case 'held':
      return segment.at;
    case 'gone':
      return segment.at;
  }
}

export function ballAt(segments: readonly BallSegment[], t: number): BallFrame {
  if (segments.length === 0 || t < segments[0]!.t0)
    return { at: CONTACT, holder: null, visible: true, speed: 0 };
  let segment = segments.at(-1)!;
  for (const candidate of segments)
    if (candidate.t0 <= t && t <= candidate.t1) {
      segment = candidate;
      break;
    }
  const at = segmentAt(segment, t);
  const later = segmentAt(segment, t + 0.02);
  const speed = Math.hypot(later.x - at.x, later.y - at.y, later.z - at.z) / 0.02;
  if (segment.kind === 'gone')
    return { at, holder: null, visible: t < segment.t0 + 0.25, speed: 0 };
  return { at, holder: segment.kind === 'held' ? segment.by : null, visible: true, speed };
}

/** Where the ball is on the ground under it (the camera's mark). */
export const groundOf = (point: P3): P2 => ({ x: point.x, y: point.y });

/** The deep shade of a team colour used on figures far off (kept readable). */
export const farShade = (color: Rgb) => shade(color, -0.1);
