import { hashSeed } from '../../../engine/random';
import { mixRgb, shade, type Rgb } from './colors';
import { flightAt, solveFlight } from './ballFlight';
import { styledReady, styledRun } from './style';
import { BASES, CONTACT, MOUND, OUTFIELD_SLOTS, type P2, type P3 } from './fieldGeometry';
import { homePlatePose, trotGesture } from './celebrate';
import { UMPIRE_KIT, skinTone, teamKit, type Kit } from './figures';
import {
  RUNNER_SPEED,
  type Action,
  type Actor,
  type BallSegment,
  type Ease,
  type Move,
} from './playScript';
import {
  BUNT,
  CATCH,
  CATCH_HIGH,
  CROUCH,
  DELIVERY_PLAIN,
  LEAD,
  READY,
  READY_OUTFIELD,
  STAND,
  STRETCH,
  TAG,
  THROW_RELEASE,
  WATCH,
  bobblePose,
  callOutPose,
  callSafePose,
  celebratePose,
  deliveryPose,
  divePose,
  fieldPose,
  getUpPose,
  homeRunSignPose,
  mirrorPose,
  mixPose,
  pitcherFielding,
  runPose,
  shufflePose,
  slidePose,
  swingPose,
  throwPose,
  wavePose,
  type DeliveryForm,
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
  /** The pitcher's arm (the other fielders' own: throwsOf). */
  throws: 'R' | 'L';
  seed: string;
}

/** The hand a fielder throws with: the pitcher's from the at-bat, the others' their own
 * (style.ts); right for anyone the broadcast does not know, and for the batting side. */
export function throwsOf(
  actor: Pick<Actor, 'role' | 'slot' | 'style'> | undefined,
  pitcherThrows: 'R' | 'L',
): 'R' | 'L' {
  // A catcher catches with the left hand whatever the data says (the mitt, the throws).
  if (!actor || actor.role !== 'fielder' || actor.slot === '捕手') return 'R';
  if (actor.slot === '投手') return pitcherThrows;
  return actor.style?.throws ?? 'R';
}

export function kitFor(
  actor: Pick<Actor, 'id' | 'role' | 'side' | 'slot' | 'style'>,
  teams: Teams,
): Kit {
  // The player's own face and number when the broadcast knows who it is.
  const who = actor.style?.who;
  const skin = skinTone(hashSeed(who ? `player:${who.id}` : `${teams.seed}:${actor.id}`));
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
  const number =
    who?.number !== undefined
      ? String(who.number)
      : String(1 + (hashSeed(`${teams.seed}:no:${who?.id ?? actor.id}`) % 66));
  if (batting) {
    const runner = actor.role === 'batter' || actor.role === 'runner';
    return { ...kit, skin, headwear: runner ? 'helmet' : 'cap', gear: null, glove: null, number };
  }
  const glove = throwsOf(actor, teams.throws) === 'L' ? 'R' : 'L';
  if (actor.slot === '捕手')
    return {
      ...kit,
      skin,
      headwear: 'catcher',
      gear: mixRgb(kit.cap, [30, 32, 40], 0.55),
      glove,
      number,
    };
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
  /** How far the ball has gone from the glove to the throwing hand (0-1) as a throw begins. */
  transfer?: number;
  /** A fast swing: the poses a moment before, for the bat's smear. */
  smear?: Pose[];
  /** Body size (style.ts; 1 without). */
  size?: number;
}

export interface SceneEnv {
  /** The batter's side of the plate. */
  batterSide: 'R' | 'L';
  throws: 'R' | 'L';
  /** The ball on the ground (where to look). */
  ballGround: P2 | null;
  /** The ball's flight through the play: where to look at any moment (else ballGround). */
  ball?: readonly BallSegment[];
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
    case 'stop':
    case 'inStop': {
      // Steady (or up to speed over the first part), braking over the last.
      const a = ease === 'inStop' ? 0.25 : 0;
      const b = 0.12;
      const top = 1 / (1 - a / 2 - b / 2);
      if (t < a) return (top * t * t) / (2 * a);
      if (t <= 1 - b) return top * (t - a / 2);
      const r = 1 - t;
      return 1 - (top * r * r) / (2 * b);
    }
    default:
      return t;
  }
}

export const STRIDE: Partial<Record<Action, number>> = {
  run: 3.6,
  trot: 2.7,
  jog: 2.2,
  shuffle: 1.4,
};
const EFFORT: Partial<Record<Action, number>> = { run: 1, trot: 0.45, jog: 0.3 };

