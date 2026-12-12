import type { BallparkSpec } from '../../../data/ballparks';

/*
 * The field in metres for the animated broadcast: home plate at the origin, x toward first
 * base's side (right, seen from behind home), y toward center field, z up. The real
 * dimensions of a ball field, so a run, a throw and a fly ball take the time they would.
 */

export interface P2 {
  x: number;
  y: number;
}

export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** 90 feet. */
export const BASE_DISTANCE = 27.43;
const HALF = BASE_DISTANCE / Math.SQRT2;

/** Home, first, second and third, in the order a runner goes round. */
export const BASES: readonly [P2, P2, P2, P2] = [
  { x: 0, y: 0 },
  { x: HALF, y: HALF },
  { x: 0, y: HALF * 2 },
  { x: -HALF, y: HALF },
];

/** A base by the number a runner has reached: 0 home, 1-3 the bases, 4 home again. */
export const baseAt = (base: number): P2 => BASES[((base % 4) + 4) % 4]!;

export const MOUND: P2 = { x: 0, y: 18.44 };
/** The pitcher's plate stands a little higher than the field. */
export const MOUND_HEIGHT = 0.25;

export type FieldSlot =
  '投手' | '捕手' | '一塁手' | '二塁手' | '三塁手' | '遊撃手' | '左翼手' | '中堅手' | '右翼手';

export const FIELD_SLOTS: readonly FieldSlot[] = [
  '投手',
  '捕手',
  '一塁手',
  '二塁手',
  '三塁手',
  '遊撃手',
  '左翼手',
  '中堅手',
  '右翼手',
];

export const isFieldSlot = (slot: string | undefined): slot is FieldSlot =>
  FIELD_SLOTS.includes(slot as FieldSlot);

export const OUTFIELD_SLOTS: ReadonlySet<FieldSlot> = new Set(['左翼手', '中堅手', '右翼手']);

/** Where each fielder waits for the pitch, at an ordinary depth. */
export const READY: Readonly<Record<FieldSlot, P2>> = {
  投手: { x: 0, y: 17.2 },
  捕手: { x: 0, y: -1.1 },
  一塁手: { x: 21.5, y: 25 },
  二塁手: { x: 12.5, y: 41 },
  三塁手: { x: -21, y: 25.5 },
  遊撃手: { x: -12.5, y: 41 },
  左翼手: { x: -44, y: 76 },
  中堅手: { x: 0, y: 92 },
  右翼手: { x: 44, y: 76 },
};

/** The umpires, the base coaches and the on-deck circle. */
export const UMPIRE_SPOTS = {
  home: { x: 0, y: -2.4 },
  first: { x: 24, y: 16.5 },
  second: { x: -4.5, y: 46 },
  third: { x: -24, y: 16.5 },
} as const satisfies Record<string, P2>;

export const COACH_SPOTS = {
  first: { x: 26.5, y: 13 },
  third: { x: -26.5, y: 13 },
} as const satisfies Record<string, P2>;

/** Where a batter stands: a right-handed batter on the third-base side of the plate. */
/** Where the batter stands: placed so the swing's sweet spot meets the ball at CONTACT. */
export const batterSpot = (side: 'R' | 'L'): P2 => ({ x: side === 'R' ? -0.88 : 0.88, y: 0.16 });

/** The point in front of the plate where bat meets ball. */
export const CONTACT: P3 = { x: 0, y: 0.7, z: 0.95 };

/** Degrees from the line to center field, positive toward right field: ±45 are the foul lines. */
export const angleOf = (point: P2): number => (Math.atan2(point.x, point.y) * 180) / Math.PI;

export const polar = (angle: number, distance: number): P2 => {
  const radians = (angle * Math.PI) / 180;
  return { x: Math.sin(radians) * distance, y: Math.cos(radians) * distance };
};

export const distance = (a: P2, b: P2): number => Math.hypot(a.x - b.x, a.y - b.y);

export const lerp2 = (a: P2, b: P2, t: number): P2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** A point `metres` from `from` toward `to` (past it when the distance is longer). */
export const toward = (from: P2, to: P2, metres: number): P2 => {
  const length = distance(from, to) || 1;
  return lerp2(from, to, metres / length);
};

// --- The fence ---------------------------------------------------------------------------

