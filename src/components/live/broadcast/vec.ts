import type { P3 } from './fieldGeometry';

/** Small vector helpers for the figures (metres, z up). */

export const add = (a: P3, b: P3): P3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: P3, b: P3): P3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: P3, k: number): P3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const dot = (a: P3, b: P3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a: P3) => Math.hypot(a.x, a.y, a.z);
export const cross = (a: P3, b: P3): P3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const unit = (a: P3): P3 => {
  const size = length(a) || 1;
  return { x: a.x / size, y: a.y / size, z: a.z / size };
};
/** a·i + b·j + c·k */
export const combine = (i: P3, a: number, j: P3, b: number, k: P3, c: number): P3 => ({
  x: i.x * a + j.x * b + k.x * c,
  y: i.y * a + j.y * b + k.y * c,
  z: i.z * a + j.z * b + k.z * c,
});

export const UP: P3 = { x: 0, y: 0, z: 1 };

export interface Pt {
  x: number;
  y: number;
}

/** A smooth closed path through screen points (quadratic curves through the midpoints). */
export function smoothClosed(ctx: CanvasRenderingContext2D, points: readonly Pt[]) {
  const count = points.length;
  ctx.beginPath();
  if (count < 3) return;
  const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const start = mid(points[count - 1]!, points[0]!);
  ctx.moveTo(start.x, start.y);
  for (let index = 0; index < count; index++) {
    const point = points[index]!;
    const next = mid(point, points[(index + 1) % count]!);
    ctx.quadraticCurveTo(point.x, point.y, next.x, next.y);
  }
  ctx.closePath();
}

/** A smooth open path through screen points. */
export function smoothOpen(ctx: CanvasRenderingContext2D, points: readonly Pt[]) {
  ctx.beginPath();
  if (points.length < 2) return;
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let index = 1; index < points.length - 1; index++) {
    const point = points[index]!;
    const next = points[index + 1]!;
    ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
  }
  const last = points.at(-1)!;
  ctx.lineTo(last.x, last.y);
}

/** The convex hull of screen points (monotone chain), counter-clockwise. */
export function hull(points: readonly Pt[]): Pt[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const turn = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && turn(lower.at(-2)!, lower.at(-1)!, point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: Pt[] = [];
  for (let index = sorted.length - 1; index >= 0; index--) {
    const point = sorted[index]!;
    while (upper.length >= 2 && turn(upper.at(-2)!, upper.at(-1)!, point) <= 0) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** A closed polygon path. */
export function polygon(ctx: CanvasRenderingContext2D, points: readonly Pt[]) {
  ctx.beginPath();
  points.forEach((point, index) =>
    index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y),
  );
  ctx.closePath();
}