/** A move with no easing given: a run gets up to speed, a shuffle starts and stops; a dive
 * or a slide carries on at the speed it came in with. */
function easeOf(move: Move): Ease | undefined {
  if (move.ease) return move.ease;
  if (move.action === 'run' || move.action === 'trot' || move.action === 'jog') return 'in';
  if (move.action === 'dive' || move.action === 'slide') return 'linear';
  return 'inOut';
}

function moveAt(move: Move, t: number) {
  const span = Math.max(1e-6, move.t1 - move.t0);
  const progress = Math.min(1, Math.max(0, (t - move.t0) / span));
  const s = eased(easeOf(move), progress);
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

/** The length of a player's stride in a run (metres for a whole cycle, two steps): longer
 * for a bigger body, a longer-striding player, and a faster runner at full speed. */
function strideOf(action: Action, actor: Pick<Actor, 'style'> | undefined): number {
  const standard = STRIDE[action] ?? 0;
  const style = actor?.style;
  if (!style) return standard;
  const faster = action === 'run' ? Math.sqrt(style.run.speed / RUNNER_SPEED) : 1;
  return standard * style.run.gait * faster;
}

/** A fielder's throwing arm: the player's own angle, an outfielder's more over the top. */
function throwSlotOf(actor: Pick<Actor, 'style' | 'slot'> | undefined): number {
  if (!actor?.style) return 0;
  const outfield = actor.slot !== undefined && OUTFIELD_SLOTS.has(actor.slot);
  return Math.max(-1, Math.min(1, actor.style.field.throwSlot + (outfield ? 0.4 : 0)));
}

/** The pose of an action at a moment of its move (`actor`: whose, for the player's own
 * swing, delivery, throw and stride). */
function actionPose(
  action: Action,
  move: Move,
  t: number,
  cycle: number,
  actor?: Pick<Actor, 'style' | 'slot' | 'role'>,
): Pose {
  const { progress } = moveAt(move, t);
  switch (action) {
    case 'trot': {
      const trot = runPose(cycle, EFFORT.trot ?? 1, strideOf(action, actor));
      // A home-run hitter coming in from third: the hitter's own gesture (celebrate.ts).
      const comingHome = Math.hypot(move.to.x - BASES[0].x, move.to.y - BASES[0].y) < 0.5;
      return actor?.role === 'batter' && actor.style && comingHome
        ? trotGesture(trot, actor.style.celebrate.first, progress)
        : trot;
    }
    case 'run':
    case 'jog':
      return runPose(cycle, EFFORT[action] ?? 1, strideOf(action, actor));
    case 'homePlate':
      return homePlatePose(actor?.style?.celebrate.home ?? 'step', progress);
    case 'shuffle':
      return shufflePose(cycle);
    case 'field':
      return fieldPose(progress);
    case 'bobble':
      return bobblePose(progress);
    case 'dive':
      return divePose(progress);
    case 'throw':
      return throwPose(progress, throwSlotOf(actor));
    case 'slide':
      return slidePose(progress);
    case 'swing':
      return swingPose(0.5 + progress * 0.5, false, actor?.style?.swing);
    case 'pitch':
      return deliveryPose(progress, actor?.style?.delivery);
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

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** How long a move's pose stays after it (afterPose), before the figure settles. */
const HOLD: Partial<Record<Action, number>> = {
  dive: 1.25,
  slide: 1.5,
  throw: 0.4,
  field: 0.35,
  bobble: 0.35,
  callOut: 1.1,
  callSafe: 1.1,
  watch: 1.5,
  celebrate: 1.5,
  signalHomeRun: 1.5,
  wave: 1.5,
  catch: 0.5,
  catchHigh: 0.5,
  tag: 0.5,
  stretch: 0.5,
};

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
      return since < 0.4 ? mixPose(throwPose(1), STAND, smooth(since / 0.4)) : null;
    case 'field':
    case 'bobble':
      return since < 0.35 ? mixPose(fieldPose(1), STAND, smooth(since / 0.35)) : null;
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
        ? mixPose(actionPose(move.action, move, move.t1, 0), STAND, smooth(since / 0.5))
        : null;
    default:
      return null;
  }
}

/** A pose moved along the body's own forward line (metres; negative moves it back). */
function shiftAhead(pose: Pose, by: number): Pose {
  const move = (point: Pose['pelvis']) => ({ ...point, v: point.v + by });
  return {
    ...pose,
    pelvis: move(pose.pelvis),
    handL: move(pose.handL),
    handR: move(pose.handR),
    footL: move(pose.footL),
    footR: move(pose.footR),
  };
}

/** The delivery's finish, about where the pitcher stands in the play (the pitch scene keeps
 * the body's mark on the rubber and lands the stride a metre ahead of it; the play puts the
 * mark off the mound, so the finish is drawn around it rather than a metre on). */
const finishes = new WeakMap<DeliveryForm, Pose>();
function pitcherFinish(form: DeliveryForm = DELIVERY_PLAIN): Pose {
  let finish = finishes.get(form);
  if (!finish) {
    const fielding = pitcherFielding(form);
    finish = shiftAhead(fielding, -fielding.pelvis.v);
    finishes.set(form, finish);
  }
  return finish;
}

/** The pitcher holds the delivery's finish a moment before standing. */
function pitcherAfterDelivery(t: number, form?: DeliveryForm): Pose {
  return mixPose(pitcherFinish(form), STAND, smooth((t - 0.3) / 0.5));
}

function idlePose(actor: Actor, t: number, env: SceneEnv): Pose {
  if (actor.role === 'batter') {
    if (env.bunt) return BUNT;
    const form = actor.style?.swing;
    if (env.batted) return swingPose(Math.min(1, 0.5 + (t / 0.42) * 0.5), false, form);
    return swingPose(0, false, form);
  }
  if (actor.slot === '投手' && env.batted) return pitcherAfterDelivery(t, actor.style?.delivery);
  switch (actor.idle) {
    case 'ready': {
      // Up out of the crouch once the ball is past.
      const plain = actor.slot && OUTFIELD_SLOTS.has(actor.slot) ? READY_OUTFIELD : READY;
      const set = actor.style ? styledReady(plain, actor.style) : plain;
      return mixPose(set, STAND, smooth((t - 0.45) / 0.55));
    }
    case 'crouch':
      return mixPose(CROUCH, STAND, smooth((t - 0.3) / 0.6));
    case 'lead':
      return LEAD;
    default:
      return STAND;
  }
}

/** Where the ball has been over the last half second: a body turns after a quick ball more
 * slowly than the eyes do. */
function watchedBall(segments: readonly BallSegment[], t: number): P2 {
  // Many close looks rather than a few far apart, along a path without the jumps where a
  // glove takes the ball: the eyes, and the body after them, follow it smoothly.
  const LOOKS = 13;
  let x = 0;
  let y = 0;
  for (let k = 0; k < LOOKS; k++) {
    const at = seamlessBall(segments, Math.max(0, t - k * 0.04));
    x += at.x / LOOKS;
    y += at.y / LOOKS;
  }
  return { x, y };
}

/** The ball's path for the eyes to follow: in a glove or a hand it goes from where it came
 * in to where it will leave from (the script's held point is the body's, not the glove's). */
function seamlessBall(segments: readonly BallSegment[], t: number): P2 {
  const index = segments.findIndex((segment) => segment.t0 <= t && t <= segment.t1);
  const segment = segments[index];
  if (!segment || segment.kind !== 'held') return ballAt(segments, t).at;
  const before = segments[index - 1];
  const after = segments[index + 1];
  const from = before && before.kind !== 'held' ? segmentAt(before, before.t1) : segment.at;
  const to = after && after.kind !== 'held' ? segmentAt(after, after.t0) : segment.at;
  const k = segment.t1 > segment.t0 ? smooth((t - segment.t0) / (segment.t1 - segment.t0)) : 0;
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
}

function idleFacing(actor: Actor, at: P2, env: SceneEnv, t: number): P2 {
  if (actor.role === 'batter') return { x: env.batterSide === 'R' ? 1 : -1, y: 0 };
  if (actor.role === 'runner') return toward2(at, MOUND);
  if (actor.id === 'u:home' || actor.slot === '捕手') return { x: 0, y: 1 };
  if (actor.slot === '投手') return { x: 0, y: -1 };
  const ball = env.ball ? watchedBall(env.ball, t) : env.ballGround;
  // Watching the ball; as it comes into their glove or to their feet, the infield.
  const infield = toward2(
    at,
    Math.hypot(at.x - MOUND.x, at.y - MOUND.y) < 3 ? { x: 0, y: 0 } : MOUND,
  );
  if (!ball) return infield;
  const near = Math.hypot(ball.x - at.x, ball.y - at.y);
  const watching = smooth((near - 0.8) / 1.6);
  if (watching >= 1) return toward2(at, ball);
  const look = toward2(at, ball);
  return unit2(
    infield.x + (look.x - infield.x) * watching,
    infield.y + (look.y - infield.y) * watching,
  );
}

const angleOf2 = (p: P2) => Math.atan2(p.x, p.y);
const fromAngle = (angle: number): P2 => ({ x: Math.sin(angle), y: Math.cos(angle) });
/** The turn from one heading to another, the short way round (radians). */
function turnBetween(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

const LOCOMOTION: ReadonlySet<Action> = new Set(['run', 'trot', 'jog']);

/** How long a change of pose or heading takes to wear off at the start of a move. */
const SETTLE = 0.26;

/** What a move shows at a moment, before any easing in from the move before it. */
interface Base {
  pose: Pose;
  /** The body's heading (radians, see angleOf2). */
  heading: number;
  /** How far the head turns from the body toward where the figure looks (radians, left +). */
  look: number;
}

/** The running legs' cycle: strides counted from the start of the play, so the legs keep
 * their rhythm across moves. */
function cycleOf(actor: Actor, index: number, t: number): number {
  const moves = actor.moves;
  const move = moves[index]!;
  if (!STRIDE[move.action]) return 0;
  // A bigger body takes longer strides (and the player's own: strideOf).
  const stride = strideOf(move.action, actor) * (actor.style?.size ?? 1);
  const state = moveAt(move, t);
  const offset = (hashSeed(actor.id) % 100) / 100;
  if (state.length <= 0.05) return ((t - move.t0) * 2.2 + offset) % 1;
  let travelled = state.travelled;
  for (let k = 0; k < index; k++) {
    const earlier = moves[k]!;
    if (STRIDE[earlier.action])
      travelled += Math.hypot(earlier.to.x - earlier.from.x, earlier.to.y - earlier.from.y);
  }
  return (travelled / stride + offset) % 1;
}

/** How long before a move its pose starts to come in (the glove down for the ball as the
 * last steps come in, the arms up for a catch), seconds. */
const ANTICIPATE: Partial<Record<Action, number>> = {
  field: 0.32,
  bobble: 0.32,
  catch: 0.3,
  catchHigh: 0.36,
  tag: 0.3,
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpV = (a: Pose['handL'], b: Pose['handL'], k: number) => ({
  u: lerp(a.u, b.u, k),
  v: lerp(a.v, b.v, k),
  w: lerp(a.w, b.w, k),
});

/** The upper body (and how low the hips are) of `b` over `a`: the feet keep their step. */
function mixUpper(a: Pose, b: Pose, k: number): Pose {
  return {
    ...a,
    pelvis: { ...a.pelvis, w: lerp(a.pelvis.w, b.pelvis.w, k) },
    lean: lerp(a.lean, b.lean, k),
    side: lerp(a.side, b.side, k),
    twist: lerp(a.twist, b.twist, k),
    headUp: lerp(a.headUp, b.headUp, k),
    handL: lerpV(a.handL, b.handL, k),
    handR: lerpV(a.handR, b.handR, k),
  };
}

/** A move's base, with the next move's pose coming in ahead of it. */
function baseOf(actor: Actor, index: number, t: number, env: SceneEnv): Base {
  const base = ownBaseOf(actor, index, t, env);
  const next = actor.moves[index + 1];
  const lead = next ? ANTICIPATE[next.action] : undefined;
  // (Up to the move's start itself: the hand-over to it measures from there.)
  if (!next || !lead || t > next.t0 || next.t0 - t > lead) return base;
  const k = smooth(1 - (next.t0 - t) / lead);
  const coming = actionPose(next.action, next, next.t0, 0, actor);
  return { ...base, pose: mixUpper(base.pose, coming, k) };
}

function ownBaseOf(actor: Actor, index: number, t: number, env: SceneEnv): Base {
  if (index < 0)
    return {
      pose: idlePose(actor, t, env),
      heading: angleOf2(idleFacing(actor, actor.start, env, t)),
      look: 0,
    };
  const move = actor.moves[index]!;
  const state = moveAt(move, t);
  const lookAt = idleFacing(actor, state.at, env, t);
  const cycle = cycleOf(actor, index, Math.min(t, move.t1));
  if (t <= move.t1) {
    const pose = actionPose(move.action, move, t, cycle, actor);
    const looking = angleOf2(facingFor(move, state.at, lookAt));
    const length = state.length;
    if (LOCOMOTION.has(move.action) && length > 0.8) {
      // Running: the body faces the way it goes and the head turns to what it watches,
      // the body coming round to it over the last strides.
      const going = angleOf2(unit2(move.to.x - move.from.x, move.to.y - move.from.y));
      const arriving = smooth(1 - (move.t1 - t) / 0.35);
      const heading = going + turnBetween(going, looking) * arriving;
      const look = Math.max(-1.3, Math.min(1.3, -turnBetween(heading, looking)));
      return { pose, heading, look };
    }
    return { pose, heading: looking, look: 0 };
  }
  const since = t - move.t1;
  const held = afterPose(move, since);
  // Then from the last of it to standing.
  const hold = HOLD[move.action] ?? 0;
  const last = hold > 0 ? afterPose(move, hold - 1e-4) : null;
  const settling = since - hold;
  const pose =
    held ??
    (settling < 0.35
      ? mixPose(
          last ?? actionPose(move.action, move, move.t1, cycle, actor),
          STAND,
          smooth(settling / 0.35),
        )
      : STAND);
  const lastHeading = angleOf2(facingFor(move, move.to, lookAt));
  if (held) return { pose, heading: lastHeading, look: 0 };
  const coming = smooth((since - hold - 0.15) / 0.5);
  return {
    pose,
    heading: lastHeading + turnBetween(lastHeading, angleOf2(lookAt)) * coming,
    look: 0,
  };
}

// Poses as numbers, to carry the difference between two of them.
const VECTORS = ['pelvis', 'handL', 'handR', 'footL', 'footR'] as const;
const ANGLES = ['lean', 'side', 'hipYaw', 'twist', 'headTurn', 'headUp'] as const;

/** a + (b − c)·k, field by field (the bat from a). */
function offsetPose(a: Pose, b: Pose, c: Pose, k: number): Pose {
  const out = { ...a };
  for (const key of VECTORS)
    out[key] = {
      u: a[key].u + (b[key].u - c[key].u) * k,
      v: a[key].v + (b[key].v - c[key].v) * k,
      w: a[key].w + (b[key].w - c[key].w) * k,
    };
  for (const key of ANGLES) out[key] = a[key] + (b[key] - c[key]) * k;
  return out;
}

/** The share of a difference left `since` into a SETTLE (1 → 0, flat at the end), and of
 * the difference in speed carried in (as seconds' worth, for the cubic). */
function decay(since: number) {
  const u = Math.min(1, Math.max(0, since / SETTLE));
  return {
    offset: 2 * u * u * u - 3 * u * u + 1,
    slope: (u * u * u - 2 * u * u + u) * SETTLE,
  };
}

const H = 1 / 240;

interface Shown {
  pose: Pose;
  heading: number;
  look: number;
}

/**
 * What the figure shows at `t` with the move `index` under way: the move's own pose and
 * heading, plus whatever difference there was from the moment it began (the pose and the
 * heading it took over, and how fast they were changing), wearing off over SETTLE seconds.
 * Nothing jumps from one move to the next, and nothing starts or stops dead.
 */
function shownAt(actor: Actor, index: number, t: number, env: SceneEnv): Shown {
  const base = baseOf(actor, index, t, env);
  if (index < 0) return base;
  const t0 = actor.moves[index]!.t0;
  const since = t - t0;
  if (since >= SETTLE) return base;
  const before = shownAt(actor, index - 1, t0, env);
  const beforeEarlier = shownAt(actor, index - 1, t0 - H, env);
  const start = baseOf(actor, index, t0, env);
  const startLater = baseOf(actor, index, t0 + H, env);
  const { offset, slope } = decay(since);
  // offset·(before − start) + slope·(Δbefore − Δstart)/H
  let pose = offsetPose(base.pose, before.pose, start.pose, offset);
  pose = offsetPose(pose, before.pose, beforeEarlier.pose, slope / H);
  pose = offsetPose(pose, start.pose, startLater.pose, slope / H);
  const turn = turnBetween(start.heading, before.heading);
  const turning =
    turnBetween(beforeEarlier.heading, before.heading) / H -
    turnBetween(start.heading, startLater.heading) / H;
  const look =
    base.look +
    (before.look - start.look) * offset +
    ((before.look - beforeEarlier.look - (startLater.look - start.look)) / H) * slope;
  return {
    pose,
    heading: base.heading + turn * offset + Math.max(-12, Math.min(12, turning)) * slope,
    look,
  };
}

/** How much of a run a moment is (the style's run comes in and out with it). */
function runWeight(moves: readonly Move[], index: number, t: number): number {
  const move = moves[index];
  if (!move || !LOCOMOTION.has(move.action)) return 0;
  const joined = (a: Move | undefined, b: Move | undefined) =>
    a !== undefined &&
    b !== undefined &&
    LOCOMOTION.has(a.action) &&
    LOCOMOTION.has(b.action) &&
    b.t0 - a.t1 < 0.06;
  // Between two runs that join up, the run goes on.
  if (t > move.t1) return joined(move, moves[index + 1]) ? 1 : 0;
  const rampIn = joined(moves[index - 1], move) ? 1 : smooth((t - move.t0) / 0.3);
  const rampOut = joined(move, moves[index + 1]) ? 1 : smooth((move.t1 - t) / 0.3);
  return Math.min(rampIn, rampOut);
}

/**
 * Leaning into a turn: a runner rounding a bag leans in toward the middle of the turn, the
 * harder the turn and the faster the run (radians to the right; negative to the left).
 */
function turnLean(moves: readonly Move[], index: number, t: number): number {
  const move = moves[index];
  if (!move || !LOCOMOTION.has(move.action) || t > move.t1) return 0;
  const length = (m: Move) => Math.hypot(m.to.x - m.from.x, m.to.y - m.from.y);
  const way = (m: Move) => angleOf2(unit2(m.to.x - m.from.x, m.to.y - m.from.y));
  if (length(move) < 0.5) return 0;
  const joined = (a: Move, b: Move) =>
    LOCOMOTION.has(b.action) && length(b) > 0.5 && b.t0 - a.t1 < 0.06;
  let turn = 0;
  const previous = moves[index - 1];
  if (previous && LOCOMOTION.has(previous.action) && joined(previous, move))
    turn += turnBetween(way(previous), way(move)) * (1 - smooth((t - move.t0) / 0.35));
  const next = moves[index + 1];
  if (next && joined(move, next))
    turn += turnBetween(way(move), way(next)) * smooth(1 - (move.t1 - t) / 0.35);
  const speed = length(move) / Math.max(0.05, move.t1 - move.t0);
  return Math.max(-0.3, Math.min(0.3, turn * 0.45 * Math.min(1, speed / 7)));
}

/** One figure of the play at time `t` (seconds of the play). */
export function figureAt(actor: Actor, t: number, env: SceneEnv): FigureFrame {
  const moves = actor.moves;
  let index = -1;
  for (let k = 0; k < moves.length; k++) if (moves[k]!.t0 <= t) index = k;
  // A left-handed batter, and a left-handed fielder (the glove on the right hand).
  const mirrored =
    (actor.role === 'batter' && env.batterSide === 'L') || throwsOf(actor, env.throws) === 'L';
  const alpha =
    actor.exit !== undefined && t > actor.exit ? Math.max(0, 1 - (t - actor.exit) / 0.5) : 1;
  const shown = shownAt(actor, index, t, env);
  let pose = mirrored ? mirrorPose(shown.pose) : shown.pose;
  if (shown.look) pose = { ...pose, headTurn: pose.headTurn + shown.look };
  const lean = turnLean(moves, index, t);
  if (lean) pose = { ...pose, side: pose.side + lean };
  if (actor.style) pose = styledRun(pose, actor.style, runWeight(moves, index, t));
  const at = index < 0 ? actor.start : moveAt(moves[index]!, t).at;
  const move = index < 0 ? null : moves[index]!;
  const throwing = move !== null && move.action === 'throw' && t <= move.t1;
  const progress = throwing ? moveAt(move, t).progress : 1;
  const ballInHand = throwing && progress < THROW_RELEASE;
  return {
    id: actor.id,
    at,
    facing: fromAngle(shown.heading),
    pose,
    alpha,
    ...(actor.style && actor.style.size !== 1 ? { size: actor.style.size } : {}),
    ballInHand,
    // The hand takes the ball out of the glove as the arm goes back.
    ...(ballInHand ? { transfer: smooth(progress / 0.25) } : {}),
  };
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
      const flight = segment.carry
        ? solveFlight(segment, segment.from, segment.to, segment.t1 - segment.t0)
        : null;
      if (flight) {
        const { along, height } = flightAt(flight, s);
        const range = Math.hypot(segment.to.x - segment.from.x, segment.to.y - segment.from.y);
        const share = range > 0 ? along / range : 0;
        return {
          x: segment.from.x + (segment.to.x - segment.from.x) * share,
          y: segment.from.y + (segment.to.y - segment.from.y) * share,
          z: Math.max(BALL_RADIUS, height),
        };
      }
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
