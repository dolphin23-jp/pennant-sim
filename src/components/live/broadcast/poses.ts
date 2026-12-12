import type { Action } from './playScript';

/*
 * The body's poses for the animated broadcast. A pose places the pelvis, the hands and the
 * feet in the body's own frame (u to its right, v ahead, w up, in metres, from the ground
 * under the pelvis) and turns the hips, the shoulders and the head; the rig (figures.ts)
 * bends the elbows and knees to fit. Poses are written for a right-hander (a right-handed
 * thrower, a right-handed batter) and mirrored for the others.
 */

export interface V3 {
  u: number;
  v: number;
  w: number;
}

export interface Pose {
  pelvis: V3;
  /** The trunk's lean forward (radians; negative leans back) and to the right. */
  lean: number;
  side: number;
  /** The hips' turn to the left (radians) and the shoulders' further turn. */
  hipYaw: number;
  twist: number;
  /** The head's turn to the left and its tilt up. */
  headTurn: number;
  headUp: number;
  handL: V3;
  handR: V3;
  footL: V3;
  footR: V3;
  /** Which way the bat points from the hands (a batter); null without one. */
  bat: V3 | null;
}

const v = (u: number, vv: number, w: number): V3 => ({ u, v: vv, w });

const BASE: Pose = {
  pelvis: v(0, 0, 0.97),
  lean: 0.04,
  side: 0,
  hipYaw: 0,
  twist: 0,
  headTurn: 0,
  headUp: 0,
  handL: v(-0.25, 0.03, 0.92),
  handR: v(0.25, 0.03, 0.92),
  footL: v(-0.12, 0, 0.07),
  footR: v(0.12, 0, 0.07),
  bat: null,
};

const pose = (changes: Partial<Pose>): Pose => ({ ...BASE, ...changes });

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixV = (a: V3, b: V3, t: number): V3 => ({
  u: mix(a.u, b.u, t),
  v: mix(a.v, b.v, t),
  w: mix(a.w, b.w, t),
});

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const bat = a.bat && b.bat ? mixV(a.bat, b.bat, t) : t < 0.5 ? a.bat : b.bat;
  return {
    pelvis: mixV(a.pelvis, b.pelvis, t),
    lean: mix(a.lean, b.lean, t),
    side: mix(a.side, b.side, t),
    hipYaw: mix(a.hipYaw, b.hipYaw, t),
    twist: mix(a.twist, b.twist, t),
    headTurn: mix(a.headTurn, b.headTurn, t),
    headUp: mix(a.headUp, b.headUp, t),
    handL: mixV(a.handL, b.handL, t),
    handR: mixV(a.handR, b.handR, t),
    footL: mixV(a.footL, b.footL, t),
    footR: mixV(a.footR, b.footR, t),
    bat,
  };
}

/** A pose for a left-hander: the right-hander's, mirrored. */
export function mirrorPose(p: Pose): Pose {
  const flip = (point: V3): V3 => ({ u: -point.u, v: point.v, w: point.w });
  return {
    ...p,
    pelvis: flip(p.pelvis),
    side: -p.side,
    hipYaw: -p.hipYaw,
    twist: -p.twist,
    headTurn: -p.headTurn,
    handL: flip(p.handR),
    handR: flip(p.handL),
    footL: flip(p.footR),
    footR: flip(p.footL),
    bat: p.bat ? flip(p.bat) : null,
  };
}

/** Between two key poses: starting and stopping without a jerk (the speed comes up from
 * nothing and goes back down to it gently, not only to a stop). */
const gentle = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** A pose along keyframes [phase, pose], eased between them. */
export function track(keys: ReadonlyArray<readonly [number, Pose]>, phase: number): Pose {
  const first = keys[0]!;
  if (phase <= first[0]) return first[1];
  for (let index = 1; index < keys.length; index++) {
    const [at, next] = keys[index]!;
    if (phase <= at) {
      const [from, previous] = keys[index - 1]!;
      return mixPose(previous, next, gentle((phase - from) / Math.max(1e-6, at - from)));
    }
  }
  return keys.at(-1)![1];
}

// --- Still poses -------------------------------------------------------------------------

export const STAND = BASE;

