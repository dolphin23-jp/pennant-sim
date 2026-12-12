import type { ReplayPitch } from '../pitchReplay';
import { throwsOf, type BallFrame, type FigureFrame, type SceneEnv } from './broadcastScene';
import { buildSkeleton } from './figures';
import { batterRoutine, pitcherRoutine } from './routine';
import { styledReady, styledStance, type Style } from './style';
import { BASES, OUTFIELD_SLOTS, toward, type P2, type P3 } from './fieldGeometry';
import {
  DELIVERY,
  RELEASE_TIME,
  RUBBER,
  TO_PLATE,
  alongPitch,
  pitchPath,
  type PitchPath,
  type Pitcher,
} from './pitchFlight';
import type { Actor } from './playScript';
import {
  BUNT,
  CROUCH,
  DELIVERY_PLAIN,
  LEAD,
  READY,
  READY_OUTFIELD,
  STAND,
  SWING_CONTACT,
  SWING_SECONDS,
  UMPIRE_SET,
  callOutPose,
  deliveryPose,
  mirrorPose,
  mixPose,
  pitcherFielding,
  pitcherSet,
  strikeCallPose,
  swingPose,
  takePose,
  type Pose,
} from './poses';

/*
 * A pitch as the center-field camera sees it: the delivery, the ball to the plate, the
 * catcher's mitt going to meet it, the batter's swing or take, the plate umpire's call.
 * `tau` is seconds (at 1×) from the start of the delivery; the ball reaches the plate at
 * `arrival(pitch)`.
 */

export interface PitchMoment {
  pitch: ReplayPitch;
  /** The pitch before it in the at-bat (the pitcher comes back to the set from it). */
  follows: boolean;
  /** The last pitch of the at-bat, and how the at-bat ended (for the call). */
  last: boolean;
  result: string;
  bunt: boolean;
  tau: number;
  /** Which at-bat (the play's index): a batter with more habits than the close-up has time
   * for shows a different few each at-bat (routine.ts). */
  turn?: number;
}

export const arrival = (path: PitchPath) => RELEASE_TIME + path.flight;

const CATCHER_AT: P2 = { x: 0, y: -1.1 };
const UMPIRE_AT: P2 = { x: 0.25, y: -2.2 };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** The pitcher of a play's cast: the form and size the pitch leaves from. */
export function pitcherOf(cast: readonly Pick<Actor, 'slot' | 'style'>[]): Pitcher {
  const style: Style | undefined = cast.find((actor) => actor.slot === '投手')?.style;
  return { form: style?.delivery ?? DELIVERY_PLAIN, size: style?.size ?? 1 };
}

/** The pitch scene's figures and ball. `cast` is the play's actors (for who is on the
 * field and where they stand). */
