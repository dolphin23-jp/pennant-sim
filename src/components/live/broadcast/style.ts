import { hashSeed, seededRandom } from '../../../engine/random';
import type { PlayerParams } from '../../../engine';
import type { Pose } from './poses';

/*
 * Each player moves a little their own way: a body a little bigger or smaller, a batting
 * stance (wide or narrow, crouched or upright, hands high or low, open or closed), how deep
 * the fielder sets, how the arms swing and the body leans in a run, how high the pitcher's
 * knee comes up. Drawn from the player (the same every game) and from the ratings where
 * they say something: a power hitter stands wider and lower, a fast runner pumps the arms.
 */

export interface Style {
  /** Body size (1: the standard figure). The battery and the batter keep 1: the pitch and
   * the swing are measured to their bodies. */
  size: number;
  /** Batting stance: feet apart (+ wider, metres), hips lower (metres), hands higher
   * (metres), hips turned open (radians), the bat laid flatter (0-1). */
  width: number;
  crouch: number;
  hands: number;
  open: number;
  flat: number;
  /** A fielder's set: how much deeper (0-1). */
  ready: number;
  /** Running: the arms' swing (1 standard) and the lean forward (radians). */
  arms: number;
  lean: number;
  /** The pitcher's knee lift (1 standard). */
  kick: number;
}

export const PLAIN: Style = {
  size: 1,
  width: 0,
  crouch: 0,
  hands: 0,
  open: 0,
  flat: 0,
  ready: 0,
  arms: 1,
  lean: 0,
  kick: 1,
};

/** 0-1 from a rating (ratings run about 1-100), 0.5 without one. */
const share = (rating: number | undefined) =>
  rating === undefined ? 0.5 : Math.min(1, Math.max(0, (rating - 20) / 70));

/** The style of a player (`key`: the player's id, or the team and position without one). */
export function styleFor(
  key: string,
  ratings?: Partial<PlayerParams>,
  options: { keepSize?: boolean } = {},
): Style {
  const rng = seededRandom(hashSeed(`style:${key}`));
  const spread = (low: number, high: number) => low + (high - low) * rng();
  const power = share(ratings?.pw);
  const speed = share(ratings?.sp);
  const size = spread(0.94, 1.07) + (power - 0.5) * 0.03;
  return {
    size: options.keepSize ? 1 : size,
    width: spread(-0.06, 0.06) + (power - 0.5) * 0.08,
    crouch: Math.max(0, spread(-0.02, 0.07) + (power - 0.5) * 0.04),
    hands: spread(-0.07, 0.09),
    open: spread(-0.12, 0.2),
    flat: rng() < 0.25 ? spread(0.3, 0.8) : 0,
    ready: spread(0, 1),
    arms: spread(0.85, 1.15) + (speed - 0.5) * 0.2,
    lean: spread(-0.04, 0.06) + (speed - 0.5) * 0.04,
    kick: spread(0.8, 1.2),
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** The batting stance of a style over the standard one, by `weight` (1 set, 0 swinging). */
export function styledStance(pose: Pose, style: Style, weight: number): Pose {
  if (weight <= 0) return pose;
  const half = (style.width / 2) * weight;
  const footL = { ...pose.footL, u: pose.footL.u - half };
  const footR = { ...pose.footR, u: pose.footR.u + half };
  const up = style.hands * weight;
  const bat = pose.bat
    ? { ...pose.bat, w: lerp(pose.bat.w, pose.bat.w * 0.35, style.flat * weight) }
    : null;
  return {
    ...pose,
    pelvis: { ...pose.pelvis, w: pose.pelvis.w - style.crouch * weight },
    hipYaw: pose.hipYaw + style.open * weight,
    footL,
    footR,
    handL: { ...pose.handL, w: pose.handL.w + up - style.crouch * weight * 0.5 },
    handR: { ...pose.handR, w: pose.handR.w + up - style.crouch * weight * 0.5 },
    bat,
  };
}

/** A fielder's set, deeper by the style. */
export function styledReady(pose: Pose, style: Style, weight = 1): Pose {
  const deeper = style.ready * weight;
  if (deeper <= 0) return pose;
  return {
    ...pose,
    pelvis: { ...pose.pelvis, w: pose.pelvis.w - 0.07 * deeper },
    lean: pose.lean + 0.12 * deeper,
    handL: { ...pose.handL, w: pose.handL.w - 0.06 * deeper },
    handR: { ...pose.handR, w: pose.handR.w - 0.06 * deeper },
  };
}

/** A run by the style: the arms' swing and the lean (`weight`: how much of a run it is). */
export function styledRun(pose: Pose, style: Style, weight = 1): Pose {
  if (weight <= 0) return pose;
  const arms = lerp(1, style.arms, weight);
  return {
    ...pose,
    lean: pose.lean + style.lean * weight,
    handL: { ...pose.handL, v: pose.handL.v * arms },
    handR: { ...pose.handR, v: pose.handR.v * arms },
  };
}

/** The pitcher's knee higher or lower in the delivery. */
export function styledKick(pose: Pose, style: Style): Pose {
  if (style.kick === 1) return pose;
  const lift = (foot: Pose['footL']) =>
    foot.w > 0.15 ? { ...foot, w: 0.07 + (foot.w - 0.07) * style.kick } : foot;
  return { ...pose, footL: lift(pose.footL), footR: lift(pose.footR) };
}

/** Who a play's figures are, for their styles. */
export interface StyleCast {
  gameId: string;
  /** The play (a runner's style holds through the play: the log does not say who). */
  index: number;
  batterId?: string;
  pitcherId?: string;
  /** The teams at bat and in the field (the fielders are known by team and position). */
  batting: string;
  fielding: string;
  ratings?: (id: string) => Partial<PlayerParams> | undefined;
}

/**
 * A figure's style in a play. The batter, the pitcher and the catcher keep the standard
 * size (the pitch and the swing are measured to their bodies); the others vary.
 */
export function castStyle(
  cast: StyleCast,
  actor: { id: string; role: string; slot?: string },
): Style {
  const rated = (id: string | undefined) => (id ? cast.ratings?.(id) : undefined);
  if (actor.role === 'batter')
    return styleFor(cast.batterId ?? `${cast.batting}:${cast.index}:batter`, rated(cast.batterId), {
      keepSize: true,
    });
  if (actor.role === 'fielder') {
    if (actor.slot === '投手')
      return styleFor(cast.pitcherId ?? `${cast.fielding}:投手`, rated(cast.pitcherId), {
        keepSize: true,
      });
    return styleFor(`${cast.fielding}:${actor.slot ?? actor.id}`, undefined, {
      keepSize: actor.slot === '捕手',
    });
  }
  if (actor.role === 'runner') return styleFor(`${cast.batting}:${cast.index}:${actor.id}`);
  return styleFor(`${cast.gameId}:${actor.id}`);
}