/** An infielder's ready crouch. */
export const READY = pose({
  pelvis: v(0, -0.02, 0.8),
  lean: 0.5,
  handL: v(-0.22, 0.42, 0.62),
  handR: v(0.2, 0.42, 0.64),
  footL: v(-0.33, 0.06, 0.07),
  footR: v(0.33, 0, 0.07),
});

/** An outfielder's: hands on the knees. */
export const READY_OUTFIELD = pose({
  pelvis: v(0, -0.04, 0.86),
  lean: 0.42,
  handL: v(-0.2, 0.3, 0.6),
  handR: v(0.2, 0.3, 0.6),
  footL: v(-0.27, 0.05, 0.07),
  footR: v(0.27, 0, 0.07),
});

/** A runner's lead: low, wide, arms loose (the runner faces the infield). */
export const LEAD = pose({
  pelvis: v(0, 0, 0.8),
  lean: 0.38,
  handL: v(-0.3, 0.28, 0.72),
  handR: v(0.3, 0.28, 0.72),
  footL: v(-0.4, 0, 0.07),
  footR: v(0.4, 0, 0.07),
});

/** The catcher's crouch: mitt up as a target, the bare hand tucked behind. */
export const CROUCH = pose({
  pelvis: v(0, -0.08, 0.46),
  lean: 0.28,
  handL: v(-0.1, 0.48, 0.74),
  handR: v(0.22, 0.1, 0.5),
  footL: v(-0.3, 0.06, 0.07),
  footR: v(0.3, 0.06, 0.07),
});

/** The plate umpire's set behind the catcher. */
export const UMPIRE_SET = pose({
  pelvis: v(0, -0.05, 0.72),
  lean: 0.5,
  handL: v(-0.2, 0.32, 0.72),
  handR: v(0.2, 0.32, 0.72),
  footL: v(-0.32, 0.05, 0.07),
  footR: v(0.3, -0.12, 0.07),
});

/** Watching a ball go: tall, head up. */
export const WATCH = pose({ headUp: 0.35, handL: v(-0.22, 0.1, 1.0), handR: v(0.22, 0.1, 1.0) });

// --- Moving -------------------------------------------------------------------------------

/** A cubic between two values with the given slopes at either end (t 0-1). */
function hermite(t: number, from: number, to: number, slopeFrom: number, slopeTo: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * from +
    (t3 - 2 * t2 + t) * slopeFrom +
    (-2 * t3 + 3 * t2) * to +
    (t3 - t2) * slopeTo
  );
}

/** The share of a stride each foot spends on the ground: less the faster the run. */
export const stanceShare = (effort: number) => 0.36 - 0.09 * effort;

/**
 * Where a foot is along the way (v) and how high (w) at `phase` (0-1) of its own cycle. It
 * lands at the front at phase 0 and stays planted (sliding back under the body exactly as
 * far as the body goes) until `stance`, then swings forward again, picking up from the
 * ground and putting down at the speed it moves on it, so it never jerks.
 */
function footAlong(phase: number, reach: number, stance: number, lift: number) {
  const p = phase - Math.floor(phase);
  // Moving back on the ground: 2·reach in `stance` of a cycle.
  const slope = (-2 * reach) / stance;
  if (p < stance) return { v: reach + slope * p, w: 0.07 };
  const u = (p - stance) / (1 - stance);
  const v = hermite(u, -reach, reach, slope * (1 - stance), slope * (1 - stance));
  const arc = Math.sin(Math.PI * Math.pow(u, 0.8));
  return { v, w: 0.07 + lift * arc * arc };
}

/** `x` up to ±0.6 as it is, then eased toward ±1 without a corner. */
function softLimit(x: number): number {
  const knee = 0.6;
  const size = Math.abs(x);
  if (size <= knee) return x;
  return Math.sign(x) * (knee + (1 - knee) * Math.tanh((size - knee) / (1 - knee)));
}

/**
 * The run cycle at `cycle` (0-1, one stride of each leg): `effort` 1 for a full run, less
 * for a trot or a jog; `metres` the ground a whole cycle covers, so the planted foot keeps
 * its place on the ground while the body goes over it.
 */
