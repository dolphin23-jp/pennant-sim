import { solveFlight } from './ballFlight';
import { ballAt } from './broadcastScene';
import { CONTACT } from './fieldGeometry';
import type { BallSegment, PlayScript } from './playScript';

/*
 * The broadcast's numbers on a batted ball: how hard it came off the bat, at what angle, how
 * high and how long it hung, and how far it would have carried. Read off the ball the
 * broadcast flies (the script's, from its own seed): nothing here touches the game's dice
 * or changes a result; it is the picture's measurement of its own ball.
 */

export type BattedKind = 'grounder' | 'liner' | 'fly' | 'popup';

export interface BattedBall {
  /** Off the bat (km/h) and the angle up from the ground (degrees; below 0 into it). */
  exitKmh: number;
  launch: number;
  kind: BattedKind;
  /** In the air: the hang (seconds), the top of the flight (metres) and how far it carried
   * from the plate to where it came down or was caught (metres). Null on the ground. */
  hang: number | null;
  apex: number | null;
  carry: number | null;
}

const GRAVITY = 9.8;

/** A grounder under 10°, a liner to 25°, a fly to 50°, a pop-up above (the usual bands). */
export function kindOf(launch: number): BattedKind {
  return launch < 10 ? 'grounder' : launch < 25 ? 'liner' : launch < 50 ? 'fly' : 'popup';
}

/** The first flight off the bat: the segment that starts at contact. */
function offTheBat(segments: readonly BallSegment[]): BallSegment | null {
  const first = segments[0];
  if (!first || first.t0 > 0.05 || first.kind === 'held' || first.kind === 'gone') return null;
  return first;
}

const measured = new WeakMap<object, BattedBall | null>();

/** The numbers on a play's batted ball, or null when nothing was hit (a steal, a walk).
 * Kept with the script: the same ball always reads the same. */
export function battedBall(script: Pick<PlayScript, 'ball'>): BattedBall | null {
  const known = measured.get(script.ball);
  if (known !== undefined) return known;
  const found = measure(script.ball);
  measured.set(script.ball, found);
  return found;
}

function measure(segments: readonly BallSegment[]): BattedBall | null {
  const script = { ball: segments };
  const segment = offTheBat(script.ball);
  if (!segment) return null;
  const span = segment.t1 - segment.t0;
  if (segment.kind === 'fly' && segment.carry) {
    const flight = solveFlight(segment, segment.from, segment.to, span);
    if (flight) {
      return {
        exitKmh: flight.speed * 3.6,
        launch: flight.angle,
        kind: kindOf(flight.angle),
        hang: span,
        apex: flight.apex,
        carry: Math.hypot(segment.to.x - CONTACT.x, segment.to.y - CONTACT.y),
      };
    }
  }
  // Off the bat by the ball's own path a moment after contact.
  const step = 0.004;
  const now = ballAt(script.ball, segment.t0).at;
  const soon = ballAt(script.ball, segment.t0 + step).at;
  let vh = Math.hypot(soon.x - now.x, soon.y - now.y) / step;
  let vz = (soon.z - now.z) / step;
  if (segment.kind === 'fly' && !segment.carry) {
    // The plain arc: its launch exactly (the drag slows it along the ground).
    const k = segment.drag ?? 0;
    const range = Math.hypot(segment.to.x - segment.from.x, segment.to.y - segment.from.y);
    vh = (k > 0 ? k / (1 - Math.exp(-k)) : 1) * (range / Math.max(1e-6, span));
    vz = (segment.to.z - segment.from.z) / Math.max(1e-6, span) + 0.5 * GRAVITY * span;
  }
  if (!Number.isFinite(vh) || vh <= 0) return null;
  const launch = (Math.atan2(vz, vh) * 180) / Math.PI;
  const kind = kindOf(launch);
  const airborne = segment.kind === 'fly' && kind !== 'grounder' && segment.to.z < 3;
  return {
    exitKmh: Math.hypot(vh, vz) * 3.6,
    launch,
    kind,
    hang: airborne ? span : null,
    apex: airborne ? Math.max(segment.from.z, segment.from.z + (vz * vz) / (2 * GRAVITY)) : null,
    carry: airborne ? Math.hypot(segment.to.x - CONTACT.x, segment.to.y - CONTACT.y) : null,
  };
}
