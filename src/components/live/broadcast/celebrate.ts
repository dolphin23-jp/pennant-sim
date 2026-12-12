import { batterSpot, type P3 } from './fieldGeometry';
import { STAND, mixPose, type Pose, type V3 } from './poses';
import type { Celebration, HomeRunBat } from './style';

/*
 * A home run, the hitter's own way (style.ts `celebrate`): the bat dropped where the batter
 * stands, tossed aside, or flipped high while the batter stops to watch the ball go; on the
 * way in from third a fist pumped or a finger to the sky; at the plate a stomp on it, a
 * jump onto it, both arms pointed up, or a clap. All of it a right-hander's, mirrored for a
 * left-handed batter.
 */

const v = (u: number, vv: number, w: number): V3 => ({ u, v: vv, w });
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => {
  const k = clamp01(value);
  return k * k * (3 - 2 * k);
};
const bump = (k: number, rise: number, fall: number) =>
  k <= 0 || k >= 1 ? 0 : Math.min(smooth(k / rise), smooth((1 - k) / fall));

/** How long the batter stands and watches before the trot (seconds), by what the batter
 * does with the bat. */
export const ADMIRE: Record<HomeRunBat, number> = { drop: 0, toss: 0.2, flip: 0.75 };

/** When the bat leaves the hands (seconds of the play): the swing's end. */
const LET_GO = 0.3;
const BAT_LENGTH = 0.84;

/** The bat once the swing is over (null while it is still in the hands): lying where the
 * batter dropped it, or on its way there, end over end. */
export function batAfterSwing(
  kind: HomeRunBat,
  side: 'R' | 'L',
  t: number,
): { knob: P3; tip: P3 } | null {
  const box = batterSpot(side);
  const toward = side === 'R' ? 1 : -1;
  // Where it lies: just behind the box for a drop, further off for a toss, a flip's out to
  // the side of the plate.
  const lie = {
    drop: { x: 0.38, y: -1.3, length: 0.1 },
    toss: { x: 1.5, y: -1.2, length: 0.45 },
    flip: { x: 2.4, y: -0.2, length: 1.0 },
  }[kind];
  const centre = { x: box.x + toward * lie.x, y: box.y + lie.y };
  const lying = { x: -toward * 0.45, y: -0.8 };
  const size = Math.hypot(lying.x, lying.y);
  const along = { x: lying.x / size, y: lying.y / size };
  const rest = (z: number) => ({
    knob: { x: centre.x - (along.x * BAT_LENGTH) / 2, y: centre.y - (along.y * BAT_LENGTH) / 2, z },
    tip: { x: centre.x + (along.x * BAT_LENGTH) / 2, y: centre.y + (along.y * BAT_LENGTH) / 2, z },
  });
  if (kind === 'drop')
    return t > 0.42
      ? {
          knob: { x: box.x + toward * 0.6, y: box.y - 0.9, z: 0.035 },
          tip: { x: box.x + toward * 0.15, y: box.y - 1.7, z: 0.035 },
        }
      : null;
  if (t <= LET_GO) return null;
  const k = (t - LET_GO) / lie.length;
  if (k >= 1) return rest(0.035);
  // From the hands at the end of the swing, up and over (a flip goes high), turning end
  // over end, to lie flat.
  const start = { x: box.x + toward * 0.3, y: box.y - 0.15, z: 1.35 };
  const peak = kind === 'flip' ? 3.2 : 0.55;
  const x = start.x + (centre.x - start.x) * k;
  const y = start.y + (centre.y - start.y) * k;
  const z = start.z * (1 - k) + 0.035 * k + 4 * peak * k * (1 - k);
  const turns = kind === 'flip' ? 2 : 1;
  const angle = k * turns * Math.PI * 2;
  const half = BAT_LENGTH / 2;
  const dx = along.x * Math.cos(angle) * half;
  const dy = along.y * Math.cos(angle) * half;
  const dz = Math.sin(angle) * half;
  return {
    knob: { x: x - dx, y: y - dy, z: Math.max(0.035, z - dz) },
    tip: { x: x + dx, y: y + dy, z: Math.max(0.035, z + dz) },
  };
}

/** The trot's last stretch, from third to the plate (`k` 0-1 along it): a fist pumped or a
 * finger pointed to the sky, with the arm that is free. */
export function trotGesture(pose: Pose, kind: Celebration['first'], k: number): Pose {
  if (kind === 'none') return pose;
  const weight = bump((k - 0.3) / 0.6, 0.25, 0.25);
  if (weight <= 0) return pose;
  const hand =
    kind === 'pump'
      ? v(0.3, 0.18, 1.45 + 0.32 * Math.abs(Math.sin(((k - 0.3) / 0.6) * Math.PI * 3)))
      : v(0.16, 0.12, 2.05);
  const raised: Pose = {
    ...pose,
    handR: hand,
    headUp: pose.headUp + (kind === 'point' ? 0.35 : 0.1),
  };
  return mixPose(pose, raised, weight);
}

/** At the plate (`k` 0-1 over the moment there). */
export function homePlatePose(kind: Celebration['home'], k: number): Pose {
  switch (kind) {
    case 'jump': {
      // Up off both feet and down onto the plate, the arms thrown up.
      const air = Math.sin(clamp01((k - 0.1) / 0.6) * Math.PI) * 0.28;
      return {
        ...STAND,
        pelvis: v(0, 0, 0.97 + air),
        footL: v(-0.14, 0, 0.07 + air),
        footR: v(0.14, 0, 0.07 + air),
        handL: v(-0.3, 0.1, 1.85 + air),
        handR: v(0.3, 0.1, 1.85 + air),
        headUp: 0.3,
      };
    }
    case 'point': {
      // Both arms up, a finger to the sky.
      const up = smooth(k / 0.3);
      return mixPose(
        STAND,
        {
          ...STAND,
          lean: -0.08,
          headUp: 0.55,
          handL: v(-0.12, 0.08, 2.1),
          handR: v(0.12, 0.08, 2.1),
        },
        up,
      );
    }
    case 'clap': {
      // Three claps in front of the chest.
      const open = Math.abs(Math.cos(k * Math.PI * 3)) * 0.16;
      return {
        ...STAND,
        headUp: 0.15,
        handL: v(-0.04 - open, 0.32, 1.3),
        handR: v(0.04 + open, 0.32, 1.3),
      };
    }
    default: {
      // A firm step on the plate with the right foot.
      const step = Math.sin(clamp01(k / 0.7) * Math.PI);
      return {
        ...STAND,
        pelvis: v(0, 0.02, 0.97 - 0.04 * step),
        footR: v(0.14, 0.08, 0.07 + 0.18 * step),
        handR: v(0.3, 0.1, 1.1 + 0.35 * smooth((k - 0.4) / 0.4)),
      };
    }
  }
}
