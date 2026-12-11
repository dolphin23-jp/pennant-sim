import type { BallparkArchetype } from '../../../data/ballparks';
import { angleOf, polar, type FenceProfile, type P2, type P3 } from './fieldGeometry';

/*
 * The bowl round the field, in metres: the wall (the outfield fence, the low walls along the
 * foul ground, the backstop), the stands rising behind it, a dome's roof, light towers and
 * the big screen in center field. Pure geometry; the WebGL layer turns it into meshes.
 */

const DEG = Math.PI / 180;

export interface StadiumShape {
  archetype: BallparkArchetype;
  /** The foot of the wall all the way round, from behind home through left, center and
   * right field back to behind home. */
  wall: P2[];
  /** Each wall point's angle from the line to center field. */
  angles: number[];
  /** Each wall point's height. */
  heights: number[];
  /** Light towers' lamp banks, for open-air parks. */
  towers: P3[];
  /** The big screen over center field. */
  screen: { center: P3; width: number; height: number };
  /** Where the bowl's center is (the stands face it). */
  center: P2;
}

/** Distance from home to the wall along a direction (all the way round). */
export function wallDistance(angle: number, fence: FenceProfile): number {
  const away = Math.abs(angle);
  if (away <= 45) return fence.at(angle);
  const pole = fence.at(Math.sign(angle) * 45);
  // 16 m of foul ground beside the lines, and the backstop 18.5 m behind the plate.
  const beside = 16 / Math.sin((away - 45) * DEG);
  const behind = away > 90 ? 18.5 / Math.abs(Math.cos(away * DEG)) : Infinity;
  return Math.max(17, Math.min(pole + (away - 45) * 0.35, beside, behind));
}

export function stadiumShape(archetype: BallparkArchetype, fence: FenceProfile): StadiumShape {
  const wall: P2[] = [];
  const angles: number[] = [];
  const heights: number[] = [];
  for (let angle = -180; angle <= 180; angle += 1.5) {
    const away = Math.abs(angle);
    angles.push(angle);
    wall.push(polar(angle, wallDistance(angle, fence)));
    heights.push(away <= 45.5 ? fence.height : away > 150 ? 1.5 : 1.3);
  }
  const towers: P3[] = [];
  if (archetype !== 'dome')
    for (const angle of [-118, -72, -30, 30, 72, 118]) {
      const foot = polar(angle, wallDistance(angle, fence) + 44);
      towers.push({ x: foot.x, y: foot.y, z: archetype === 'glassRoof' ? 40 : 52 });
    }
  const screenAt = polar(0, fence.center + 26);
  return {
    archetype,
    wall,
    angles,
    heights,
    towers,
    screen: { center: { x: screenAt.x, y: screenAt.y, z: 24 }, width: 30, height: 11 },
    center: { x: 0, y: 42 },
  };
}

/** Which crowd sits where: the home side's cheering section in right, the visitors' in left. */
export type CrowdZone = 'home' | 'away' | 'neutral' | 'blank';

export function crowdZone(angle: number): CrowdZone {
  if (Math.abs(angle) < 9) return 'blank';
  if (angle >= 9 && angle <= 46) return 'home';
  if (angle <= -9 && angle >= -46) return 'away';
  return 'neutral';
}

/** The stands' cross-section outward from the top of the wall: (outward, up) in metres.
 * The bleachers beyond the fence are lower; the infield stands have an upper deck. */
export function standsProfile(
  angle: number,
  archetype: BallparkArchetype,
): Array<[number, number]> {
  const outfield = Math.abs(angle) < 46;
  const lower: Array<[number, number]> = [
    [0, 0],
    [2.2, 0.25],
    [outfield ? 24 : 28, outfield ? 10 : 12.5],
  ];
  if (outfield && archetype !== 'dome') return [...lower, [25.5, 12.5], [27, 12.5]];
  return [...lower, [29.5, 15.5], [31, 15.8], [50, 27.5], [51.5, 30.5]];
}

export const outward = (point: P2, center: P2): P2 => {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: dx / length, y: dy / length };
};

export { angleOf };
