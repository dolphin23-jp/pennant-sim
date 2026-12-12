import type { ReplayPitch } from '../pitchReplay';
import { buildSkeleton } from './figures';
import { MOUND, type P2, type P3 } from './fieldGeometry';
import {
  DELIVERY_PLAIN,
  RELEASE_PHASE,
  deliveryPose,
  mirrorPose,
  type DeliveryForm,
} from './poses';

/*
 * One pitch of the broadcast, start to finish: the delivery from the set, the ball out of
 * the pitcher's hand along a path that breaks like its pitch type, and where it ends (the
 * catcher's mitt, a foul back over the net, the bat). Times are seconds at 1×, from the
 * start of the delivery.
 */

/** The delivery's length, and the release in it. */
export const DELIVERY = 1.05;
export const RELEASE_TIME = DELIVERY * RELEASE_PHASE;

/** The pitcher's spot: the right foot on the rubber, facing the plate. */
export const RUBBER: P2 = { x: 0, y: MOUND.y - 0.3 };
export const TO_PLATE: P2 = { x: 0, y: -1 };

/** Who is throwing: the delivery's form and the body's size (style.ts). */
export interface Pitcher {
  form: DeliveryForm;
  size: number;
}

export const PLAIN_PITCHER: Pitcher = { form: DELIVERY_PLAIN, size: 1 };

/** Where the ball leaves the hand (the delivery's own hand at release, at the pitcher's own
 * arm slot and size). */
export function releasePoint(throws: 'R' | 'L', pitcher: Pitcher = PLAIN_PITCHER): P3 {
  const pose = deliveryPose(RELEASE_PHASE, pitcher.form);
  const skeleton = buildSkeleton(
    throws === 'L' ? mirrorPose(pose) : pose,
    RUBBER,
    TO_PLATE,
    pitcher.size,
  );
  const hand = throws === 'L' ? skeleton.handL : skeleton.handR;
  return { x: hand.x, y: hand.y - 0.1, z: hand.z + 0.05 };
}

/** Where a pitch crosses the front of the plate: zone units to metres. */
export function platePoint(pitch: Pick<ReplayPitch, 'x' | 'z'>, front = 0.2): P3 {
  return { x: pitch.x * 0.25, y: front, z: 0.78 + pitch.z * 0.28 };
}

/** Seconds from the hand to the plate. */
export const flightTime = (kmh: number) => 16.8 / ((Math.max(80, kmh) / 3.6) * 0.94);

/** How a pitch type bends: sideways toward the glove side (+) and the drop beyond gravity,
 * in metres at the midpoint. */
const BREAK: Record<string, { side: number; drop: number }> = {
  直球: { side: 0, drop: -0.18 },
  スライダー: { side: 0.32, drop: 0.08 },
  カーブ: { side: 0.22, drop: 0.42 },
  フォーク: { side: 0, drop: 0.34 },
  チェンジアップ: { side: -0.12, drop: 0.22 },
  シュート: { side: -0.26, drop: 0.06 },
  カットボール: { side: 0.14, drop: 0 },
  シンカー: { side: -0.22, drop: 0.24 },
};

export interface PitchPath {
  release: P3;
  plate: P3;
  /** Seconds from release to the plate. */
  flight: number;
  /** How far the path bows out at its middle (metres): up under gravity and the pitch's
   * drop, sideways against its break (it starts out to the arm side and comes back). */
  bow: P3;
}

export function pitchPath(
  pitch: ReplayPitch,
  throws: 'R' | 'L',
  inPlay = false,
  pitcher: Pitcher = PLAIN_PITCHER,
): PitchPath {
  const release = releasePoint(throws, pitcher);
  const plate = platePoint(pitch, inPlay ? 0.7 : 0.2);
  const plain = BREAK[pitch.type] ?? { side: 0.1, drop: 0.1 };
  // From a lower arm the pitches run more sideways, and the submarine's sink less (they
  // come up from below); from over the top they drop more.
  const low = Math.max(0, pitcher.form.slot - 1);
  const over = Math.max(0, 1 - pitcher.form.slot);
  const shape = {
    side: plain.side * (1 + 0.2 * low),
    drop: plain.drop - 0.06 * Math.max(0, low - 1) + 0.05 * over,
  };
  const flight = flightTime(pitch.kmh);
  // The glove side of a right-hander is toward first base (+x from the catcher's view).
  const glove = throws === 'R' ? 1 : -1;
  return {
    release,
    plate,
    flight,
    bow: {
      x: -shape.side * glove * 0.55,
      y: 0,
      z: (0.5 * 9.8 * flight * flight) / 4 + shape.drop * 0.5,
    },
  };
}

/** The ball along a pitch's path, `s` 0 (release) to 1 (the plate). */
export function alongPitch(path: PitchPath, s: number): P3 {
  const { release, plate, bow } = path;
  const arc = 4 * s * (1 - s);
  return {
    x: release.x + (plate.x - release.x) * s + bow.x * arc,
    y: release.y + (plate.y - release.y) * s,
    z: release.z + (plate.z - release.z) * s + bow.z * arc,
  };
}
