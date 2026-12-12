import type { P2, P3 } from './fieldGeometry';

/*
 * A pinhole camera over the field (metres; z up). The WebGL layer draws the park through
 * its matrices; the figures and the ball are drawn on the canvas above with `project`, so
 * both agree to the pixel.
 */

export interface CameraPose {
  position: P3;
  target: P3;
  /** Vertical field of view, in degrees. */
  fov: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface Projected {
  x: number;
  y: number;
  /** Distance along the view direction (metres); not in front of the camera when <= near. */
  depth: number;
  /** Pixels per metre at that depth. */
  scale: number;
}

export const NEAR = 0.5;
export const FAR = 900;

const sub = (a: P3, b: P3): P3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: P3, b: P3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: P3, b: P3): P3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const normalize = (a: P3): P3 => {
  const length = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / length, y: a.y / length, z: a.z / length };
};

export interface CameraBasis {
  position: P3;
  right: P3;
  up: P3;
  forward: P3;
  /** Focal length in pixels. */
  focal: number;
  width: number;
  height: number;
}

export function cameraBasis(pose: CameraPose, viewport: Viewport): CameraBasis {
  const forward = normalize(sub(pose.target, pose.position));
  let right = cross(forward, { x: 0, y: 0, z: 1 });
  if (Math.hypot(right.x, right.y, right.z) < 1e-6) right = { x: 1, y: 0, z: 0 };
  right = normalize(right);
  const up = cross(right, forward);
  const focal = viewport.height / 2 / Math.tan((pose.fov * Math.PI) / 360);
  return { position: pose.position, right, up, forward, focal, ...viewport };
}

/** A world point on the screen (pixels from the top left). */
export function project(basis: CameraBasis, point: P3): Projected {
  const relative = sub(point, basis.position);
  const depth = dot(relative, basis.forward);
  const safe = Math.max(depth, NEAR);
  const scale = basis.focal / safe;
  return {
    x: basis.width / 2 + dot(relative, basis.right) * scale,
    y: basis.height / 2 - dot(relative, basis.up) * scale,
    depth,
    scale,
  };
}

/** Where a screen point falls on the ground (z = 0), or null above the horizon. */
export function unprojectToGround(basis: CameraBasis, x: number, y: number): P2 | null {
  const dx = (x - basis.width / 2) / basis.focal;
  const dy = -(y - basis.height / 2) / basis.focal;
  const ray = {
    x: basis.forward.x + basis.right.x * dx + basis.up.x * dy,
    y: basis.forward.y + basis.right.y * dx + basis.up.y * dy,
    z: basis.forward.z + basis.right.z * dx + basis.up.z * dy,
  };
  if (ray.z >= -1e-6) return null;
  const t = -basis.position.z / ray.z;
  return { x: basis.position.x + ray.x * t, y: basis.position.y + ray.y * t };
}

/** Column-major view-projection matrix for WebGL (clip space, y up). */
export function viewProjection(basis: CameraBasis): Float32Array {
  const { right: r, up: u, forward: f, position: p } = basis;
  const aspect = basis.width / basis.height;
  const t = basis.height / 2 / basis.focal;
  const sy = 1 / t;
  const sx = sy / aspect;
  const a = (FAR + NEAR) / (NEAR - FAR);
  const b = (2 * FAR * NEAR) / (NEAR - FAR);
  // View rows: right, up, -forward; then the projection.
  const view = [
    [r.x, r.y, r.z, -dot(r, p)],
    [u.x, u.y, u.z, -dot(u, p)],
    [-f.x, -f.y, -f.z, dot(f, p)],
    [0, 0, 0, 1],
  ];
  const projection = [
    [sx, 0, 0, 0],
    [0, sy, 0, 0],
    [0, 0, a, b],
    [0, 0, -1, 0],
  ];
  const out = new Float32Array(16);
  for (let row = 0; row < 4; row++)
    for (let column = 0; column < 4; column++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += projection[row]![k]! * view[k]![column]!;
      out[column * 4 + row] = sum;
    }
  return out;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function mixPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  return {
    position: {
      x: mix(a.position.x, b.position.x, t),
      y: mix(a.position.y, b.position.y, t),
      z: mix(a.position.z, b.position.z, t),
    },
    target: {
      x: mix(a.target.x, b.target.x, t),
      y: mix(a.target.y, b.target.y, t),
      z: mix(a.target.z, b.target.z, t),
    },
    fov: mix(a.fov, b.fov, t),
  };
}

/**
 * The field of view that keeps every point inside the frame (with a margin), aiming at the
 * pose's target: wide enough for the tallest and the widest of them.
 */
export function fitFov(
  pose: Omit<CameraPose, 'fov'>,
  viewport: Viewport,
  points: readonly P3[],
  margin = 0.9,
): number {
  const basis = cameraBasis({ ...pose, fov: 60 }, viewport);
  const aspect = viewport.width / viewport.height;
  let need = 0;
  for (const point of points) {
    const relative = sub(point, basis.position);
    const depth = dot(relative, basis.forward);
    if (depth <= NEAR) continue;
    const across = Math.abs(dot(relative, basis.right)) / depth / aspect;
    const upward = Math.abs(dot(relative, basis.up)) / depth;
    need = Math.max(need, across, upward);
  }
  return Math.max(1, Math.min(80, (Math.atan(need / margin) * 360) / Math.PI));
}

/**
 * An operator's hands on the camera: the aim sways a touch and the zoom breathes, slowly
 * (well under a degree; `amount` 1 for the high camera behind the plate). Seeded by the
 * shot and read off the clock, so the same moment always looks the same: the broadcast
 * can be scrubbed, paused and replayed.
 */
export function handHeld(pose: CameraPose, seed: number, time: number, amount: number): CameraPose {
  if (amount <= 0) return pose;
  const phase = (k: number) => ((seed >>> (k * 4)) & 0xff) / 40.7;
  const wave = (a: number, b: number, k: number) =>
    0.62 * Math.sin(time * a + phase(k)) + 0.38 * Math.sin(time * b + phase(k + 1));
  const yaw = 0.0011 * amount * wave(1.9, 4.7, 0);
  const pitch = 0.0008 * amount * wave(2.3, 5.9, 2);
  const ahead = {
    x: pose.target.x - pose.position.x,
    y: pose.target.y - pose.position.y,
    z: pose.target.z - pose.position.z,
  };
  const reach = Math.hypot(ahead.x, ahead.y, ahead.z);
  const flat = Math.hypot(ahead.x, ahead.y);
  if (reach < 1e-6 || flat < 1e-6) return pose;
  // Right across the picture, and up it.
  const right = { x: ahead.y / flat, y: -ahead.x / flat };
  const up = {
    x: (-ahead.x / reach) * (ahead.z / flat),
    y: (-ahead.y / reach) * (ahead.z / flat),
    z: flat / reach,
  };
  return {
    position: pose.position,
    target: {
      x: pose.target.x + (right.x * yaw + up.x * pitch) * reach,
      y: pose.target.y + (right.y * yaw + up.y * pitch) * reach,
      z: pose.target.z + up.z * pitch * reach,
    },
    fov: pose.fov * (1 + 0.004 * amount * Math.sin(time * 1.1 + phase(4))),
  };
}
