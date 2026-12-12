import { mixPose, type Pose, type V3 } from './poses';
import type { Routine } from './style';

/*
 * The habits before an at-bat's first pitch (each player's own: style.ts `routine`). The
 * batter's in the close-up as the batter steps in: a tap of the plate with the bat, a
 * practice swing or two, a hand to the helmet or the batting gloves, then the stance. The
 * pitcher's on the battery camera once the close-up ends: a hand to the cap, a wipe of the
 * brow or a tug at the sleeve, a nod at the sign, then the set. Every habit leaves the pose
 * it starts from and comes back to it, so the delivery and the stance go on unbroken.
 */

/** The close-up of the batter ends this long (seconds) before the first pitch's delivery:
 * the pitcher's habits play out on the battery camera from there. */
export const ROUTINE_LEAD = 0.9;

const v = (u: number, vv: number, w: number): V3 => ({ u, v: vv, w });
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => {
  const k = clamp01(value);
  return k * k * (3 - 2 * k);
};
/** Up over the first `rise` of a habit, held, down over its last `fall`. */
const bump = (k: number, rise = 0.3, fall = 0.3) =>
  k <= 0 || k >= 1 ? 0 : Math.min(smooth(k / rise), smooth((1 - k) / fall));

// --- The batter (a right-handed batter's; mirrored for a left-handed one) ------------------

/** The bat's end down on the plate in front, the batter leaning over it. */
const TAP: Partial<Pose> = {
  lean: 0.38,
  headTurn: 0.2,
  headUp: -0.45,
  handL: v(0.02, 0.3, 0.9),
  handR: v(0.07, 0.3, 0.86),
  bat: v(0.02, 0.32, -0.95),
  grip: 0,
};
/** The top hand up to the helmet, the bat in the other. */
const HELMET: Partial<Pose> = {
  headTurn: 0.9,
  handL: v(0.06, 0.18, 1.2),
  handR: v(0.03, 0.06, 1.8),
  bat: v(0.12, -0.25, 0.96),
  grip: -1,
};
/** The batting gloves' straps pulled tight, the bat tucked under the arm. */
const GLOVES: Partial<Pose> = {
  headTurn: 0.25,
  headUp: -0.35,
  lean: 0.12,
  handL: v(-0.04, 0.3, 1.02),
  handR: v(0.05, 0.32, 1.05),
  bat: v(0.25, -0.05, -0.97),
  grip: -1,
};

interface Habit {
  length: number;
  at: (k: number) => { pose: Pose; busy: number };
}

/** How long the batter's habits may take (seconds): the close-up opens about 2.05 s before
 * the first delivery, and the habits are done 0.1 s before it hands over. */
export const HABIT_TIME = 1.0;
/** When they are done (seconds from the delivery). */
const HABITS_END = -ROUTINE_LEAD - 0.1;

/** A practice swing's swing (0-1 of it) to the swing's phase: from the load to the finish,
 * eased in and out but never quicker than a real swing. */
const practice = (k: number) => 0.3 + 0.48 * (0.5 * clamp01(k) + 0.5 * smooth(k));

/** The habits that fit in the close-up: all of them when they do, otherwise a different few
 * each at-bat (`turn`), kept in their order. */
function fit(habits: readonly Habit[], turn: number): Habit[] {
  const total = habits.reduce((sum, habit) => sum + habit.length, 0);
  if (total <= HABIT_TIME + 1e-9) return [...habits];
  const first = Math.abs(Math.floor(turn)) % habits.length;
  const picked = new Set<number>();
  let used = 0;
  for (let step = 0; step < habits.length; step++) {
    const index = (first + step) % habits.length;
    const length = habits[index]!.length;
    if (used + length > HABIT_TIME + 1e-9) continue;
    picked.add(index);
    used += length;
  }
  return habits.filter((_, index) => picked.has(index));
}

/**
 * The batter at `tau` (seconds from the delivery, before the first pitch), from `stance`
 * (the batter's own) and `swing` (the batter's swing at a phase): the habits that fit in
 * the close-up (a different few each at-bat, `turn`, when they do not all fit), done a
 * moment before it ends. `busy` is how much of a habit is under way (0-1): the waggle and
 * the stance's own touches wait for it.
 */
