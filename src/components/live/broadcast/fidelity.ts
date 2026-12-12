import type { SceneEnv } from './broadcastScene';
import { buildSkeleton, type Skeleton } from './figures';
import type { P3 } from './fieldGeometry';
import { playFrame } from './playFrame';
import type { PlayScript } from './playScript';
import { THROW_RELEASE } from './poses';

/*
 * 違和感メーター: what a viewer would notice as wrong in a play, measured on the picture the
 * broadcast draws (playFrame): the ball jumping where it meets a glove or leaves a hand, a
 * throw leaving before or after the arm comes through, figures faster than anyone runs,
 * joints that pop from one place to another or change direction in a jolt, and feet that
 * skate over the ground. The tests hold the broadcast to these, and the numbers say what a
 * change to the animation did.
 */

export interface Contact {
  kind: 'catch' | 'release' | 'handoff' | 'bounce';
  t: number;
  /** Metres the ball jumps from one frame to the next. */
  gap: number;
  by: string | null;
}

export interface Fidelity {
  contacts: Contact[];
  /** Seconds from the arm's release to the ball leaving (negative: the ball goes early). */
  releases: Array<{ by: string; t: number; offset: number }>;
  /** The fastest any figure goes (metres per second). */
  fastest: { id: string; t: number; speed: number };
  /** A joint that moves further in a frame than a body can (metres in 1/120 s). */
  pops: Array<{ id: string; t: number; joint: string; size: number }>;
  /** Jolts: a joint starting or stopping dead (still, then at speed, from one frame at 120 a
   * second to the next, or the other way round). */
  jolts: Array<{ id: string; t: number; joint: string; size: number }>;
  /** The ball in a hand or glove jumping (metres in 1/120 s). */
  ballPops: Array<{ t: number; by: string; size: number }>;
  /** The planted foot's speed over the ground while running (metres per second, mean). */
  skate: Array<{ id: string; speed: number }>;
  /** How high the glove is where a ball along the ground goes into it (metres). */
  pickups: Array<{ by: string; t: number; height: number }>;
  /** How far the bat passes from the ball at contact (metres; null without a swing). */
  bat: number | null;
}

/** The ball's distance from the bat (as a segment from the knob to the tip). */
function batGap(script: PlayScript, env: SceneEnv): number | null {
  if (!env.batted || env.bunt) return null;
  const picture = playFrame(script, 0, env);
  const batter = picture.figures.find((figure) => figure.id === 'batter');
  if (!batter) return null;
  const bat = buildSkeleton(batter.pose, batter.at, batter.facing).bat;
  if (!bat) return null;
  const ball = picture.ball.at;
  const along = { x: bat.tip.x - bat.knob.x, y: bat.tip.y - bat.knob.y, z: bat.tip.z - bat.knob.z };
  const length = along.x ** 2 + along.y ** 2 + along.z ** 2;
  const k = Math.max(
    0,
    Math.min(
      1,
      ((ball.x - bat.knob.x) * along.x +
        (ball.y - bat.knob.y) * along.y +
        (ball.z - bat.knob.z) * along.z) /
        length,
    ),
  );
  return gap3(ball, {
    x: bat.knob.x + along.x * k,
    y: bat.knob.y + along.y * k,
    z: bat.knob.z + along.z * k,
  });
}

/** A body part this far in 1/120 s (36 m/s) has popped. */
export const POP = 0.3;
/** Still is slower than this (m/s); moving, faster than JOLT. */
export const STILL_SPEED = 0.2;
export const JOLT = 1.2;

const STEP = 1 / 120;
const JOINTS = ['pelvis', 'head', 'handL', 'handR', 'ankleL', 'ankleR'] as const;
type Joint = (typeof JOINTS)[number];

const gap3 = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function contactKind(from: string, to: string): Contact['kind'] {
  if (to === 'held' && from === 'held') return 'handoff';
  if (to === 'held') return 'catch';
  if (from === 'held') return 'release';
  return 'bounce';
}