export function runPose(cycle: number, effort: number, metres = 3.6): Pose {
  const stance = stanceShare(effort);
  const reach = (stance * metres) / 2;
  const lift = 0.12 + 0.26 * effort;
  const left = footAlong(cycle, reach, stance, lift);
  const right = footAlong(cycle + 0.5, reach, stance, lift);
  // The arms swing against the legs: the right hand forward with the left foot.
  // (Eased toward its ends rather than cut off: the foot's swing goes past `reach`, and a
  // hard stop there would jerk the hands.)
  const arm = softLimit(left.v / Math.max(0.05, reach));
  const swing = 0.16 + 0.24 * effort;
  // Lowest as each foot takes the weight, highest in the air between.
  const bob = Math.cos(Math.PI * 4 * (cycle - stance / 2));
  return {
    pelvis: v(0, 0.04 * effort, 0.88 - 0.05 * effort - 0.04 * bob * effort),
    lean: 0.08 + 0.24 * effort,
    side: 0,
    hipYaw: -0.12 * arm * effort,
    twist: 0.24 * arm * effort,
    headTurn: 0,
    headUp: 0.1 * effort,
    footL: v(-0.11, left.v, left.w),
    footR: v(0.11, right.v, right.w),
    // Each hand rises as it comes forward (squared, so it leaves the bottom smoothly).
    handL: v(-0.24, 0.12 - arm * swing, 1.04 + Math.max(0, -arm) ** 2 * 0.14 * effort),
    handR: v(0.24, 0.12 + arm * swing, 1.04 + Math.max(0, arm) ** 2 * 0.14 * effort),
    bat: null,
  };
}

/** Side steps (a shuffle), `cycle` 0-1. */
export function shufflePose(cycle: number): Pose {
  const s = Math.sin(cycle * Math.PI * 2);
  return {
    ...READY,
    pelvis: v(0, -0.02, 0.84 + Math.abs(s) * 0.03),
    lean: 0.35,
    footL: v(-0.3 - s * 0.12, 0.04, 0.07 + Math.max(0, s) * 0.08),
    footR: v(0.3 - s * 0.12, 0, 0.07 + Math.max(0, -s) * 0.08),
  };
}

// --- Fielding -----------------------------------------------------------------------------

const FIELD_LOW = pose({
  pelvis: v(0, 0.02, 0.6),
  lean: 0.95,
  headUp: -0.2,
  handL: v(-0.08, 0.72, 0.1),
  handR: v(0.12, 0.66, 0.2),
  footL: v(-0.28, 0.3, 0.07),
  footR: v(0.3, -0.12, 0.07),
});
const FIELD_UP = pose({
  pelvis: v(0, 0.02, 0.86),
  lean: 0.3,
  handL: v(-0.05, 0.38, 1.18),
  handR: v(0.08, 0.34, 1.2),
  footL: v(-0.25, 0.22, 0.07),
  footR: v(0.28, -0.08, 0.07),
});

/** Down for a ground ball as it comes in (the glove is down as the move starts: the last
 * steps bring it there) and up with it (phase 0-1). */
export const fieldPose = (phase: number) =>
  track(
    [
      [0, FIELD_LOW],
      [0.4, FIELD_LOW],
      [1, FIELD_UP],
    ],
    phase,
  );

/** The ball off the glove: a scramble for it. */
export const bobblePose = (phase: number) =>
  track(
    [
      [0, FIELD_LOW],
      [0.3, pose({ ...FIELD_LOW, handL: v(-0.2, 0.5, 0.55), lean: 0.7 })],
      [0.7, pose({ ...FIELD_LOW, handR: v(0.05, 0.85, 0.08), lean: 1.05 })],
      [1, FIELD_UP],
    ],
    phase,
  );

/** A catch at the chest. */
export const CATCH = pose({
  pelvis: v(0, 0, 0.95),
  lean: 0.08,
  handL: v(-0.06, 0.46, 1.32),
  handR: v(0.1, 0.42, 1.26),
  footL: v(-0.18, 0.12, 0.07),
  footR: v(0.16, -0.06, 0.07),
});

/** A catch overhead, on the toes. */
export const CATCH_HIGH = pose({
  pelvis: v(0, 0, 1.0),
  lean: -0.06,
  headUp: 0.4,
  handL: v(-0.1, 0.26, 2.08),
  handR: v(0.12, 0.2, 1.92),
  footL: v(-0.14, 0.05, 0.1),
  footR: v(0.14, -0.05, 0.1),
});

