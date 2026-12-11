import { hashSeed, seededRandom } from '../../../engine/random';
import type { Rgb } from './colors';
import { polar, type P3 } from './fieldGeometry';

/*
 * A home run's fireworks: where and when each burst goes off over the stands beyond where
 * the ball landed (the same every time for a play), for the picture and for the sound.
 */

export interface Fireworks {
  /** Seconds since the first went up. */
  time: number;
  seed: string;
  angle: number;
  reach: number;
  colors: Rgb[];
}

export interface Burst {
  launch: number;
  center: P3;
  color: Rgb;
  sparks: Array<{ x: number; y: number; z: number; speed: number }>;
}

export const BURST_LIFE = 1.9;
const bursts = new Map<string, Burst[]>();

/** When each burst goes off, in seconds after the ball left the park (for the sound). */
export function fireworkBursts(fireworks: Fireworks): number[] {
  return burstsFor(fireworks).map((burst) => burst.launch);
}

/** The fireworks of a home run: a few bursts over the stands beyond where it landed. */
export function burstsFor(fireworks: Fireworks): Burst[] {
  const key = `${fireworks.seed}:${fireworks.angle.toFixed(1)}`;
  const known = bursts.get(key);
  if (known) return known;
  const random = seededRandom(hashSeed(key));
  const made: Burst[] = [];
  for (let k = 0; k < 7; k++) {
    const angle = Math.max(-46, Math.min(46, fireworks.angle + (random() - 0.5) * 56));
    const ground = polar(angle, fireworks.reach + 14 + random() * 22);
    const sparks = [];
    const count = 56;
    for (let index = 0; index < count; index++) {
      // Spread evenly over a sphere, a little at random.
      const z = 1 - (2 * (index + 0.5)) / count;
      const ring = Math.sqrt(1 - z * z);
      const turn = index * 2.39996 + random() * 0.3;
      sparks.push({
        x: Math.cos(turn) * ring,
        y: Math.sin(turn) * ring,
        z,
        speed: 14 + random() * 5,
      });
    }
    made.push({
      launch: k * 0.55 + random() * 0.25,
      center: { x: ground.x, y: ground.y, z: 28 + random() * 18 },
      color: fireworks.colors[k % fireworks.colors.length]!,
      sparks,
    });
  }
  if (bursts.size > 24) bursts.clear();
  bursts.set(key, made);
  return made;
}