export interface FenceProfile {
  /** Distance from home to the fence along a direction (degrees, ±45 the foul poles). */
  at(angle: number): number;
  left: number;
  center: number;
  right: number;
  height: number;
}

interface SvgPoint {
  x: number;
  y: number;
}

/** Points along an SVG path made of M, L, Q and C commands (the parks' fence paths). */
export function samplePath(path: string, steps = 12): SvgPoint[] {
  const tokens = path.match(/[MLQC]|-?\d*\.?\d+/g) ?? [];
  const points: SvgPoint[] = [];
  let index = 0;
  let current: SvgPoint = { x: 0, y: 0 };
  const number = () => Number(tokens[index++]);
  while (index < tokens.length) {
    const command = tokens[index++];
    if (command === 'M' || command === 'L') {
      current = { x: number(), y: number() };
      points.push(current);
    } else if (command === 'Q') {
      const control = { x: number(), y: number() };
      const end = { x: number(), y: number() };
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const u = 1 - t;
        points.push({
          x: u * u * current.x + 2 * u * t * control.x + t * t * end.x,
          y: u * u * current.y + 2 * u * t * control.y + t * t * end.y,
        });
      }
      current = end;
    } else if (command === 'C') {
      const first = { x: number(), y: number() };
      const second = { x: number(), y: number() };
      const end = { x: number(), y: number() };
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const u = 1 - t;
        points.push({
          x:
            u * u * u * current.x +
            3 * u * u * t * first.x +
            3 * u * t * t * second.x +
            t ** 3 * end.x,
          y:
            u * u * u * current.y +
            3 * u * u * t * first.y +
            3 * u * t * t * second.y +
            t ** 3 * end.y,
        });
      }
      current = end;
    } else break;
  }
  return points;
}

/** The fence's depth along a vertical line of the park drawing (x 0-100), read from the path. */
function depthAt(points: SvgPoint[], x: number): number {
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]!;
    const b = points[index]!;
    if ((a.x <= x && x <= b.x) || (b.x <= x && x <= a.x)) {
      const t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
      return a.y + (b.y - a.y) * t;
    }
  }
  return points.at(-1)?.y ?? 0;
}

/**
 * The park's fence in metres. The park drawings (src/data/ballparks.ts) are schematic, so
 * only what they say about each park is kept: how deep center field is and how far the
 * poles are, against the usual 100 m lines and 122 m center. Between them the fence follows
 * the usual curve, with the drawing's own corners where it has them.
 */
export function fenceProfile(spec: Pick<BallparkSpec, 'fencePath' | 'archetype'>): FenceProfile {
  const points = samplePath(spec.fencePath);
  const home = { x: 50, y: 92 };
  const leftPole = points[0] ?? { x: 0, y: 8 };
  const rightPole = points.at(-1) ?? { x: 100, y: 8 };
  const poleDepth = (pole: SvgPoint) => Math.hypot(pole.x - home.x, pole.y - home.y);
  const centerDepth = home.y - depthAt(points, 50);
  const left = 100 + (poleDepth(leftPole) - 97.75) * 1.6;
  const right = 100 + (poleDepth(rightPole) - 97.75) * 1.6;
  const center = 122 + (centerDepth - 98.5) * 1.7;
  // How far the drawing's fence bulges out from a plain arc at each point, as a share of
  // its depth: angular parks keep their corners.
  const arcDepth = (x: number) => {
    const t = Math.abs(x - 50) / 50;
    const pole = x < 50 ? home.y - leftPole.y : home.y - rightPole.y;
    return centerDepth + (pole - centerDepth) * t ** 2;
  };
  const at = (angle: number) => {
    const clamped = Math.max(-45, Math.min(45, angle));
    const t = Math.abs(clamped) / 45;
    const pole = clamped < 0 ? left : right;
    const smooth = center + (pole - center) * t ** 1.6;
    const x = 50 + (clamped / 45) * 50;
    const bulge = (home.y - depthAt(points, x)) / arcDepth(x) - 1;
    return smooth * (1 + Math.max(-0.06, Math.min(0.06, bulge * 1.2)));
  };
  return { at, left, center, right, height: spec.archetype === 'dome' ? 4.6 : 4 };
}

/** Fair ground: between the foul lines. */
export const isFair = (point: P2): boolean => point.y >= 0 && Math.abs(angleOf(point)) <= 45;
