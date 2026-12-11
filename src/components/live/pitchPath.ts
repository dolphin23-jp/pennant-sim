/**
 * The flight of a replayed pitch, drawn on the strike-zone view: from the pitcher's hand,
 * small and high in the distance, to where the pitch crossed the plate. The shape follows
 * the pitch type (a curveball loops and drops, a forkball falls late, a shuuto runs to the
 * pitcher's arm side), the time in the air follows the speed. Like the pitches themselves
 * it is a reconstruction for the picture, not a measured path.
 *
 * Coordinates are the strike-zone view's drawing units (a 100 x 100 box, y downward),
 * seen from behind the catcher: a right-handed pitcher's arm side is to the left.
 */

export interface PathPoint {
  x: number;
  y: number;
}

/** How a pitch type moves, in drawing units, and how late the movement comes. */
interface Movement {
  /** Toward the pitcher's arm side (positive) or glove side (negative). */
  arm: number;
  /** Downward (positive) from the line the pitch started on. */
  drop: number;
  /** Where along the flight the movement starts to show: 0.5 bends early, 0.9 late. */
  late: number;
  /** Rises out of the hand first (a looping curveball). */
  loop?: number;
}

const MOVEMENT: Readonly<Record<string, Movement>> = {
  直球: { arm: 1.2, drop: 1.4, late: 0.6 },
  スライダー: { arm: -8.5, drop: 3.5, late: 0.72 },
  カーブ: { arm: -4.5, drop: 12, late: 0.5, loop: 6 },
  フォーク: { arm: 0.5, drop: 11, late: 0.9 },
  チェンジアップ: { arm: 3.2, drop: 7.5, late: 0.8 },
  シュート: { arm: 7, drop: 2.8, late: 0.76 },
  カットボール: { arm: -3.6, drop: 1.8, late: 0.86 },
  シンカー: { arm: 5.6, drop: 8, late: 0.8 },
};

const OTHER: Movement = { arm: 0, drop: 3, late: 0.7 };

/** How a pitch type moves; an unknown type comes in nearly straight. */
export const pitchMovement = (type: string): Movement => MOVEMENT[type] ?? OTHER;

export interface PitchPath {
  /** The release point, far away above the plate. */
  start: PathPoint;
  /** Where the pitch crossed the plate. */
  end: PathPoint;
  /** The two control points of the cubic curve. */
  c1: PathPoint;
  c2: PathPoint;
  /** The SVG path data, start to end. */
  d: string;
  /** How long the flight lasts on screen, in milliseconds. */
  ms: number;
}

/** The release point: the pitcher's arm side of the mound, high and far. */
export function releasePoint(throws: 'R' | 'L'): PathPoint {
  return { x: throws === 'R' ? 46 : 54, y: 15 };
}

/**
 * The time in the air on screen: a 150 km/h fastball takes about half a second, a slow
 * curveball nearly a second, so the eye can tell them apart. Clamped for odd speeds.
 */
export function flightMs(kmh: number): number {
  const speed = Number.isFinite(kmh) ? kmh : 140;
  return Math.round(Math.min(900, Math.max(380, 460 + (150 - speed) * 9)));
}

const round = (value: number) => Math.round(value * 100) / 100;
const lerp = (a: PathPoint, b: PathPoint, t: number): PathPoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/**
 * The flight of one pitch to `end` (drawing units). The curve heads first for where the
 * pitch would have gone without its movement, then bends onto the spot where it crossed:
 * the later `late`, the more sudden the break.
 */
export function pitchPath(
  pitch: { type: string; kmh: number },
  throws: 'R' | 'L',
  end: PathPoint,
): PitchPath {
  const start = releasePoint(throws);
  const move = pitchMovement(pitch.type);
  const armSign = throws === 'R' ? -1 : 1;
  // Where the pitch was headed before it moved.
  const aim = { x: end.x - armSign * move.arm, y: end.y - move.drop };
  const c1 = lerp(start, aim, 0.34);
  // A looping pitch first rises out of the hand, above the release point.
  if (move.loop) c1.y = Math.min(c1.y - move.loop, start.y - move.loop * 0.4);
  const c2 = lerp(start, aim, move.late);
  const point = (p: PathPoint) => `${round(p.x)} ${round(p.y)}`;
  return {
    start,
    end,
    c1: { x: round(c1.x), y: round(c1.y) },
    c2: { x: round(c2.x), y: round(c2.y) },
    d: `M ${point(start)} C ${point(c1)} ${point(c2)} ${point(end)}`,
    ms: flightMs(pitch.kmh),
  };
}

/** A point on the cubic curve at parameter t (0..1). */
export function pointOnPath(path: PitchPath, t: number): PathPoint {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * path.start.x + b * path.c1.x + c * path.c2.x + d * path.end.x,
    y: a * path.start.y + b * path.c1.y + c * path.c2.y + d * path.end.y,
  };
}

export interface FlightFrame {
  /** Offset from the end point, in drawing units. */
  dx: number;
  dy: number;
  /** Size, growing as the ball comes closer. */
  scale: number;
  /** Fraction of the flight, by distance along the curve (0..1). */
  offset: number;
}

/**
 * The ball's frames along the curve, evenly spaced by distance so the ball and the trail
 * drawn behind it (by dash offset) keep together. Offsets are relative to the end point,
 * where the ball is drawn. The ball grows from a fifth of its size as it nears the plate.
 */
export function flightFrames(path: PitchPath, count = 14): FlightFrame[] {
  const samples = 64;
  const points: PathPoint[] = [];
  const lengths: number[] = [0];
  for (let i = 0; i <= samples; i += 1) {
    points.push(pointOnPath(path, i / samples));
    if (i > 0) {
      const prev = points[i - 1]!;
      const here = points[i]!;
      lengths.push(lengths[i - 1]! + Math.hypot(here.x - prev.x, here.y - prev.y));
    }
  }
  const total = lengths[samples]! || 1;
  const frames: FlightFrame[] = [];
  let j = 0;
  for (let k = 0; k < count; k += 1) {
    const offset = k / (count - 1);
    const wanted = offset * total;
    while (j < samples - 1 && lengths[j + 1]! < wanted) j += 1;
    const span = lengths[j + 1]! - lengths[j]! || 1;
    const along = Math.min(1, Math.max(0, (wanted - lengths[j]!) / span));
    const at = lerp(points[j]!, points[j + 1]!, along);
    frames.push({
      dx: round(at.x - path.end.x),
      dy: round(at.y - path.end.y),
      scale: round(0.22 + 0.78 * offset * offset),
      offset: round(offset),
    });
  }
  return frames;
}