export function batterRoutine(
  routine: Routine,
  tau: number,
  stance: Pose,
  swing: (phase: number) => Pose,
  turn = 0,
): { pose: Pose; busy: number } {
  if (tau >= HABITS_END) return { pose: stance, busy: 0 };
  const habits: Habit[] = [];
  if (routine.tap)
    habits.push({
      length: 0.5,
      at: (k) => {
        const weight = bump(k, 0.4, 0.4);
        // Two light taps while it is down.
        const tap = Math.max(0, Math.sin(clamp01((k - 0.3) / 0.4) * Math.PI * 2)) * 0.05;
        const down = { ...stance, ...TAP, handL: v(0.02, 0.3, 0.9 + tap) } as Pose;
        return { pose: mixPose(stance, down, weight), busy: weight };
      },
    });
  for (let index = 0; index < routine.swings; index++)
    habits.push({
      length: 0.98,
      at: (k) => {
        // Into the load, a swing no quicker than a real one, then the bat back round.
        const load = 0.12;
        const through = 0.7;
        if (k < load) return { pose: mixPose(stance, swing(0.3), smooth(k / load)), busy: 1 };
        if (k < through) return { pose: swing(practice((k - load) / (through - load))), busy: 1 };
        const back = smooth((k - through) / (1 - through));
        return { pose: mixPose(swing(0.78), stance, back), busy: 1 - back };
      },
    });
  if (routine.touch)
    habits.push({
      length: 0.5,
      at: (k) => {
        const weight = bump(k, 0.4, 0.4);
        const touch = { ...stance, ...(routine.touch === 'helmet' ? HELMET : GLOVES) } as Pose;
        return { pose: mixPose(stance, touch, weight), busy: weight };
      },
    });
  const shown = fit(habits, turn);
  let start = HABITS_END - shown.reduce((sum, habit) => sum + habit.length, 0);
  for (const habit of shown) {
    if (tau >= start && tau < start + habit.length) return habit.at((tau - start) / habit.length);
    start += habit.length;
  }
  return { pose: stance, busy: 0 };
}

// --- The pitcher (a right-hander's; mirrored for a left-hander) ----------------------------

/** On the rubber looking in for the sign, the hands apart. */
const LOOKING_IN: Partial<Pose> = {
  lean: 0.1,
  handL: v(-0.18, 0.14, 1.02),
  handR: v(0.3, -0.04, 0.9),
};
const GESTURES: Record<NonNullable<Routine['gesture']>, (k: number) => Partial<Pose>> = {
  // The throwing hand to the cap's brim.
  cap: () => ({ handR: v(0.04, 0.12, 1.76), headUp: -0.1 }),
  // The forearm across the brow.
  brow: (k) => ({ handR: v(0.14 - 0.26 * k, 0.12, 1.68), headUp: -0.12 }),
  // The glove hand tugs at the throwing arm's sleeve.
  sleeve: () => ({ handL: v(0.08, -0.12, 1.42), headTurn: 1.0 }),
};

/** When the pitcher's gesture starts (seconds from the delivery: as the battery camera
 * comes on) and how long it takes. */
const GESTURE_AT = -ROUTINE_LEAD + 0.02;
const GESTURE_TIME = 0.5;

/** The pitcher at `tau` (before the at-bat's first delivery), coming to `set` (the
 * pitcher's own) by the delivery: looking in, the gesture, a nod at the sign, the set. */
export function pitcherRoutine(routine: Routine, tau: number, set: Pose): Pose {
  const lookingIn = { ...set, ...LOOKING_IN } as Pose;
  const gesture = routine.gesture;
  const k = (tau - GESTURE_AT) / GESTURE_TIME;
  let pose = lookingIn;
  if (gesture && k > 0 && k < 1)
    pose = mixPose(lookingIn, { ...lookingIn, ...GESTURES[gesture](k) } as Pose, bump(k, 0.4, 0.4));
  if (routine.nod) {
    const nod = clamp01((tau + 0.4) / 0.24);
    if (nod > 0 && nod < 1)
      pose = { ...pose, headUp: pose.headUp - 0.22 * Math.sin(nod * Math.PI) };
  }
  return mixPose(pose, set, smooth((tau + 0.3) / 0.24));
}