/** A dive: launch, then flat out along the ground. */
export const divePose = (phase: number) =>
  track(
    [
      [0, pose({ ...READY, lean: 0.6 })],
      [
        0.35,
        pose({
          pelvis: v(0, 0.3, 0.7),
          lean: 1.2,
          handL: v(-0.12, 1.4, 0.9),
          handR: v(0.12, 1.3, 0.85),
          footL: v(-0.12, -0.45, 0.3),
          footR: v(0.15, -0.2, 0.07),
        }),
      ],
      [
        0.6,
        pose({
          pelvis: v(0, 0.2, 0.24),
          lean: 1.5,
          headUp: 0.6,
          handL: v(-0.12, 1.32, 0.3),
          handR: v(0.16, 1.18, 0.24),
          footL: v(-0.16, -0.92, 0.14),
          footR: v(0.18, -0.86, 0.2),
        }),
      ],
      [
        1,
        pose({
          pelvis: v(0, 0.2, 0.22),
          lean: 1.52,
          headUp: 0.5,
          handL: v(-0.14, 1.3, 0.22),
          handR: v(0.18, 1.1, 0.16),
          footL: v(-0.16, -0.94, 0.1),
          footR: v(0.18, -0.9, 0.12),
        }),
      ],
    ],
    phase,
  );

/** Getting up after a dive or a slide (phase 0-1). */
export const getUpPose = (from: Pose, phase: number) =>
  track(
    [
      [0, from],
      [
        0.5,
        pose({
          pelvis: v(0, 0.1, 0.5),
          lean: 0.6,
          footL: v(-0.2, 0.25, 0.07),
          footR: v(0.25, -0.15, 0.07),
          handL: v(-0.3, 0.5, 0.2),
          handR: v(0.3, 0.4, 0.25),
        }),
      ],
      [1, STAND],
    ],
    phase,
  );

/** Where in the throw (0-1) the ball leaves the hand. */
export const THROW_RELEASE = 0.55;

/** The throw, glove side to the target (phase 0-1: gather, stride, release at
 * THROW_RELEASE, follow-through). */
export const throwPose = (phase: number) =>
  track(
    [
      [0, CATCH],
      [
        0.3,
        pose({
          pelvis: v(0, -0.05, 0.9),
          lean: 0.02,
          hipYaw: -1.2,
          twist: -0.35,
          headTurn: 1.45,
          handL: v(-0.1, 0.45, 1.38),
          handR: v(0.34, -0.55, 1.5),
          footL: v(-0.04, 0.42, 0.16),
          footR: v(0.06, -0.12, 0.07),
        }),
      ],
      [
        THROW_RELEASE,
        pose({
          pelvis: v(0, 0.3, 0.84),
          lean: 0.35,
          hipYaw: -0.05,
          twist: 0.35,
          handL: v(-0.38, 0.05, 1.05),
          handR: v(0.12, 0.6, 1.62),
          footL: v(-0.06, 0.72, 0.07),
          footR: v(0.08, -0.2, 0.1),
        }),
      ],
      [
        0.8,
        pose({
          pelvis: v(0, 0.42, 0.8),
          lean: 0.62,
          hipYaw: 0.2,
          twist: 0.45,
          handL: v(-0.32, 0.25, 0.85),
          handR: v(-0.28, 0.55, 0.78),
          footL: v(-0.06, 0.74, 0.07),
          footR: v(0.12, 0.05, 0.3),
        }),
      ],
      [
        1,
        pose({
          pelvis: v(0, 0.45, 0.94),
          lean: 0.12,
          footL: v(-0.12, 0.72, 0.07),
          footR: v(0.2, 0.55, 0.07),
        }),
      ],
    ],
    phase,
  );

/** A tag: down at the bag with the glove. */
export const TAG = pose({
  pelvis: v(0, 0, 0.66),
  lean: 0.85,
  headUp: -0.2,
  handL: v(-0.1, 0.6, 0.18),
  handR: v(0.12, 0.45, 0.42),
  footL: v(-0.3, 0.12, 0.07),
  footR: v(0.32, -0.06, 0.07),
});

/** The first baseman's stretch for a throw: a foot on the bag, the glove reaching out. */
export const STRETCH = pose({
  pelvis: v(0, 0.3, 0.74),
  lean: 0.52,
  handL: v(-0.05, 1.22, 1.02),
  handR: v(0.2, 0.62, 0.95),
  footL: v(-0.14, 0.86, 0.07),
  footR: v(0.12, -0.12, 0.07),
});