export function pitchScene(
  moment: PitchMoment,
  cast: readonly Actor[],
  env: Pick<SceneEnv, 'batterSide' | 'throws'>,
): { figures: FigureFrame[]; ball: BallFrame; path: PitchPath } {
  const { pitch, tau } = moment;
  const path = pitchPath(pitch, env.throws, pitch.call === 'inPlay', pitcherOf(cast));
  // With runners on, the pitcher shortens the leg lift (as much as the pitcher does).
  const runnersOn = cast.some((actor) => actor.role === 'runner');
  const arrive = arrival(path);
  const since = tau - arrive;
  const lefty = env.throws === 'L';
  const batterLeft = env.batterSide === 'L';
  const figures: FigureFrame[] = [];
  let catcherMitt: P3 | null = null;
  let pitcherHand: P3 | null = null;
  const live = tau > 0.2 && since < 0.6;

  for (const actor of cast) {
    let at = actor.start;
    let facing: P2 = { x: 0, y: -1 };
    let pose: Pose = STAND;
    let smear: Pose[] | undefined;
    const size = actor.style?.size ?? 1;
    if (actor.slot === '投手') {
      at = RUBBER;
      facing = TO_PLATE;
      const form = actor.style?.delivery ?? DELIVERY_PLAIN;
      const quick = runnersOn ? (actor.style?.quick ?? 1) : 1;
      // Before the at-bat's first pitch, the pitcher's own habits on the rubber.
      if (tau < 0)
        pose =
          actor.style && !moment.follows
            ? pitcherRoutine(actor.style.routine, tau, pitcherSet(form))
            : pitcherSet(form);
      else if (tau < DELIVERY) {
        pose = deliveryPose(tau / DELIVERY, form, quick);
        // Back from the last pitch's follow-through: a quick reset into the delivery.
        if (moment.follows && tau < 0.14) pose = mixPose(pitcherFielding(form), pose, tau / 0.14);
      } else pose = pitcherFielding(form);
      if (lefty) pose = mirrorPose(pose);
      const skeleton = buildSkeleton(pose, at, facing, size);
      pitcherHand = lefty ? skeleton.handL : skeleton.handR;
    } else if (actor.slot === '捕手') {
      at = CATCHER_AT;
      facing = { x: 0, y: 1 };
      // The mitt goes to where the pitch is coming, from the release on.
      const reach = clamp01((tau - RELEASE_TIME + 0.1) / Math.max(0.2, path.flight));
      // The catcher faces up the field, so the mitt's frame is the field's, from the catcher.
      const target = {
        u: path.plate.x,
        v: -0.4 - CATCHER_AT.y,
        w: Math.max(0.35, path.plate.z - 0.05),
      };
      const glove = {
        u: CROUCH.handL.u + (target.u - CROUCH.handL.u) * reach,
        v: CROUCH.handL.v + (target.v - CROUCH.handL.v) * reach,
        w: CROUCH.handL.w + (target.w - CROUCH.handL.w) * reach,
      };
      pose = { ...CROUCH, handL: glove };
      // After the last pitch the catcher comes up out of the crouch.
      if (moment.last && since > 0.5) pose = mixPose(pose, STAND, clamp01((since - 0.5) / 0.4));
      const skeleton = buildSkeleton(pose, at, facing, size);
      catcherMitt = skeleton.handL;
    } else if (actor.id === 'u:home') {
      at = UMPIRE_AT;
      facing = { x: 0, y: 1 };
      const set = clamp01((tau - (RELEASE_TIME - 0.55)) / 0.3);
      pose = mixPose(STAND, UMPIRE_SET, set);
      const strike = pitch.call === 'calledStrike' || pitch.call === 'swingingStrike';
      if (strike && since > 0.08) {
        const punchOut = moment.last && moment.result === 'K' && pitch.call === 'calledStrike';
        pose = punchOut
          ? callOutPose(clamp01((since - 0.08) / 1.1))
          : strikeCallPose(clamp01((since - 0.08) / 0.9));
      } else if (since > 0.35) pose = mixPose(UMPIRE_SET, STAND, clamp01((since - 0.35) / 0.4));
    } else if (actor.role === 'batter') {
      facing = { x: batterLeft ? -1 : 1, y: 0 };
      const phase = SWING_CONTACT + since / SWING_SECONDS;
      const form = actor.style?.swing;
      const swing = (at: number) => swingPose(at, false, form);
      // How much of the batter's own stance shows: all of it set, none in the swing.
      let stance = 1;
      if (moment.bunt) {
        const square = clamp01((tau - RELEASE_TIME + 0.5) / 0.3);
        pose = mixPose(swing(0), BUNT, square);
        stance = 1 - square;
      } else if (
        pitch.call === 'swingingStrike' ||
        pitch.call === 'foul' ||
        pitch.call === 'inPlay'
      ) {
        const back = clamp01((since - 0.45) / 0.5);
        pose =
          phase <= 0 ? swing(0) : phase >= 1 ? mixPose(swing(1), swing(0), back) : swing(phase);
        stance = phase >= 1 ? back : 1 - clamp01(phase / 0.3);
      } else if (pitch.call === 'hitByPitch') {
        stance = since > 0 ? 0 : 1 - clamp01(phase / 0.3);
        pose =
          since > 0
            ? mixPose(
                swing(0),
                { ...STAND, hipYaw: -0.9, twist: -0.4, lean: 0.3 },
                clamp01(since / 0.15),
              )
            : takePose(clamp01(phase), form);
      } else {
        pose = takePose(clamp01(phase), form);
        stance = phase < 0.5 ? 1 - clamp01(phase / 0.3) : clamp01((phase - 0.5) / 0.5);
      }
      // Stepping in: the batter's own habits first (routine.ts).
      let busy = 0;
      if (actor.style && !moment.follows && tau < 0) {
        const habits = batterRoutine(actor.style.routine, tau, pose, swing, moment.turn);
        pose = habits.pose;
        busy = habits.busy;
      }
      // The bat waggles while the batter waits, and goes still as the pitcher comes set
      // and lifts the leg.
      const waiting = moment.bunt ? 0 : 1 - clamp01((tau - 0.05) / 0.35);
      if (actor.style)
        pose = styledStance(pose, actor.style, stance * (1 - busy), tau, waiting * (1 - busy));
      if (batterLeft) pose = mirrorPose(pose);
      const swinging =
        !moment.bunt &&
        (pitch.call === 'swingingStrike' || pitch.call === 'foul' || pitch.call === 'inPlay');
      if (swinging && phase > 0.36 && phase < 0.8)
        smear = [0.15, 0.1, 0.05].map((back) => {
          const earlier = swing(Math.max(0.3, phase - back));
          return batterLeft ? mirrorPose(earlier) : earlier;
        });
    } else if (actor.role === 'runner') {
      // A secondary lead as the pitch goes in, then back.
      const out = clamp01((tau - RELEASE_TIME + 0.2) / 0.5) * (1 - clamp01((since - 0.2) / 0.6));
      const from = Number(actor.id.slice(1));
      at = toward(actor.start, BASES[(from + 1) % 4]!, out * 1.6);
      facing = { x: -at.x, y: 18 - at.y };
      const length = Math.hypot(facing.x, facing.y) || 1;
      facing = { x: facing.x / length, y: facing.y / length };
      pose = LEAD;
    } else if (actor.role === 'fielder') {
      const toHome = Math.hypot(at.x, at.y) || 1;
      facing = { x: -at.x / toHome, y: -at.y / toHome };
      const plain = actor.slot && OUTFIELD_SLOTS.has(actor.slot) ? READY_OUTFIELD : READY;
      const set = actor.style ? styledReady(plain, actor.style) : plain;
      pose = live ? set : mixPose(STAND, set, 0.35);
      if (throwsOf(actor, env.throws) === 'L') pose = mirrorPose(pose);
    } else {
      // Coaches and the base umpires watch the plate.
      const toHome = Math.hypot(at.x, at.y) || 1;
      facing = { x: -at.x / toHome, y: -at.y / toHome };
      pose =
        actor.side === 'ump' && live
          ? { ...READY, lean: 0.35, pelvis: { u: 0, v: 0, w: 0.86 } }
          : STAND;
    }
    figures.push({
      id: actor.id,
      at,
      facing,
      pose,
      alpha: 1,
      ballInHand: false,
      smear,
      ...(size !== 1 ? { size } : {}),
    });
  }

  // The ball: in the pitcher's hand, on its way, then where the pitch ends up.
  let ball: BallFrame;
  if (tau < RELEASE_TIME) {
    ball = { at: pitcherHand ?? path.release, holder: null, visible: tau > 0.1, speed: 0 };
  } else if (since < 0) {
    const s = (tau - RELEASE_TIME) / path.flight;
    ball = { at: alongPitch(path, s), holder: null, visible: true, speed: 16.8 / path.flight };
  } else if (pitch.call === 'foul') {
    const s = clamp01(since / 0.9);
    const side = path.plate.x >= 0 ? 1 : -1;
    const at = {
      x: path.plate.x + side * 7 * s,
      y: path.plate.y - 26 * s,
      z: path.plate.z + 16 * s - 4 * s * s,
    };
    ball = { at, holder: null, visible: s < 1, speed: 30 };
  } else if (pitch.call === 'hitByPitch') {
    const s = clamp01(since / 0.5);
    const at = {
      x: path.plate.x - (batterLeft ? -1 : 1) * 0.5 * s,
      y: path.plate.y + 0.6 * s,
      z: Math.max(0.04, path.plate.z * (1 - s)),
    };
    ball = { at, holder: null, visible: true, speed: 0 };
  } else if (pitch.call === 'inPlay') {
    ball = { at: path.plate, holder: null, visible: since < 0.05, speed: 0 };
  } else {
    ball = { at: catcherMitt ?? path.plate, holder: 'f:捕手', visible: since < 1.2, speed: 0 };
  }
  return { figures, ball, path };
}