/** Measure one play as the broadcast draws it. */
export function measurePlay(script: PlayScript, env: SceneEnv): Fidelity {
  const contacts: Contact[] = [];
  const segments = script.ball;
  for (let index = 1; index < segments.length; index++) {
    const before = segments[index - 1]!;
    const after = segments[index]!;
    if (after.kind === 'gone') continue;
    const t = after.t0;
    const a = playFrame(script, t - 1e-3, env).ball;
    const b = playFrame(script, t + 1e-3, env).ball;
    contacts.push({
      kind: contactKind(before.kind, after.kind),
      t,
      gap: gap3(a.at, b.at),
      by: after.kind === 'held' ? after.by : before.kind === 'held' ? before.by : null,
    });
  }

  // A ball along the ground is met low.
  const pickups: Fidelity['pickups'] = [];
  for (let index = 1; index < segments.length; index++) {
    const before = segments[index - 1]!;
    const after = segments[index]!;
    if (before.kind !== 'roll' || after.kind !== 'held') continue;
    const at = playFrame(script, after.t0, env).ball.at;
    pickups.push({ by: after.by, t: after.t0, height: at.z });
  }

  const releases: Fidelity['releases'] = [];
  for (let index = 1; index < segments.length; index++) {
    const held = segments[index - 1]!;
    const flight = segments[index]!;
    if (held.kind !== 'held' || flight.kind !== 'fly') continue;
    const actor = script.actors.find((candidate) => candidate.id === held.by);
    const arm = actor?.moves
      .filter((move) => move.action === 'throw' && move.t0 <= flight.t0 + 0.6)
      .at(-1);
    if (!arm) continue;
    const release = arm.t0 + THROW_RELEASE * (arm.t1 - arm.t0);
    releases.push({ by: held.by, t: flight.t0, offset: flight.t0 - release });
  }

  let fastest = { id: '', t: 0, speed: 0 };
  const pops: Fidelity['pops'] = [];
  const jolts: Fidelity['jolts'] = [];
  const skating = new Map<string, { sum: number; count: number }>();
  const previous = new Map<string, { at: { x: number; y: number }; joints: Skeleton }>();
  const speeds = new Map<string, Partial<Record<Joint, P3>>>();
  const ballPops: Fidelity['ballPops'] = [];
  let lastBall: { at: P3; holder: string | null } | null = null;
  for (let t = 0; t <= script.duration; t += STEP) {
    const picture = playFrame(script, t, env);
    const ball = picture.ball;
    if (lastBall && ball.holder && ball.holder === lastBall.holder) {
      const size = gap3(ball.at, lastBall.at);
      if (size > 0.25) ballPops.push({ t, by: ball.holder, size });
    }
    lastBall = { at: ball.at, holder: ball.holder };
    for (const figure of picture.figures) {
      if (figure.alpha < 0.99) {
        previous.delete(figure.id);
        speeds.delete(figure.id);
        continue;
      }
      const skeleton = buildSkeleton(figure.pose, figure.at, figure.facing);
      const last = previous.get(figure.id);
      if (last) {
        const speed = Math.hypot(figure.at.x - last.at.x, figure.at.y - last.at.y) / STEP;
        if (speed > fastest.speed) fastest = { id: figure.id, t, speed };
        const velocity: Partial<Record<Joint, P3>> = {};
        const lastVelocity = speeds.get(figure.id);
        for (const joint of JOINTS) {
          const now = skeleton[joint];
          const then = last.joints[joint];
          const move = gap3(now, then);
          if (move > POP) pops.push({ id: figure.id, t, joint, size: move });
          const v = {
            x: (now.x - then.x) / STEP,
            y: (now.y - then.y) / STEP,
            z: (now.z - then.z) / STEP,
          };
          velocity[joint] = v;
          const before = lastVelocity?.[joint];
          // A running foot leaves the ground as quickly as it should.
          const stepping = speed > 1.5 && (joint === 'ankleL' || joint === 'ankleR');
          if (before && move <= POP && !stepping) {
            const now = Math.hypot(v.x, v.y, v.z);
            const then = Math.hypot(before.x, before.y, before.z);
            if (Math.min(now, then) < STILL_SPEED && Math.max(now, then) > JOLT)
              jolts.push({ id: figure.id, t, joint, size: Math.abs(now - then) });
          }
        }
        speeds.set(figure.id, velocity);
        // The foot on the ground while running should stay put.
        const actor = script.actors.find((candidate) => candidate.id === figure.id);
        const move = actor?.moves.filter((candidate) => candidate.t0 <= t).at(-1);
        const running =
          move !== undefined &&
          t <= move.t1 &&
          (move.action === 'run' || move.action === 'trot' || move.action === 'jog');
        if (speed > 2 && running) {
          const foot = skeleton.ankleL.z < skeleton.ankleR.z ? 'ankleL' : 'ankleR';
          if (skeleton[foot].z < 0.075) {
            const now = skeleton[foot];
            const then = last.joints[foot];
            const slide = Math.hypot(now.x - then.x, now.y - then.y) / STEP;
            const entry = skating.get(figure.id) ?? { sum: 0, count: 0 };
            entry.sum += slide;
            entry.count += 1;
            skating.set(figure.id, entry);
          }
        }
      }
      previous.set(figure.id, { at: figure.at, joints: skeleton });
    }
  }
  const skate = [...skating.entries()]
    .filter(([, entry]) => entry.count >= 12)
    .map(([id, entry]) => ({ id, speed: entry.sum / entry.count }));
  return {
    contacts,
    releases,
    fastest,
    pops,
    jolts,
    ballPops,
    skate,
    pickups,
    bat: batGap(script, env),
  };
}