/** A feet-first slide into the bag. */
export const slidePose = (phase: number) =>
  track(
    [
      [0, runPose(0.25, 1)],
      [
        0.3,
        pose({
          pelvis: v(0, 0.1, 0.45),
          lean: -0.6,
          handL: v(-0.35, -0.1, 0.95),
          handR: v(0.35, -0.1, 0.95),
          footL: v(-0.1, 0.8, 0.25),
          footR: v(0.15, 0.4, 0.15),
        }),
      ],
      [
        0.6,
        pose({
          pelvis: v(0, 0, 0.26),
          lean: -1.2,
          headUp: 0.5,
          handL: v(-0.38, -0.25, 0.7),
          handR: v(0.34, -0.2, 0.8),
          footL: v(-0.08, 0.98, 0.1),
          footR: v(0.16, 0.48, 0.14),
        }),
      ],
      [
        1,
        pose({
          pelvis: v(0, 0, 0.26),
          lean: -1.15,
          headUp: 0.5,
          handL: v(-0.38, -0.25, 0.68),
          handR: v(0.34, -0.2, 0.78),
          footL: v(-0.08, 0.98, 0.1),
          footR: v(0.16, 0.48, 0.14),
        }),
      ],
    ],
    phase,
  );

// --- At the plate -------------------------------------------------------------------------

/*
 * The batter faces the plate: for a right-handed batter, ahead (v) is across the plate
 * toward first base's side, the left (−u) is toward the pitcher.
 */
const STANCE = pose({
  pelvis: v(0, -0.02, 0.9),
  lean: 0.2,
  headTurn: 1.3,
  handL: v(0.1, 0.22, 1.4),
  handR: v(0.14, 0.2, 1.36),
  footL: v(-0.38, 0.04, 0.07),
  footR: v(0.38, 0, 0.07),
  bat: v(0.36, -0.16, 0.92),
});
const LOAD = pose({
  ...STANCE,
  pelvis: v(0.04, -0.02, 0.9),
  hipYaw: -0.18,
  twist: -0.1,
  handL: v(0.22, 0.12, 1.44),
  handR: v(0.26, 0.1, 1.4),
  footL: v(-0.42, 0.05, 0.18),
  bat: v(0.52, -0.3, 0.8),
});
const CONTACT_POSE = pose({
  pelvis: v(-0.1, 0.02, 0.86),
  lean: 0.24,
  hipYaw: 1.05,
  twist: 0.42,
  headTurn: 0.6,
  handL: v(-0.08, 0.46, 1.0),
  handR: v(-0.02, 0.44, 1.02),
  footL: v(-0.62, 0.06, 0.07),
  footR: v(0.36, 0, 0.1),
  bat: v(-0.7, 0.71, -0.06),
});
const FOLLOW = pose({
  pelvis: v(-0.16, 0.02, 0.9),
  lean: 0.12,
  hipYaw: 1.45,
  twist: 0.85,
  headTurn: 0.2,
  handL: v(-0.38, 0.1, 1.42),
  handR: v(-0.3, 0.14, 1.38),
  footL: v(-0.62, 0.06, 0.07),
  footR: v(0.3, 0.05, 0.14),
  bat: v(0.45, -0.72, 0.52),
});

/** The swing: stance (0), load (0.3), contact (0.5), follow-through (0.75 to 1). A check
 * swing (`checked`) stops short. */
export function swingPose(phase: number, checked = false): Pose {
  if (checked)
    return track(
      [
        [0, STANCE],
        [0.3, LOAD],
        [
          0.45,
          pose({
            ...LOAD,
            hipYaw: 0.35,
            footL: v(-0.58, 0.06, 0.07),
            handL: v(0.05, 0.3, 1.25),
            handR: v(0.1, 0.28, 1.22),
            bat: v(-0.1, 0.25, 0.95),
          }),
        ],
        [1, STANCE],
      ],
      phase,
    );
  return track(
    [
      [0, STANCE],
      [SWING_LOAD, LOAD],
      [SWING_CONTACT, CONTACT_POSE],
      [0.75, FOLLOW],
      [1, FOLLOW],
    ],
    phase,
  );
}

