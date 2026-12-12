import type { P3 } from './fieldGeometry';

/*
 * A batted ball through the air as a ball flies: gravity, the air holding it back (drag,
 * with the square of its speed) and the backspin holding it up (lift, across its way). The
 * script says where it goes and how long it hangs; the launch that gets it there in that
 * time is found by shooting (Newton's method on the two launch speeds), so the ball climbs
 * fast, carries and drops in steeper than it went up, as a real one does.
 */

const GRAVITY = 9.8;
/** Drag and lift per metre (½ρ·C·A/m for a baseball: Cd ≈ 0.35, Cl ≈ 0.17). */
const DRAG = 0.006;
const LIFT = 0.0029;
const STEPS = 96;

export interface Flight {
  /** Along the ground from the start (metres) and height, at STEPS + 1 even times. */
  along: Float64Array;
  height: Float64Array;
  /** The launch: speed (m/s) and angle above the ground (degrees). */
  speed: number;
  angle: number;
  /** The highest point (metres above the ground). */
  apex: number;
}

/** Fly from a launch for `time` seconds: where it is at each step. */
function integrate(vh: number, vz: number, z0: number, time: number) {
  const along = new Float64Array(STEPS + 1);
  const height = new Float64Array(STEPS + 1);
  const dt = time / STEPS;
  let s = 0;
  let z = z0;
  let u = vh;
  let w = vz;
  height[0] = z;
  const accel = (a: number, b: number) => {
    const speed = Math.hypot(a, b);
    // Drag against the way it goes; lift square to it (upward for a ball going out).
    return {
      du: -DRAG * speed * a - LIFT * speed * b,
      dw: -GRAVITY - DRAG * speed * b + LIFT * speed * a,
    };
  };
  for (let step = 1; step <= STEPS; step++) {
    // Midpoint (RK2): plenty at a hundred steps a flight.
    const k1 = accel(u, w);
    const um = u + k1.du * dt * 0.5;
    const wm = w + k1.dw * dt * 0.5;
    const k2 = accel(um, wm);
    s += um * dt;
    z += wm * dt;
    u += k2.du * dt;
    w += k2.dw * dt;
    along[step] = s;
    height[step] = z;
  }
  return { along, height };
}

interface Solved {
  from: P3;
  to: P3;
  time: number;
  flight: Flight | null;
}
const cache = new WeakMap<object, Solved>();
const same = (a: P3, b: P3) => a.x === b.x && a.y === b.y && a.z === b.z;

/**
 * The flight from `from` to `to` in `time` seconds, or null when no launch gets there (the
 * plain arc does then). Kept with `key` (the ball's segment) while it is the same flight.
 */
export function solveFlight(key: object, from: P3, to: P3, time: number): Flight | null {
  const known = cache.get(key);
  if (known && known.time === time && same(known.from, from) && same(known.to, to))
    return known.flight;
  const range = Math.hypot(to.x - from.x, to.y - from.y);
  let flight: Flight | null = null;
  if (time > 0.3 && range > 1) {
    // From the launch that would get there without air.
    let vh = range / time;
    let vz = (to.z - from.z + 0.5 * GRAVITY * time * time) / time;
    const miss = (a: number, b: number) => {
      const path = integrate(a, b, from.z, time);
      return { ds: range - path.along[STEPS]!, dz: to.z - path.height[STEPS]! };
    };
    for (let round = 0; round < 12; round++) {
      const here = miss(vh, vz);
      if (Math.abs(here.ds) < 1e-3 && Math.abs(here.dz) < 1e-3) break;
      const e = 1e-3;
      const byH = miss(vh + e, vz);
      const byZ = miss(vh, vz + e);
      // Jacobian of where it lands (along, up) by the launch speeds.
      const a = (here.ds - byH.ds) / e;
      const b = (here.ds - byZ.ds) / e;
      const c = (here.dz - byH.dz) / e;
      const d = (here.dz - byZ.dz) / e;
      const det = a * d - b * c;
      if (Math.abs(det) < 1e-9) break;
      vh += (d * here.ds - b * here.dz) / det;
      vz += (a * here.dz - c * here.ds) / det;
      if (!Number.isFinite(vh) || !Number.isFinite(vz) || vh <= 0) break;
    }
    if (Number.isFinite(vh) && Number.isFinite(vz) && vh > 0) {
      const path = integrate(vh, vz, from.z, time);
      const ds = range - path.along[STEPS]!;
      const dz = to.z - path.height[STEPS]!;
      if (Math.abs(ds) < 0.5 && Math.abs(dz) < 0.5) {
        // What is left over is spread along it, so it ends exactly where it should.
        let apex = 0;
        for (let step = 0; step <= STEPS; step++) {
          path.along[step]! += (ds * step) / STEPS;
          path.height[step]! += (dz * step) / STEPS;
          apex = Math.max(apex, path.height[step]!);
        }
        flight = {
          along: path.along,
          height: path.height,
          speed: Math.hypot(vh, vz),
          angle: (Math.atan2(vz, vh) * 180) / Math.PI,
          apex,
        };
      }
    }
  }
  cache.set(key, { from: { ...from }, to: { ...to }, time, flight });
  return flight;
}

/** Where a solved flight is at a share of its time (0-1): along the ground, and height. */
export function flightAt(flight: Flight, share: number): { along: number; height: number } {
  const position = Math.min(1, Math.max(0, share)) * STEPS;
  const index = Math.min(STEPS - 1, Math.floor(position));
  const k = position - index;
  return {
    along: flight.along[index]! + (flight.along[index + 1]! - flight.along[index]!) * k,
    height: flight.height[index]! + (flight.height[index + 1]! - flight.height[index]!) * k,
  };
}