/** The swing's clock: a whole swing (phase 0-1) takes SWING_SECONDS; loaded at SWING_LOAD,
 * the bat meets the ball at SWING_CONTACT. */
export const SWING_SECONDS = 0.9;
export const SWING_LOAD = 0.3;
export const SWING_CONTACT = 0.5;

/** Taking a pitch: a stride and a look, the bat staying back. */
export const takePose = (phase: number) =>
  track(
    [
      [0, STANCE],
      [0.3, LOAD],
      [0.5, pose({ ...LOAD, footL: v(-0.55, 0.06, 0.07), pelvis: v(-0.04, -0.02, 0.88) })],
      [1, STANCE],
    ],
    phase,
  );

/** Squared around to bunt. */
export const BUNT = pose({
  pelvis: v(-0.05, 0, 0.82),
  lean: 0.35,
  hipYaw: 1.25,
  twist: 0.2,
  headTurn: 0.1,
  handL: v(-0.12, 0.3, 1.06),
  handR: v(-0.14, 0.62, 1.05),
  footL: v(-0.38, 0.2, 0.07),
  footR: v(0.3, 0.12, 0.07),
  bat: v(0.0, 1, 0.08),
});

export const STANCE_POSE = STANCE;

// --- The pitcher ----------------------------------------------------------------------

const SET = pose({
  pelvis: v(0, -0.06, 0.97),
  hipYaw: -1.3,
  twist: -0.1,
  headTurn: 1.3,
  handL: v(-0.02, 0.1, 1.22),
  handR: v(0.02, 0.08, 1.2),
  footL: v(0.02, 0.32, 0.07),
  footR: v(0.04, -0.14, 0.07),
});
const KICK = pose({
  pelvis: v(0, -0.08, 0.98),
  lean: -0.06,
  hipYaw: -1.5,
  twist: -0.2,
  headTurn: 1.5,
  handL: v(-0.02, 0.05, 1.3),
  handR: v(0.02, 0.03, 1.28),
  footL: v(0.18, 0.1, 0.62),
  footR: v(0.04, -0.14, 0.07),
});
const STRIDE = pose({
  pelvis: v(0, 0.42, 0.78),
  lean: 0.1,
  hipYaw: -0.7,
  twist: -0.55,
  headTurn: 0.9,
  handL: v(-0.1, 1.0, 1.38),
  handR: v(0.46, -0.48, 1.5),
  footL: v(-0.12, 1.32, 0.07),
  footR: v(0.04, -0.12, 0.07),
});
const RELEASE = pose({
  pelvis: v(0, 0.72, 0.76),
  lean: 0.55,
  hipYaw: 0.1,
  twist: 0.4,
  headTurn: 0,
  handL: v(-0.34, 0.62, 1.0),
  handR: v(0.12, 1.25, 1.72),
  footL: v(-0.12, 1.34, 0.07),
  footR: v(0.12, -0.05, 0.12),
});
const FINISH = pose({
  pelvis: v(0, 0.92, 0.72),
  lean: 0.85,
  hipYaw: 0.25,
  twist: 0.4,
  handL: v(-0.36, 0.8, 0.78),
  handR: v(-0.34, 1.12, 0.62),
  footL: v(-0.12, 1.34, 0.07),
  footR: v(0.34, 0.1, 0.55),
});
const FIELDING = pose({
  pelvis: v(0, 1.0, 0.86),
  lean: 0.32,
  handL: v(-0.22, 1.38, 1.0),
  handR: v(0.2, 1.36, 1.0),
  footL: v(-0.22, 1.32, 0.07),
  footR: v(0.32, 1.08, 0.07),
});

/** The delivery from the set (phase 0-1): the leg kick by 0.35, the stride by 0.66, the
 * release at RELEASE_PHASE, the follow-through and the fielding position. */
export const RELEASE_PHASE = 0.74;
/** Where in the delivery the stride foot comes down. */
export const PLANT_PHASE = 0.64;
export const pitchPose = (phase: number) =>
  track(
    [
      [0, SET],
      [0.12, SET],
      [0.38, KICK],
      [PLANT_PHASE, STRIDE],
      [RELEASE_PHASE, RELEASE],
      [0.86, FINISH],
      [1, FIELDING],
    ],
    phase,
  );

export const PITCHER_SET = SET;
export const PITCHER_FIELDING = FIELDING;

// --- Umpires and coaches ----------------------------------------------------------------

/** Out: the right fist hammered up. */
export const callOutPose = (phase: number) =>
  track(
    [
      [0, STAND],
      [0.25, pose({ handR: v(0.28, 0.3, 1.3), lean: 0.1 })],
      [0.45, pose({ handR: v(0.3, 0.32, 1.95), lean: -0.02, side: -0.05 })],
      [0.6, pose({ handR: v(0.32, 0.5, 1.7), lean: 0.08 })],
      [1, pose({ handR: v(0.32, 0.5, 1.72), lean: 0.08 })],
    ],
    phase,
  );

/** Safe: both arms swept out flat. */
export const callSafePose = (phase: number) =>
  track(
    [
      [0, STAND],
      [
        0.3,
        pose({
          pelvis: v(0, 0, 0.88),
          lean: 0.3,
          handL: v(-0.1, 0.4, 1.2),
          handR: v(0.1, 0.4, 1.2),
        }),
      ],
      [
        0.55,
        pose({
          pelvis: v(0, 0, 0.86),
          lean: 0.3,
          handL: v(-0.78, 0.18, 1.3),
          handR: v(0.78, 0.18, 1.3),
          footL: v(-0.3, 0, 0.07),
          footR: v(0.3, 0, 0.07),
        }),
      ],
      [
        1,
        pose({
          pelvis: v(0, 0, 0.86),
          lean: 0.3,
          handL: v(-0.78, 0.18, 1.3),
          handR: v(0.78, 0.18, 1.3),
          footL: v(-0.3, 0, 0.07),
          footR: v(0.3, 0, 0.07),
        }),
      ],
    ],
    phase,
  );

/** A strike: the plate umpire rises and punches. */
export const strikeCallPose = (phase: number) =>
  track(
    [
      [0, UMPIRE_SET],
      [
        0.35,
        pose({
          pelvis: v(0, -0.05, 0.92),
          lean: 0.12,
          handR: v(0.3, 0.1, 1.3),
          handL: v(-0.25, 0.05, 0.92),
        }),
      ],
      [
        0.6,
        pose({
          pelvis: v(0, -0.05, 0.95),
          lean: 0.05,
          side: -0.08,
          handR: v(0.62, 0.25, 1.45),
          handL: v(-0.25, 0.05, 0.92),
        }),
      ],
      [1, STAND],
    ],
    phase,
  );

/** The home-run sign: a finger circling overhead. */
export function homeRunSignPose(time: number): Pose {
  const angle = time * Math.PI * 2 * 1.6;
  return pose({
    headUp: 0.3,
    handR: v(0.12 + Math.cos(angle) * 0.12, 0.1 + Math.sin(angle) * 0.12, 2.12),
  });
}

/** The third-base coach sending a runner home: the arm windmilling. */
export function wavePose(time: number): Pose {
  const angle = time * Math.PI * 2 * 1.4;
  return pose({
    pelvis: v(0, 0, 0.9),
    lean: 0.15,
    handR: v(0.35, Math.sin(angle) * 0.5, 1.45 + Math.cos(angle) * 0.42),
    handL: v(-0.25, 0.2, 1.0),
    footL: v(-0.25, 0.1, 0.07),
    footR: v(0.25, -0.1, 0.07),
  });
}

/** Arms up, a little bounce. */
export function celebratePose(time: number): Pose {
  const bounce = Math.abs(Math.sin(time * Math.PI * 2 * 1.2));
  return pose({
    pelvis: v(0, 0, 0.97 + bounce * 0.05),
    lean: -0.05,
    headUp: 0.25,
    handL: v(-0.34, 0.12, 1.95 + bounce * 0.12),
    handR: v(0.34, 0.12, 1.95 + bounce * 0.12),
  });
}

/** Still poses by action, for the actions that are not animated cycles. */
export const STILL: Partial<Record<Action, Pose>> = {
  stand: STAND,
  ready: READY,
  lead: LEAD,
  crouch: CROUCH,
  catch: CATCH,
  catchHigh: CATCH_HIGH,
  tag: TAG,
  stretch: STRETCH,
  watch: WATCH,
  bunt: BUNT,
};
