import { hashSeed, seededRandom } from '../../../engine/random';
import { ADMIRE } from './celebrate';
import type { Style } from './style';
import type { LiveFrame } from '../liveTimeline';
import {
  BASES,
  CONTACT,
  COACH_SPOTS,
  MOUND,
  OUTFIELD_SLOTS,
  READY,
  UMPIRE_SPOTS,
  angleOf,
  baseAt,
  batterSpot,
  distance,
  isFieldSlot,
  polar,
  toward,
  type FenceProfile,
  type FieldSlot,
  type P2,
  type P3,
} from './fieldGeometry';

/*
 * プレイの台本: one play of a recorded game turned into who moves where and when, for the
 * animated broadcast. The engine keeps what happened (the result, the kind of ball, who
 * fielded it, the bases before and after, the runs), not where anyone stood, so the rest is
 * filled in here: the same every time for a play (seeded by the game and the play), and
 * always ending as the record does. Times are seconds of the play as it would run on a
 * real field, from contact (or, on a steal, the pitcher's first move); the broadcast plays
 * them somewhat faster.
 */

export type Action =
  /** Still: standing, a fielder's ready crouch, a runner's lead, the catcher's crouch. */
  | 'stand'
  | 'ready'
  | 'lead'
  | 'crouch'
  /** Moving: a full run, the home-run trot, a jog off the field, a fielder's shuffle. */
  | 'run'
  | 'trot'
  | 'jog'
  | 'shuffle'
  /** A fielder and the ball: a grounder scooped, a catch at the chest and overhead, a dive,
   * a bobble, the throw, a tag, the first baseman's stretch, watching a ball go out. */
  | 'field'
  | 'catch'
  | 'catchHigh'
  | 'dive'
  | 'bobble'
  | 'throw'
  | 'tag'
  | 'stretch'
  | 'watch'
  /** A runner's slide. */
  | 'slide'
  /** At the plate: the swing, a bunt, the pitcher's delivery. */
  | 'swing'
  | 'bunt'
  | 'pitch'
  /** Umpires and coaches: out, safe, the home-run circle, waving a runner home. */
  | 'callOut'
  | 'callSafe'
  | 'signalHomeRun'
  | 'wave'
  /** A run in, or a big play made; a home-run hitter at the plate (the hitter's own way). */
  | 'celebrate'
  | 'homePlate';

/** How a move covers its ground: steady, getting up to speed, slowing to a stop, both; and
 * `stop`/`inStop`, the same as steady/`in` but braking over the last strides. */
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'stop' | 'inStop';

export interface Move {
  t0: number;
  t1: number;
  from: P2;
  to: P2;
  action: Action;
  ease?: Ease;
  /** Where the actor looks (else the way they move, else toward the ball). */
  face?: P2;
}

export type ActorRole = 'fielder' | 'batter' | 'runner' | 'umpire' | 'coach';

export interface Actor {
  id: string;
  role: ActorRole;
  side: 'bat' | 'field' | 'ump';
  slot?: FieldSlot;
  start: P2;
  /** The pose when not moving. */
  idle: Action;
  moves: Move[];
  /** Leaves the field from this time (out, or a run in): fades away. */
  exit?: number;
  /** How this player moves (style.ts); the standard figure without one. */
  style?: Style;
}

export type BallSegment =
  /** Through the air under gravity; `drag` slows it along the ground. A batted ball in the
   * air (`carry`) flies through the air as a ball does (ballFlight.ts). */
  | { kind: 'fly'; t0: number; t1: number; from: P3; to: P3; drag?: number; carry?: true }
  /** Rolling, slowing down. */
  | { kind: 'roll'; t0: number; t1: number; from: P3; to: P2 }
  /** In someone's glove or hand. */
  | { kind: 'held'; t0: number; t1: number; by: string; at: P3 }
  /** Gone into the stands. */
  | { kind: 'gone'; t0: number; t1: number; at: P3 };

export interface Call {
  t: number;
  at: P2;
  kind: 'out' | 'safe';
  /** The umpire who makes it. */
  by: string;
  /** A bang-bang play. */
  close: boolean;
}

export type Highlight = 'dive' | 'wall' | 'homeThrow' | 'doublePlay' | 'homeRun' | 'slide';

export interface RunnerPlan {
  id: string;
  from: 0 | 1 | 2 | 3;
  /** 1-3 a base, 4 home; null when put out. */
  to: number | null;
  /** The base the runner was put out at (1-4), or 0 for a batter out on a catch. */
  outAt?: number;
  /** A runner the record lost track of: they fade from the field. */
  lost?: true;
}

export interface PlayScript {
  /** Seconds from the start of the play to its end. */
  duration: number;
  actors: Actor[];
  ball: BallSegment[];
  calls: Call[];
  /** When each run crosses the plate. */
  scores: number[];
  /** Where the ball comes down, is caught or is first fielded: the camera's mark. */
  landing: { t: number; at: P2; gone: boolean } | null;
  highlights: Highlight[];
  /** Each of the batting side's runners: where they end up. */
  runners: RunnerPlan[];
  /** Outs the play made. */
  outs: number;
  /** The plan fits the record (false only for a record the plan could not match). */
  consistent: boolean;
  /** Seconds of the play shown per second at 1× (routine plays go by quicker). */
  pace: number;
  /** Stretches skipped with a cut (the long home-run trot). */
  cuts: Array<{ from: number; to: number }>;
}

/** How long the play takes on screen at 1×, in seconds. */
export const screenSeconds = (script: Pick<PlayScript, 'duration' | 'pace' | 'cuts'>): number =>
  (script.duration - script.cuts.reduce((sum, cut) => sum + (cut.to - cut.from), 0)) / script.pace;

/** The play's own clock at a time on screen (seconds at 1×), across the cuts. */
export function scriptTime(script: Pick<PlayScript, 'pace' | 'cuts'>, shown: number): number {
  let t = shown * script.pace;
  for (const cut of script.cuts) if (t >= cut.from) t += cut.to - cut.from;
  return t;
}

/** What the script needs from a play of the live viewer. */
export type ScriptFrame = Pick<
  LiveFrame,
  | 'index'
  | 'result'
  | 'desc'
  | 'runs'
  | 'outsBefore'
  | 'outs'
  | 'basesBefore'
  | 'bases'
  | 'ball'
  | 'spray'
  | 'fieldingSlot'
>;

// --- Speeds (metres per second) and times (seconds) --------------------------------------

export const RUNNER_SPEED = 7.6;
const FIELDER_SPEED = 7.2;
export const TROT_SPEED = 6.4;
const INFIELD_THROW = 31;
const OUTFIELD_THROW = 33;
const TOSS_SPEED = 13;
const REACTION = 0.18;
/** A diving stop: how far the body goes through the air, and how long it takes. */
const DIVE_REACH = 2.6;
const DIVE_TIME = 0.42;
export const TRANSFER = 0.5;
const GLOVE = 1.25;
const HAND = 1.75;
/** The batter finishes the swing, drops the bat and goes. */
const BATTER_START = 0.42;
/** How much sooner a left-handed batter is on the way. */
const LEFTY_HEAD_START = 0.1;
/** What getting up to speed costs a runner starting from a standstill. */
const ACCELERATION = 0.32;
/** The lead a runner takes off first and second, and off third. */
const LEAD = 3.5;
const LEAD_THIRD = 2.5;
/** How far behind the runner a throw home can come and still make a play of it. */
const HOME_THROW_LATE = 0.5;

const fielderId = (slot: FieldSlot) => `f:${slot}`;
const onGround = (point: P2, z = 0.04): P3 => ({ x: point.x, y: point.y, z });
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Seconds for a throw over a distance (`arm`: the thrower's, 1 standard): an underhand
 * toss when close. */
export const throwTime = (metres: number, speed = INFIELD_THROW, arm = 1) =>
  metres < 9 ? 0.22 + metres / TOSS_SPEED : 0.1 + metres / (speed * arm);

/** A fielder's time to cover a distance after reacting (`range`: the fielder's, 1
 * standard). */
const reachTime = (metres: number, range = 1) =>
  REACTION + metres / (FIELDER_SPEED * range) + (metres > 1.5 ? ACCELERATION : 0);

/** The lead off a base. */
const leadOff = (base: number) => (base === 3 ? LEAD_THIRD : base > 0 ? LEAD : 0);

// --- Who goes where ---------------------------------------------------------------------

/** The stealing runner: off first with second open, else off second (as the engine sends
 * them). */
function stealerBase(basesBefore: readonly boolean[]): 1 | 2 | null {
  if (basesBefore[0] && !basesBefore[1]) return 1;
  if (basesBefore[1]) return 2;
  return basesBefore[0] ? 1 : null;
}

/** The bases: who of the batting side ends where, matched to the record in order (no runner
 * passes another). */
export function planRunners(frame: ScriptFrame): { plans: RunnerPlan[]; consistent: boolean } {
  const { result, desc } = frame;
  const running = result === 'SB' || result === 'CS';
  const runners: RunnerPlan[] = [];
  for (const base of [3, 2, 1] as const)
    if (frame.basesBefore[base - 1]) runners.push({ id: `r${base}`, from: base, to: null });
  if (!running) runners.push({ id: 'batter', from: 0, to: null });
  const find = (from: number) => runners.find((runner) => runner.from === from);

  const out = new Map<RunnerPlan, number>();
  const batter = find(0);
  if (result === 'K' || result === 'FO' || result === 'SF') {
    if (batter) out.set(batter, 0);
  } else if (result === 'GO' || result === 'SH') {
    if (/二塁封殺/.test(desc) && find(1)) out.set(find(1)!, 2);
    else if (/三塁封殺/.test(desc) && find(2)) out.set(find(2)!, 3);
    else if (batter) out.set(batter, 1);
  } else if (result === 'DP') {
    if (batter) out.set(batter, 1);
    const forced = find(1) ?? find(2) ?? find(3);
    if (forced) out.set(forced, forced.from + 1);
  } else if (result === 'CS') {
    const base = stealerBase(frame.basesBefore);
    const stealer = base ? find(base) : undefined;
    if (stealer) out.set(stealer, stealer.from + 1);
  }
  for (const [runner, base] of out) runner.outAt = base;

  const staying = runners.filter((runner) => !out.has(runner));
  const endsInning = frame.outs >= 3;
  const destinations: number[] = Array.from({ length: Math.max(0, frame.runs) }, () => 4);
  if (!endsInning)
    for (const base of [3, 2, 1] as const) if (frame.bases[base - 1]) destinations.push(base);
  let consistent = endsInning
    ? staying.length >= destinations.length
    : staying.length === destinations.length;
  // A steal moves only the runner who went.
  if (running && !endsInning && result === 'SB') {
    const base = stealerBase(frame.basesBefore);
    for (const runner of staying) if (runner.from !== base) runner.to = runner.from;
  }
  staying.forEach((runner, index) => {
    if (runner.to !== null) return;
    const to = destinations[index];
    if (to !== undefined && to >= runner.from && to > 0) {
      runner.to = to;
      return;
    }
    if (to !== undefined) consistent = false;
    // The third out: whoever is left stays put, and the batter reaches first.
    runner.to = runner.from === 0 ? 1 : runner.from;
  });
  // A record that lost a runner: the batter still gets the bases of the hit, the others take
  // what is left in order, and whoever is left over fades away.
  const hitBases: Partial<Record<string, number>> = {
    '1B': 1,
    '2B': 2,
    '3B': 3,
    E: 1,
    BB: 1,
    HBP: 1,
  };
  const batterBase = hitBases[result];
  if (!consistent && batter && batterBase && !endsInning && !out.has(batter)) {
    const left = [...destinations];
    const own = left.lastIndexOf(batterBase);
    if (own >= 0) left.splice(own, 1);
    batter.to = batterBase;
    staying
      .filter((runner) => runner !== batter)
      .forEach((runner, index) => {
        const to = left[index];
        if (to !== undefined && to >= runner.from) runner.to = to;
        else {
          runner.to = runner.from;
          runner.lost = true;
        }
      });
  }
  if (running && result === 'SB') {
    // Check the steal against the record base by base.
    const after = [false, false, false];
    for (const runner of staying)
      if (runner.to! >= 1 && runner.to! <= 3) after[runner.to! - 1] = true;
    if (!endsInning && after.some((occupied, index) => occupied !== frame.bases[index]))
      consistent = false;
  }
  const outsMade = out.size;
  const recordOuts = frame.outs - frame.outsBefore;
  if (endsInning ? outsMade < 1 || outsMade < recordOuts : outsMade !== recordOuts)
    consistent = false;
  return { plans: runners, consistent };
}

// --- Builders -----------------------------------------------------------------------------

class ActorBuilder {
  readonly actor: Actor;
  at: P2;
  clock = 0;
  constructor(actor: Actor) {
    this.actor = actor;
    this.at = actor.start;
  }
  /** The player's own: how quickly to a ball, how hard the throws, how fast round the
   * bases and in the trot (style.ts; the standard without a style). */
  get range() {
    return this.actor.style?.field.range ?? 1;
  }
  get arm() {
    return this.actor.style?.field.arm ?? 1;
  }
  get speed() {
    return this.actor.style?.run.speed ?? RUNNER_SPEED;
  }
  get trot() {
    return this.actor.style?.run.trot ?? TROT_SPEED;
  }
  /** Move to `to` from t0 (or when free) until t1. */
  go(to: P2, t0: number, t1: number, action: Action, options: { ease?: Ease; face?: P2 } = {}) {
    const start = Math.max(t0, this.clock);
    const end = Math.max(start + 0.02, t1);
    this.actor.moves.push({
      t0: start,
      t1: end,
      from: this.at,
      to,
      action,
      ...(options.ease ? { ease: options.ease } : {}),
      ...(options.face ? { face: options.face } : {}),
    });
    this.at = to;
    this.clock = end;
    return end;
  }
  /** A pose held in place. */
  pose(action: Action, t0: number, t1: number, face?: P2) {
    return this.go(this.at, t0, t1, action, face ? { face } : {});
  }
  /** Run to a point at the fielders' speed from t0; returns the arrival. */
  runTo(to: P2, t0: number, action: Action = 'run', face?: P2) {
    const start = Math.max(t0, this.clock);
    return this.go(
      to,
      start,
      start + reachTime(distance(this.at, to), this.range) - REACTION,
      action,
      {
        ease: 'in',
        ...(face ? { face } : {}),
      },
    );
  }
}

class BallBuilder {
  readonly segments: BallSegment[] = [];
  at: P3 = { ...CONTACT };
  clock = 0;
  fly(to: P3, t1: number, drag?: number) {
    const end = Math.max(this.clock + 0.02, t1);
    this.segments.push({
      kind: 'fly',
      t0: this.clock,
      t1: end,
      from: this.at,
      to,
      ...(drag ? { drag } : {}),
    });
    this.at = to;
    this.clock = end;
  }
  /** A batted ball in the air, off the bat to where it comes down. */
  carry(to: P3, t1: number) {
    const end = Math.max(this.clock + 0.02, t1);
    this.segments.push({ kind: 'fly', t0: this.clock, t1: end, from: this.at, to, carry: true });
    this.at = to;
    this.clock = end;
  }
  roll(to: P2, t1: number) {
    const end = Math.max(this.clock + 0.02, t1);
    this.segments.push({ kind: 'roll', t0: this.clock, t1: end, from: this.at, to });
    this.at = onGround(to);
    this.clock = end;
  }
  /** In a fielder's hand until t1; `where` is about where that is (for the camera). */
  held(by: string, t1: number, where: P2, height = GLOVE) {
    const at = { x: where.x, y: where.y, z: height };
    const end = Math.max(this.clock + 0.02, t1);
    this.segments.push({ kind: 'held', t0: this.clock, t1: end, by, at });
    this.at = at;
    this.clock = end;
  }
  /** Keep the last held segment until `t1` (a throw waiting for its moment). */
  holdUntil(t1: number) {
    const last = this.segments.at(-1);
    if (last?.kind === 'held') {
      last.t1 = Math.max(last.t0 + 0.02, t1);
      this.clock = last.t1;
    } else if (t1 > this.clock) {
      // At rest on the ground until someone picks it up.
      this.segments.push({ kind: 'roll', t0: this.clock, t1, from: this.at, to: this.at });
      this.clock = t1;
    }
  }
  gone(t1: number) {
    this.segments.push({ kind: 'gone', t0: this.clock, t1, at: this.at });
    this.clock = t1;
  }
}

/** A ground ball from the plate along a direction, slowing as it goes. */
interface Grounder {
  angle: number;
  speed: number;
  slowing: number;
}

const grounderReach = (ball: Grounder) => (ball.speed * ball.speed) / (2 * ball.slowing);

/** When a ground ball reaches a distance from the plate (Infinity if it stops short). */
function grounderTime(ball: Grounder, metres: number): number {
  const disc = ball.speed * ball.speed - 2 * ball.slowing * Math.max(0, metres - 0.7);
  if (disc < 0) return Infinity;
  return (ball.speed - Math.sqrt(disc)) / ball.slowing;
}

/** A ground ball's hops up to a distance: a high first hop, smaller ones, then a roll.
 * Returns when it gets there. */
function hopGrounder(ball: BallBuilder, grounder: Grounder, until: number, rng: () => number) {
  const reach = Math.min(until, grounderReach(grounder) - 0.1);
  let metres = 3 + rng() * 4;
  let hop = 6 + rng() * 4;
  const hops: number[] = [];
  while (metres < reach - 1.5 && hops.length < 5) {
    hops.push(metres);
    metres += hop;
    hop *= 0.62;
  }
  for (const at of hops) ball.fly(onGround(polar(grounder.angle, at)), grounderTime(grounder, at));
  const time = grounderTime(grounder, reach);
  ball.roll(polar(grounder.angle, reach), Number.isFinite(time) ? time : ball.clock + 0.5);
  return { t: ball.clock, at: polar(grounder.angle, reach) };
}

/** The flight time of a ball hit in the air over a distance. */
function hangTime(kind: 'line' | 'fly' | 'popup', metres: number, rng: () => number): number {
  if (kind === 'line') return 0.3 + metres / 32 + rng() * 0.25;
  if (kind === 'popup') return 3.7 + rng() * 1.5;
  return 2.7 + metres / 60 + rng() * 0.7;
}

/** Out from the diamond at a bag (the way a runner swings wide to round it). */
const outward = (bag: P2): P2 => {
  const dx = bag.x;
  const dy = bag.y - 19.4;
  const size = Math.hypot(dx, dy) || 1;
  return { x: dx / size, y: dy / size };
};

/**
 * A runner's way from one base to another: a bag that is only rounded is taken on a curve
 * (out wide a few strides before it, the inside corner of the bag, and on), so the runner
 * does not turn on the spot. Each point says whether it is a bag.
 */
function basePath(from: number, to: number, lead: number): Array<{ at: P2; bag: boolean }> {
  const start = baseAt(from);
  const points = [{ at: lead > 0 ? toward(start, baseAt(from + 1), lead) : start, bag: false }];
  for (let base = from + 1; base <= to; base++) {
    const bag = baseAt(base);
    if (base < to) {
      const before = points.at(-1)!.at;
      const out = outward(bag);
      const back = toward(bag, before, Math.min(4.5, distance(bag, before) * 0.4));
      points.push({ at: { x: back.x + out.x * 1.4, y: back.y + out.y * 1.4 }, bag: false });
    }
    points.push({ at: bag, bag: true });
  }
  return points;
}

const pathLength = (points: readonly P2[]) =>
  points.slice(1).reduce((sum, point, index) => sum + distance(points[index]!, point), 0);

const LOCOMOTION: ReadonlySet<Action> = new Set(['run', 'trot', 'jog']);
/** How far before the bag a runner goes down into a slide. */
const SLIDE_LENGTH = 3.2;
/** How much faster than its average a move with each easing goes at the end. */
const END_SPEED: Partial<Record<Ease, number>> = { in: 1 / (1 - 0.15), linear: 1 };

/**
 * A slide is the last few metres into the bag: the leg before it is run, and the slide
 * carries on at the speed the runner came in with, braking to the bag. The runner gets
 * there when the play has them get there.
 */
function splitSlides(actor: Actor) {
  for (let index = 0; index < actor.moves.length; index++) {
    const move = actor.moves[index]!;
    const length = distance(move.from, move.to);
    if (move.action !== 'slide' || length <= SLIDE_LENGTH + 1) continue;
    const ease = move.ease === 'in' ? 'in' : 'linear';
    const running = length - SLIDE_LENGTH;
    // Time on the run part, so its end speed is the slide's start speed: the slide (eased
    // out) starts at 1/(1 - 0.15) of its own average.
    const total = move.t1 - move.t0;
    const share = 1 / (1 + (END_SPEED.in! * SLIDE_LENGTH) / (END_SPEED[ease]! * running));
    const split = move.t0 + total * share;
    const down = toward(move.to, move.from, SLIDE_LENGTH);
    const run: Move = { ...move, t1: split, to: down, action: 'run', ease };
    const slide: Move = { ...move, t0: split, from: down, action: 'slide', ease: 'out' };
    actor.moves.splice(index, 1, run, slide);
    index += 1;
  }
}

/** A run that comes to a stop slows over its last strides instead of stopping dead. */
function brakeRuns(actor: Actor) {
  actor.moves.forEach((move, index) => {
    if (!LOCOMOTION.has(move.action) || distance(move.from, move.to) < 1) return;
    const next = actor.moves[index + 1];
    const carriesOn =
      next !== undefined &&
      next.t0 - move.t1 < 0.06 &&
      (LOCOMOTION.has(next.action) || next.action === 'slide' || next.action === 'dive');
    if (carriesOn || move.ease === 'out' || move.ease === 'inOut') return;
    move.ease = move.ease === 'linear' ? 'stop' : 'inStop';
  });
}

/**
 * Past first base at full speed: a runner who stops at first runs through the bag down the
 * line (or takes a turn toward second on a hit to the outfield), slows, and comes back to
 * the bag, unless already on the way off.
 */
function overrunFirst(actor: Actor, turn: boolean) {
  const first = BASES[1];
  const index = actor.moves.findIndex(
    (move) =>
      move.action === 'run' &&
      distance(move.to, first) < 0.05 &&
      move.from.y < first.y - 1 &&
      distance(move.from, first) > 3,
  );
  if (index < 0) return;
  const run = actor.moves[index]!;
  const next = actor.moves[index + 1];
  // Going on toward second, or sliding: nothing to add.
  if (
    next &&
    next.t0 - run.t1 < 0.4 &&
    (next.action === 'slide' || distance(next.to, BASES[2]) < distance(first, BASES[2]) - 1)
  )
    return;
  const speed = distance(run.from, run.to) / Math.max(0.1, run.t1 - run.t0);
  const line = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
  const second = { x: (BASES[2].x - first.x) / 27.43, y: (BASES[2].y - first.y) / 27.43 };
  const reach = turn ? 4 : 4.6;
  const spot = turn
    ? { x: first.x + second.x * reach + 1.1, y: first.y + second.y * reach }
    : { x: first.x + line.x * reach, y: first.y + line.y * reach };
  // Slowing from full speed to a stop: twice the time at full speed.
  const length = (2 * reach) / Math.max(4, speed);
  const overrun: Move = {
    t0: run.t1,
    t1: run.t1 + length,
    from: first,
    to: spot,
    action: 'run',
    ease: 'out',
    face: turn ? BASES[2] : spot,
  };
  actor.moves.splice(index + 1, 0, overrun);
  if (next) {
    // The next move (off the field, or back for the next play) starts from out there.
    const shift = Math.max(0, overrun.t1 + 0.15 - next.t0);
    next.from = spot;
    next.t0 += shift;
    next.t1 += shift;
    for (const later of actor.moves.slice(index + 3)) {
      later.t0 += shift;
      later.t1 += shift;
    }
    if (actor.exit !== undefined && actor.exit > run.t1) actor.exit += shift;
    return;
  }
  actor.moves.push({
    t0: overrun.t1 + 0.45,
    t1: overrun.t1 + 0.45 + 0.5 + reach / 2.4,
    from: spot,
    to: first,
    action: 'jog',
    ease: 'inStop',
    face: BASES[2],
  });
}

/** Old saves name the fielder only in the description (遊ゴ, 左中…). */
export function fielderFromDesc(desc: string): FieldSlot {
  const table: Array<[RegExp, FieldSlot]> = [
    [/左中/, '左翼手'],
    [/右中/, '右翼手'],
    [/投/, '投手'],
    [/捕/, '捕手'],
    [/一/, '一塁手'],
    [/二/, '二塁手'],
    [/三/, '三塁手'],
    [/遊/, '遊撃手'],
    [/左/, '左翼手'],
    [/中/, '中堅手'],
    [/右/, '右翼手'],
  ];
  const fragment = desc.split('、').slice(1).join('、');
  for (const [pattern, slot] of table) if (pattern.test(fragment)) return slot;
  return '中堅手';
}

/** A play that has a field to show: a ball in play or a runner going. */
export const hasFieldPlay = (frame: Pick<ScriptFrame, 'result' | 'ball'>): boolean =>
  Boolean(frame.ball) || frame.result === 'SB' || frame.result === 'CS';

// --- The script -----------------------------------------------------------------------------

/**
 * Build the play's script. `side` is the batter's side of the plate, `fence` the park's,
 * `battingHome` whether the home side bats (the dugout the runners leave for).
 */
export function buildPlayScript(
  gameId: string,
  frame: ScriptFrame,
  side: 'R' | 'L',
  fence: FenceProfile,
  battingHome: boolean,
  styleOf?: (actor: Omit<Actor, 'moves' | 'style'>) => Style | undefined,
): PlayScript {
  const rng = seededRandom(hashSeed(`${gameId}:${frame.index}:play`));
  const between = (low: number, high: number) => low + (high - low) * rng();
  const { plans, consistent } = planRunners(frame);
  const result = frame.result;
  const running = result === 'SB' || result === 'CS';
  const twoOut = frame.outsBefore >= 2;

  // ---- The cast ----
  const actors = new Map<string, ActorBuilder>();
  const add = (actor: Omit<Actor, 'moves'>) => {
    const style = styleOf?.(actor);
    const builder = new ActorBuilder({ ...actor, moves: [], ...(style ? { style } : {}) });
    actors.set(actor.id, builder);
    return builder;
  };
  for (const [slot, point] of Object.entries(READY) as Array<[FieldSlot, P2]>)
    add({
      id: fielderId(slot),
      role: 'fielder',
      side: 'field',
      slot,
      // After the pitch the pitcher has come off the mound a step.
      start: slot === '投手' && !running ? { x: 0, y: MOUND.y - 1.3 } : point,
      idle: slot === '捕手' ? 'crouch' : slot === '投手' ? 'stand' : 'ready',
    });
  for (const [spot, point] of Object.entries(UMPIRE_SPOTS))
    add({ id: `u:${spot}`, role: 'umpire', side: 'ump', start: point, idle: 'stand' });
  for (const [spot, point] of Object.entries(COACH_SPOTS))
    add({ id: `c:${spot}`, role: 'coach', side: 'bat', start: point, idle: 'stand' });
  const box = batterSpot(side);
  add({ id: 'batter', role: 'batter', side: 'bat', start: box, idle: 'stand' });
  for (const runner of plans)
    if (runner.from > 0)
      add({
        id: runner.id,
        role: 'runner',
        side: 'bat',
        start: toward(baseAt(runner.from), baseAt(runner.from + 1), leadOff(runner.from)),
        idle: 'lead',
      });
  const actor = (id: string) => actors.get(id)!;
  const fielder = (slot: FieldSlot) => actor(fielderId(slot));
  for (const runner of plans) if (runner.lost) actor(runner.id).actor.exit = 0.4;

  const ball = new BallBuilder();
  const calls: Call[] = [];
  const scores: number[] = [];
  const highlights = new Set<Highlight>();
  let landing: PlayScript['landing'] = null;
  let end = 0;
  const busy = new Set<string>();
  const dugout: P2 = battingHome ? { x: 24, y: 1 } : { x: -24, y: 1 };

  const umpireFor = (base: number) =>
    base === 1 ? 'u:first' : base === 2 ? 'u:second' : base === 3 ? 'u:third' : 'u:home';
  /** An umpire's call; `at` is where the play was when it is not a bag. */
  const call = (t: number, base: number, kind: Call['kind'], close: boolean, at?: P2) => {
    const by = umpireFor(base);
    const where = at ?? baseAt(base);
    calls.push({ t, at: where, kind, by, close });
    actor(by).pose(kind === 'out' ? 'callOut' : 'callSafe', t, t + 0.9, where);
  };

  /**
   * A runner's way round from `start`. With `arriveAt`, the pace is set so they reach the
   * last base then (a runner put out was a step slow; never faster than a runner can go).
   * Returns the arrival at each base.
   */
  const runBases = (
    id: string,
    from: number,
    to: number,
    start: number,
    options: { slide?: boolean; action?: 'run' | 'trot'; arriveAt?: number; speed?: number } = {},
  ): number[] => {
    if (to <= from) return [];
    const builder = actor(id);
    const lead = builder.at === baseAt(from) || from === 0 ? 0 : leadOff(from);
    const route = basePath(from, to, lead);
    const path = route.map((point) => point.at);
    const length = pathLength(path);
    let speed = options.speed ?? (options.action === 'trot' ? builder.trot : builder.speed);
    if (options.arriveAt !== undefined)
      speed = clamp(length / Math.max(0.3, options.arriveAt - start - ACCELERATION), 3.2, speed);
    const arrivals: number[] = [];
    let t = Math.max(start, builder.clock);
    path.slice(1).forEach((point, index) => {
      const last = index === path.length - 2;
      const time = distance(path[index]!, point) / speed + (index === 0 ? ACCELERATION : 0);
      t = builder.go(
        point,
        t,
        t + time,
        last && options.slide ? 'slide' : (options.action ?? 'run'),
        {
          ease: index === 0 ? 'in' : 'linear',
        },
      );
      if (route[index + 1]!.bag) arrivals.push(t);
    });
    return arrivals;
  };

  /** A run in: across the plate and off toward the dugout. */
  const scoreRun = (id: string, at: number) => {
    scores.push(at);
    const builder = actor(id);
    const from = Math.max(at, builder.clock);
    builder.go(toward(BASES[0], dugout, 3), from, from + 0.6, 'jog', { ease: 'out' });
    builder.pose('celebrate', builder.clock, builder.clock + 0.6);
    builder.go(toward(BASES[0], dugout, 9), builder.clock, builder.clock + 1.4, 'jog');
    builder.actor.exit = from + 1.6;
  };

  /** Out: the runner pulls up and jogs off. */
  const retire = (id: string, at: number) => {
    const builder = actor(id);
    const from = Math.max(at + 0.3, builder.clock);
    builder.go(toward(builder.at, dugout, 7), from, from + 1.8, 'jog');
    builder.actor.exit = from + 0.8;
  };

  /** A runner the record moves (or keeps), from a start time; scores those who come home. */
  const advance = (runner: RunnerPlan, start: number, options: { slide?: boolean } = {}) => {
    if (runner.to === null || runner.from === 0) return [];
    if (runner.to === runner.from) {
      // Back to the bag.
      actor(runner.id).go(baseAt(runner.from), start + 0.3, start + 1.2, 'jog');
      return [];
    }
    const arrivals = runBases(runner.id, runner.from, runner.to, start, options);
    if (runner.to === 4) scoreRun(runner.id, arrivals.at(-1)!);
    return arrivals;
  };

  /** Fielders not in the play: infielders to the bags, outfielders backing up. */
  const cover = (toBall: P2, at: number) => {
    for (const [slot, point] of Object.entries(READY) as Array<[FieldSlot, P2]>) {
      const id = fielderId(slot);
      if (busy.has(id) || slot === '捕手' || slot === '投手') continue;
      const target = OUTFIELD_SLOTS.has(slot)
        ? toward(point, toBall, Math.min(14, distance(point, toBall) * 0.35))
        : slot === '一塁手'
          ? { x: BASES[1].x + 0.9, y: BASES[1].y + 0.4 }
          : slot === '三塁手'
            ? { x: BASES[3].x - 0.9, y: BASES[3].y + 0.4 }
            : toward(point, toBall, 3);
      actor(id).go(
        target,
        at,
        at + reachTime(distance(point, target), actor(id).range),
        'shuffle',
        {
          face: toBall,
        },
      );
    }
  };

  /**
   * Backing up a throw to first. With nobody on, the catcher runs down the line in foul
   * ground behind the bag; the right fielder comes in behind it in line with a throw from
   * the left side; on a ball to the right side the pitcher breaks for the line and pulls up
   * short when someone else has the bag. `arrive`: when the throw gets there.
   */
  const backUpFirst = (from: P2, arrive: number, fielded: FieldSlot) => {
    const bag = BASES[1];
    const catcher = fielder('捕手');
    if (!busy.has(catcher.actor.id) && others.length === 0) {
      busy.add(catcher.actor.id);
      const spot = { x: bag.x * 0.72 + 1.8, y: bag.y * 0.72 - 1.8 };
      const start = REACTION + 0.3;
      catcher.go(
        spot,
        start,
        start + reachTime(distance(catcher.at, spot), catcher.range) + 0.2,
        'run',
        {
          ease: 'inStop',
          face: bag,
        },
      );
    }
    const right = fielder('右翼手');
    if (!busy.has(right.actor.id) && from.x < 6) {
      busy.add(right.actor.id);
      const behind = toward(bag, { x: 2 * bag.x - from.x, y: 2 * bag.y - from.y }, 13);
      // As far toward it as the play gives time for.
      const time = Math.max(0.6, arrive + 0.4 - REACTION - ACCELERATION);
      const spot = toward(right.at, behind, Math.min(distance(right.at, behind), time * 6.4));
      right.go(spot, REACTION, REACTION + reachTime(distance(right.at, spot), right.range), 'run', {
        ease: 'inStop',
        face: bag,
      });
    }
    const pitcher = fielder('投手');
    if (!busy.has(pitcher.actor.id) && (fielded === '一塁手' || fielded === '二塁手')) {
      busy.add(pitcher.actor.id);
      const spot = toward(bag, pitcher.at, 4.5);
      pitcher.go(
        spot,
        REACTION + 0.1,
        REACTION + 0.1 + reachTime(distance(pitcher.at, spot), pitcher.range),
        'run',
        {
          ease: 'inStop',
          face: bag,
        },
      );
    }
  };

  const runnerPlan = (id: string) => plans.find((runner) => runner.id === id);
  const batterPlan = runnerPlan('batter');
  const others = plans.filter((runner) => runner.from > 0);
  const recorded: FieldSlot =
    frame.fieldingSlot && isFieldSlot(frame.fieldingSlot)
      ? frame.fieldingSlot
      : fielderFromDesc(frame.desc);
  // A ground out is an infielder's play whatever an old record says.
  const slot: FieldSlot =
    ['GO', 'DP', 'SH'].includes(frame.result) && OUTFIELD_SLOTS.has(recorded) ? '遊撃手' : recorded;

  const cuts: PlayScript['cuts'] = [];
  const finish = (): PlayScript => {
    const list = [...actors.values()].map((builder) => builder.actor);
    const batter = actors.get('batter')?.actor;
    // On a hit to the outfield the batter takes a turn toward second; otherwise runs through.
    if (batter)
      overrunFirst(batter, landing !== null && Math.hypot(landing.at.x, landing.at.y) > 45);
    for (const item of list) {
      splitSlides(item);
      brakeRuns(item);
    }
    const lastMove = Math.max(0, ...list.flatMap((item) => item.moves.map((move) => move.t1)));
    const duration = Math.max(end, ball.clock, Math.min(lastMove, end + 1.2), 1.2);
    const lastBall = ball.segments.at(-1);
    if (lastBall && (lastBall.kind === 'held' || lastBall.kind === 'gone')) lastBall.t1 = duration;
    return {
      duration,
      actors: list,
      ball: ball.segments,
      calls: calls.sort((a, b) => a.t - b.t),
      scores: scores.sort((a, b) => a - b),
      landing,
      highlights: [...highlights],
      runners: plans,
      outs: plans.filter((runner) => runner.outAt !== undefined).length,
      consistent,
      pace: paceFor(),
      cuts,
    };
  };
  /** Big plays at nearly their own speed; routine outs go by quicker. */
  const paceFor = () => {
    if (result === 'HR') return 1.45;
    if (running) return 1.6;
    const big =
      scores.length > 0 ||
      highlights.has('dive') ||
      highlights.has('homeThrow') ||
      highlights.has('doublePlay') ||
      highlights.has('wall');
    if (big) return 1.55;
    if (['1B', '2B', '3B', 'E'].includes(result)) return 1.7;
    return frame.ball?.kind === 'popup' ? 2.2 : 2.0;
  };

  // ==== Steals ===========================================================================
  if (running) {
    const base = stealerBase(frame.basesBefore);
    const stealer = plans.find((runner) => runner.from === base);
    const pitcher = fielder('投手');
    const catcher = fielder('捕手');
    pitcher.pose('pitch', 0, 0.85, BASES[0]);
    ball.at = { x: 0.6, y: MOUND.y - 1.2, z: HAND + 0.3 };
    ball.clock = 0.85;
    const caughtPitch = 1.27;
    ball.fly({ x: 0, y: -0.9, z: 0.8 }, caughtPitch);
    actor('batter').pose('stand', 0, caughtPitch + 0.3);
    if (!stealer) {
      end = 2.2;
      return finish();
    }
    for (const runner of others) if (runner !== stealer) advance(runner, 0.2);
    const target = stealer.from + 1;
    const bag = baseAt(target);
    const coverSlot: FieldSlot = target === 3 ? '三塁手' : side === 'R' ? '二塁手' : '遊撃手';
    const coverer = fielder(coverSlot);
    busy.add(coverer.actor.id);
    const natural = runBases(stealer.id, stealer.from, target, 0.12, { slide: true })[0]!;
    coverer.go(toward(bag, BASES[0], 0.5), caughtPitch - 0.3, natural - 0.6, 'run', {
      face: BASES[0],
    });
    const release = caughtPitch + 0.7;
    ball.held('f:捕手', release, { x: 0, y: -0.9 }, 1.5);
    catcher.pose('throw', caughtPitch, release + 0.25, bag);
    const flight = throwTime(distance(BASES[0], bag), undefined, catcher.arm);
    const caught = result === 'CS';
    const arrive = caught
      ? Math.min(release + flight, natural - 0.3)
      : Math.max(release + flight, natural + 0.15);
    ball.holdUntil(arrive - flight);
    ball.fly({ ...bag, z: 0.6 }, arrive, 0.05);
    landing = { t: arrive, at: bag, gone: false };
    highlights.add('slide');
    if (/悪送球/.test(frame.desc)) {
      // The throw gets away into the outfield and the runner goes on to the next base.
      const past = toward(BASES[0], bag, distance(BASES[0], bag) + 18);
      ball.roll(past, arrive + 1.5);
      const backer = fielder('中堅手');
      busy.add(backer.actor.id);
      backer.go(toward(past, BASES[0], -0.5), 0.8, arrive + 1.6, 'run', { face: past });
      backer.pose('field', backer.clock, backer.clock + 0.3);
      ball.held(backer.actor.id, backer.clock + 0.3, past, 0.8);
      const next = baseAt(stealer.to ?? target + 1);
      backer.pose('throw', ball.clock - 0.2, ball.clock + 0.3, next);
      ball.fly(
        { ...next, z: GLOVE },
        ball.clock + throwTime(distance(past, next), OUTFIELD_THROW, backer.arm),
      );
      call(natural + 0.1, target, 'safe', true);
      const onward = runBases(stealer.id, target, stealer.to ?? target, natural + 0.6, {
        slide: true,
      });
      end = Math.max(onward.at(-1) ?? natural, ball.clock) + 1.3;
    } else {
      coverer.pose('tag', arrive, arrive + 0.6, baseAt(stealer.from));
      ball.held(coverer.actor.id, arrive + 1.1, bag, 0.7);
      call(Math.max(arrive, natural) + 0.12, target, caught ? 'out' : 'safe', true);
      if (caught) retire(stealer.id, natural + 0.3);
      else actor(stealer.id).go(bag, natural + 0.5, natural + 1.2, 'stand');
      end = Math.max(arrive, natural) + 1.7;
    }
    cover(bag, 1.0);
    return finish();
  }

  // ==== Batted balls =====================================================================
  if (!hasFieldPlay(frame)) return finish();
  const kind = frame.ball?.kind ?? 'line';
  const outfieldSlot = OUTFIELD_SLOTS.has(slot);
  const bunt = result === 'SH' || /バント/.test(frame.desc);
  const infieldHit = result === '1B' && /内野/.test(frame.desc);
  actor('batter').pose(bunt ? 'bunt' : 'swing', 0, 0.3);
  // A left-handed batter is a step nearer first and swings toward it: out of the box sooner.
  const leave = BATTER_START - (side === 'L' ? LEFTY_HEAD_START : 0);
  busy.add(fielderId(slot));

  // ---- Home run ----
  if (result === 'HR') {
    const angle = clamp(angleOf(READY[slot]) + between(-10, 10), -42, 42);
    const wall = fence.at(angle);
    const carry = wall + 6 + rng() * 24;
    const landingPoint = polar(angle, carry);
    const hang = 3.7 + carry / 120 + rng() * 0.6;
    ball.carry({ ...landingPoint, z: 4.5 + (carry - wall) * 0.42 }, hang);
    ball.gone(hang + 2);
    landing = { t: hang, at: landingPoint, gone: true };
    highlights.add('homeRun');
    const chaser = fielder(slot);
    const wallPoint = polar(angle, wall - 1.4);
    chaser.runTo(wallPoint, REACTION, 'run', landingPoint);
    chaser.pose('watch', chaser.clock, hang + 1, landingPoint);
    actor('u:second').pose('signalHomeRun', hang + 0.2, hang + 1.8);
    // The hitter's own way (celebrate.ts): a flipped bat and a long look at the ball first,
    // then the trot; at the plate, the hitter's moment there before the run counts down.
    const hitter = actor('batter').actor.style?.celebrate;
    const admire = hitter ? ADMIRE[hitter.bat] : 0;
    if (admire > 0) actor('batter').pose('watch', 0.3, leave + 0.3 + admire, landingPoint);
    let crossing = 0;
    for (const runner of [...others, ...(batterPlan ? [batterPlan] : [])]) {
      const start = runner.from === 0 ? leave + 0.5 + admire : 0.7 + (3 - runner.from) * 0.15;
      const arrivals = runBases(runner.id, runner.from, 4, start, { action: 'trot' });
      const home = arrivals.at(-1)!;
      crossing = Math.max(crossing, home);
      if (runner.from === 0 && hitter) actor(runner.id).pose('homePlate', home, home + 0.6);
      scoreRun(runner.id, home);
    }
    actor('c:third').pose('celebrate', Math.max(hang, crossing - 4.5), crossing - 3.6, BASES[3]);
    // The plate cleared for the trot: the catcher and the umpire step off to the first-base
    // side, out of the way of the camera behind the plate (the runners come in from third).
    const stepAside = (who: ActorBuilder, to: P2, t0: number) => {
      const start = Math.max(t0, who.clock);
      who.go(to, start, start + 0.6 + distance(who.at, to) / 2.6, 'jog', {
        ease: 'inStop',
        face: BASES[3],
      });
    };
    if (slot !== '捕手') stepAside(fielder('捕手'), { x: 4.2, y: -1.3 }, hang + 0.6);
    stepAside(actor('u:home'), { x: 2.3, y: -3.3 }, hang + 0.9);
    cover(landingPoint, 0.35);
    end = crossing + 1.2;
    // The trot round the bases is cut: from just after the ball lands to the last of them
    // coming in to the plate.
    const cutFrom = hang + 1;
    const cutTo = crossing - 2.6;
    if (cutTo - cutFrom > 1) cuts.push({ from: cutFrom, to: cutTo });
    return finish();
  }

  // ---- Bunts: a sacrifice, or a failed one that cuts down the lead runner ----
  if (bunt && (result === 'SH' || result === 'GO')) {
    const angle =
      slot === '三塁手'
        ? between(-32, -20)
        : slot === '一塁手'
          ? between(20, 32)
          : between(-10, 10);
    const roll = slot === '捕手' ? 2.4 : 6 + rng() * 5;
    const spot = polar(angle, roll);
    const grounder: Grounder = { angle, speed: 7.8, slowing: 3.4 };
    ball.fly(onGround(polar(angle, 1.4)), 0.22);
    const rolled = grounderTime(grounder, roll);
    ball.roll(spot, Number.isFinite(rolled) ? Math.max(0.8, rolled) : 1.8);
    const charger = fielder(slot);
    const fielded = Math.max(ball.clock, reachTime(distance(charger.at, spot), charger.range));
    ball.holdUntil(fielded);
    charger.go(spot, REACTION, fielded, 'run', { face: spot });
    charger.pose('field', fielded, fielded + 0.3, spot);
    landing = { t: fielded, at: spot, gone: false };
    const forced = plans.find((runner) => runner.from > 0 && runner.outAt !== undefined);
    const target = forced?.outAt ?? 1;
    const receiverSlot: FieldSlot =
      target === 1
        ? slot === '一塁手'
          ? '二塁手'
          : '一塁手'
        : target === 2
          ? '遊撃手'
          : slot === '三塁手'
            ? '遊撃手'
            : '三塁手';
    const receiver = fielder(receiverSlot);
    busy.add(receiver.actor.id);
    const bag = baseAt(target);
    receiver.runTo(toward(bag, BASES[0], 0.5), REACTION, 'run', spot);
    const release = fielded + 0.55;
    ball.held(charger.actor.id, release, spot, 0.6);
    charger.pose('throw', release - 0.25, release + 0.25, bag);
    const arrive = release + throwTime(distance(spot, bag), undefined, charger.arm);
    ball.fly({ ...bag, z: GLOVE }, arrive);
    receiver.pose('stretch', Math.min(receiver.clock, arrive - 0.3), arrive + 0.5, spot);
    ball.held(receiver.actor.id, arrive + 1, bag);
    let firstArrival: number;
    if (batterPlan?.outAt === 1) {
      firstArrival = runBases('batter', 0, 1, leave, {
        arriveAt: Math.max(arrive + 0.35, 4.1),
      })[0]!;
      call(arrive + 0.04, 1, 'out', firstArrival - arrive < 0.45);
      retire('batter', firstArrival);
    } else firstArrival = runBases('batter', 0, 1, leave)[0]!;
    for (const runner of others) {
      if (runner.outAt !== undefined) {
        const reached = runBases(runner.id, runner.from, runner.outAt, 0.25, {
          slide: true,
          arriveAt: arrive + 0.3,
        }).at(-1)!;
        call(arrive + 0.04, runner.outAt, 'out', reached - arrive < 0.45);
        retire(runner.id, reached);
      } else advance(runner, 0.15);
    }
    cover(spot, 0.3);
    end = Math.max(arrive, firstArrival) + 1.4;
    return finish();
  }

  // ---- Ground balls at an infielder ----
  if (
    (kind === 'ground' || result === 'DP') &&
    !outfieldSlot &&
    result !== '2B' &&
    result !== '3B'
  ) {
    const ready = READY[slot];
    const through = result === '1B' && !infieldHit;
    // How far from the fielder it is hit: at them, a few steps away, or a dive.
    let lateral = (rng() - 0.5) * 7;
    const sign = lateral < 0 ? -1 : 1;
    const diving =
      !through &&
      !infieldHit &&
      result !== 'E' &&
      rng() < 0.12 &&
      slot !== '投手' &&
      slot !== '捕手';
    if (diving) lateral = sign * between(7.5, 9.5);
    if (infieldHit) lateral = sign * between(5, 7);
    if (through) lateral = sign * between(7, 10);
    const readyDistance = Math.hypot(ready.x, ready.y);
    let angle =
      angleOf(ready) + (Math.asin(clamp(lateral / readyDistance, -0.9, 0.9)) * 180) / Math.PI;
    if (slot === '投手') angle = between(-7, 7);
    if (slot === '捕手') angle = between(-25, 25);
    angle = clamp(angle, -43, 43);
    const grounder: Grounder = {
      angle,
      speed: slot === '捕手' ? 6.5 : infieldHit ? between(15, 18) : between(22, 32),
      slowing: slot === '捕手' ? 4 : infieldHit ? 3.4 : 4.6,
    };
    const along = Math.sqrt(Math.max(1, readyDistance ** 2 - lateral ** 2));
    const meetBase = Math.min(
      slot === '捕手'
        ? between(2.4, 3.6)
        : slot === '投手'
          ? between(14.5, 16)
          : along - (grounder.speed < 21 ? 3.5 : 0.6),
      // A roller that dies short of the fielder is met where it is still going.
      grounderReach(grounder) - 0.8,
    );

    if (through) {
      // Past the diving infielder and on into the outfield.
      const outfieldPick: FieldSlot = angle < -15 ? '左翼手' : angle > 15 ? '右翼手' : '中堅手';
      busy.add(fielderId(outfieldPick));
      const diver = fielder(slot);
      const passing = polar(angle, meetBase);
      const passTime = grounderTime(grounder, meetBase);
      diver.go(
        toward(diver.at, passing, Math.max(0, distance(diver.at, passing) - 1.6)),
        REACTION,
        Number.isFinite(passTime) ? passTime : 1,
        'dive',
        { face: passing },
      );
      const pickupAt = Math.min(grounderReach(grounder) - 1, between(56, 64));
      const picked = hopGrounder(ball, grounder, pickupAt, rng);
      const outfielder = fielder(outfieldPick);
      const pickupTime = Math.max(
        picked.t,
        reachTime(distance(outfielder.at, picked.at), outfielder.range),
      );
      ball.holdUntil(pickupTime);
      outfielder.go(toward(picked.at, BASES[0], 0.7), REACTION + 0.15, pickupTime, 'run', {
        face: BASES[0],
      });
      landing = { t: picked.t, at: picked.at, gone: false };
      return outfieldHit(outfieldPick, picked.at, pickupTime);
    }

    // Where the fielder can get to in time (the glove reaching the last metre; a dive the
    // last DIVE_REACH of it, in DIVE_TIME): a few steps further along the ball's way if need
    // be. A ball no one could get to is hit a little softer, so the fielder can.
    const from = fielder(slot).at;
    const range = fielder(slot).range;
    const inTime = (metres: number) => {
      const arrives = grounderTime(grounder, metres);
      if (!Number.isFinite(arrives)) return false;
      const gap = distance(from, polar(angle, metres));
      return diving
        ? reachTime(Math.max(0, gap - DIVE_REACH), range) + DIVE_TIME <= arrives + 0.1
        : reachTime(Math.max(0, gap - 1), range) <= arrives + 0.05;
    };
    let meetAt = meetBase;
    for (let softer = 0; softer < 12; softer++) {
      const ballReach = grounderReach(grounder) - 0.3;
      meetAt = meetBase;
      while (!inTime(meetAt) && meetAt + 0.5 < Math.min(ballReach, meetBase + 6)) meetAt += 0.5;
      if (inTime(meetAt)) break;
      // Softer, as long as it still gets there.
      const softened = { ...grounder, speed: grounder.speed - 1.5 };
      if (softened.speed < 12 || grounderReach(softened) - 0.3 < meetBase + 0.5) break;
      grounder.speed = softened.speed;
    }
    if (!inTime(meetAt)) meetAt = meetBase;
    const meetPoint = polar(angle, meetAt);
    const glove = fielder(slot);
    const arrives = grounderTime(grounder, meetAt);
    const fieldTime = Number.isFinite(arrives) ? arrives : 1.6;
    hopGrounder(ball, grounder, meetAt, rng);
    const chargeEnd = Math.max(REACTION + 0.25, fieldTime - (diving ? DIVE_TIME - 0.1 : 0.04));
    // As far as a fielder can get by then (the glove reaching out for the rest).
    const within = FIELDER_SPEED * range * Math.max(0.1, chargeEnd - REACTION - ACCELERATION * 0.5);
    const wanted = diving
      ? Math.max(0, distance(glove.at, meetPoint) - DIVE_REACH)
      : distance(glove.at, meetPoint);
    glove.go(
      toward(glove.at, meetPoint, Math.min(wanted, within)),
      REACTION,
      chargeEnd,
      distance(glove.at, meetPoint) > 2 ? 'run' : 'shuffle',
      { face: BASES[0] },
    );
    if (diving) {
      highlights.add('dive');
      glove.go(meetPoint, glove.clock, fieldTime + 0.1, 'dive', { face: meetPoint });
    }
    landing = { t: fieldTime, at: meetPoint, gone: false };

    if (result === 'E') {
      // It gets away from the glove: the fielder chases it down, too late to throw.
      glove.pose('bobble', fieldTime, fieldTime + 0.4, meetPoint);
      const loose = { x: meetPoint.x + between(-1.5, 1.5), y: meetPoint.y + between(1.8, 3.5) };
      ball.fly(onGround(loose), fieldTime + 0.42);
      ball.roll(toward(loose, meetPoint, -1), fieldTime + 1);
      glove.go(ball.at, fieldTime + 0.4, fieldTime + 1.05, 'run');
      glove.pose('field', glove.clock, glove.clock + 0.35, ball.at);
      ball.holdUntil(glove.clock);
      ball.held(glove.actor.id, glove.clock + 1.4, ball.at, 0.8);
      const firstArrival = runBases('batter', 0, 1, leave)[0]!;
      call(firstArrival + 0.05, 1, 'safe', false);
      for (const runner of others) advance(runner, 0.15);
      cover(meetPoint, 0.25);
      end = Math.max(firstArrival, ball.clock) + 1.2;
      return finish();
    }
    glove.pose(
      diving ? 'dive' : 'field',
      Math.max(glove.clock, fieldTime),
      fieldTime + (diving ? 0.75 : 0.28),
      meetPoint,
    );
    const release0 =
      fieldTime + (diving ? 0.95 : TRANSFER) + rng() * 0.15 + (infieldHit ? 0.25 : 0);
    ball.held(glove.actor.id, release0, meetPoint, 0.7);
    for (const runner of others)
      if (runner.outAt === undefined)
        advance(runner, twoOut ? 0.08 : runner.from === 3 ? 0.45 : 0.12);

    const forced = plans.find((runner) => runner.from > 0 && runner.outAt !== undefined);
    if (forced) {
      // ---- A force at second or third (then, on a double play, the relay to first) ----
      const target = forced.outAt!;
      const bag = baseAt(target);
      const receiverSlot: FieldSlot =
        target === 3
          ? slot === '三塁手'
            ? '遊撃手'
            : '三塁手'
          : slot === '二塁手' || slot === '一塁手'
            ? '遊撃手'
            : '二塁手';
      const receiver = fielder(receiverSlot);
      busy.add(receiver.actor.id);
      receiver.runTo(toward(bag, BASES[0], 0.4), REACTION + 0.05, 'run', meetPoint);
      const flight = throwTime(distance(meetPoint, bag), undefined, glove.arm);
      const release = Math.max(release0, receiver.clock - flight + 0.1);
      const arrive = release + flight;
      ball.holdUntil(release);
      glove.pose('throw', release - 0.25, release + 0.2, bag);
      ball.fly({ ...bag, z: GLOVE }, arrive);
      const reached = runBases(forced.id, forced.from, target, 0.1, {
        slide: true,
        arriveAt: arrive + between(0.25, 0.6),
      }).at(-1)!;
      call(arrive + 0.04, target, 'out', reached - arrive < 0.4);
      retire(forced.id, reached);
      if (result === 'DP') {
        highlights.add('doublePlay');
        const relay = arrive + 0.36;
        receiver.pose('throw', arrive, relay + 0.2, BASES[1]);
        ball.held(receiver.actor.id, relay, bag, HAND);
        const coverSlot: FieldSlot = slot === '一塁手' ? '投手' : '一塁手';
        const first = fielder(coverSlot);
        busy.add(first.actor.id);
        first.runTo(toward(BASES[1], BASES[0], 0.4), REACTION, 'run', bag);
        const relayArrive = relay + throwTime(distance(bag, BASES[1]), undefined, receiver.arm);
        first.pose('stretch', Math.min(first.clock, relayArrive - 0.3), relayArrive + 0.4, bag);
        ball.fly({ ...BASES[1], z: GLOVE }, relayArrive);
        ball.held(first.actor.id, relayArrive + 1, BASES[1]);
        const batterReached = runBases('batter', 0, 1, leave, {
          arriveAt: Math.max(4.0, relayArrive + between(0.12, 0.4)),
        })[0]!;
        call(relayArrive + 0.04, 1, 'out', batterReached - relayArrive < 0.3);
        retire('batter', batterReached);
        end = Math.max(relayArrive, batterReached) + 1.4;
      } else {
        ball.held(receiver.actor.id, arrive + 1, bag);
        const batterReached = runBases('batter', 0, 1, leave)[0]!;
        const past = toward(BASES[1], { x: 30, y: 24 }, 3);
        actor('batter').go(past, batterReached, batterReached + 0.5, 'run', { ease: 'out' });
        actor('batter').go(BASES[1], batterReached + 0.6, batterReached + 1.2, 'jog');
        end = Math.max(arrive, batterReached) + 1.3;
      }
      cover(meetPoint, 0.25);
      return finish();
    }

    // ---- To first ----
    const batterOut = batterPlan?.outAt === 1;
    const unassisted = slot === '一塁手' && distance(meetPoint, BASES[1]) < 7;
    const natural =
      leave +
      ACCELERATION +
      pathLength(basePath(0, 1, 0).map((point) => point.at)) / actor('batter').speed;
    let arrive: number;
    if (unassisted) {
      const setOff = Math.max(release0 - 0.3, glove.clock);
      const toBag = setOff + distance(glove.at, BASES[1]) / (FIELDER_SPEED * glove.range) + 0.25;
      arrive = toBag;
      glove.go(BASES[1], setOff, toBag, 'run', { face: BASES[1] });
      ball.holdUntil(toBag);
      ball.held(glove.actor.id, toBag + 0.8, BASES[1]);
    } else {
      const receiverSlot: FieldSlot = slot === '一塁手' ? '投手' : '一塁手';
      const receiver = fielder(receiverSlot);
      busy.add(receiver.actor.id);
      receiver.runTo(toward(BASES[1], BASES[0], 0.4), REACTION, 'run', meetPoint);
      const flight = throwTime(distance(meetPoint, BASES[1]), undefined, glove.arm);
      let release = Math.max(release0, receiver.clock - flight + 0.05);
      // An infield hit beats the throw by a step.
      if (!batterOut && release + flight < natural + 0.08)
        release = natural + between(0.08, 0.2) - flight;
      arrive = release + flight;
      ball.holdUntil(release);
      glove.pose('throw', release - 0.25, release + 0.2, BASES[1]);
      ball.fly({ ...BASES[1], z: GLOVE }, arrive);
      receiver.pose('stretch', Math.min(receiver.clock, arrive - 0.3), arrive + 0.45, meetPoint);
      ball.held(receiver.actor.id, arrive + 0.9, BASES[1]);
    }
    if (batterOut) {
      const reached = runBases('batter', 0, 1, leave, {
        arriveAt: Math.max(natural, arrive + between(0.15, 0.9)),
      })[0]!;
      call(arrive + 0.04, 1, 'out', reached - arrive < 0.35);
      retire('batter', reached);
      end = Math.max(arrive, reached) + 1.3;
    } else {
      const reached = runBases('batter', 0, 1, leave)[0]!;
      call(Math.max(arrive, reached) + 0.05, 1, 'safe', true);
      const past = toward(BASES[1], { x: 30, y: 24 }, 3.2);
      actor('batter').go(past, reached, reached + 0.5, 'run', { ease: 'out' });
      actor('batter').go(BASES[1], reached + 0.6, reached + 1.3, 'jog');
      highlights.add('slide');
      end = Math.max(arrive, reached) + 1.3;
    }
    backUpFirst(meetPoint, arrive, slot);
    cover(meetPoint, 0.25);
    return finish();
  }

  // ---- Caught (or dropped) in the air ----
  if (result === 'FO' || result === 'SF' || result === 'E') {
    const ready = READY[slot];
    const airKind: 'line' | 'fly' | 'popup' = kind === 'ground' ? 'line' : kind;
    let spot: P2;
    if (slot === '捕手') spot = { x: between(-9, 9), y: between(-11, -3) };
    else if (!outfieldSlot) {
      const reach = airKind === 'line' ? 1.2 : 7;
      spot = { x: ready.x + between(-reach, reach), y: ready.y + between(-reach, reach * 0.4) };
    } else {
      const depth = airKind === 'line' ? -between(12, 22) : between(-10, 12);
      spot = { x: ready.x + between(-10, 10), y: ready.y + depth };
      const wall = fence.at(angleOf(spot));
      if (Math.hypot(spot.x, spot.y) > wall - 2)
        spot = polar(angleOf(spot), wall - between(2, 3.5));
    }
    const metres = Math.hypot(spot.x - CONTACT.x, spot.y - CONTACT.y);
    let hang = hangTime(airKind, metres, rng);
    const catcherBuilder = fielder(slot);
    const need = reachTime(distance(catcherBuilder.at, spot), catcherBuilder.range);
    let dive = outfieldSlot && result !== 'E' && rng() < 0.08;
    if (need > hang - 0.12) {
      if (outfieldSlot && need - hang < 0.7 && result !== 'E') dive = true;
      else hang = need + 0.2;
    }
    const catchHeight = dive ? 0.45 : airKind === 'line' ? GLOVE : 2.1;
    ball.carry({ ...spot, z: catchHeight }, hang);
    landing = { t: hang, at: spot, gone: false };
    if (dive) {
      highlights.add('dive');
      const launch = toward(
        catcherBuilder.at,
        spot,
        Math.max(0, distance(catcherBuilder.at, spot) - 2.6),
      );
      catcherBuilder.go(launch, REACTION, hang - 0.32, 'run', { face: spot, ease: 'in' });
      catcherBuilder.go(spot, hang - 0.32, hang + 0.05, 'dive', { face: spot });
      catcherBuilder.pose('dive', hang + 0.05, hang + 0.8, spot);
    } else {
      catcherBuilder.go(
        spot,
        REACTION,
        Math.max(REACTION + 0.35, Math.min(hang - 0.25, need)),
        'run',
        {
          face: spot,
          ease: 'inOut',
        },
      );
      catcherBuilder.pose(
        airKind === 'line' ? 'catch' : 'catchHigh',
        Math.max(catcherBuilder.clock, hang - 0.35),
        hang + 0.4,
        spot,
      );
    }
    if (outfieldSlot && Math.hypot(spot.x, spot.y) > fence.at(angleOf(spot)) - 5)
      highlights.add('wall');
    const dropped = result === 'E';
    if (dropped) {
      const loose = { x: spot.x + between(-1.5, 1.5), y: spot.y + between(-2.5, -1) };
      ball.fly(onGround(loose), hang + 0.5);
      ball.roll(toward(loose, BASES[0], 1.5), hang + 1.2);
      catcherBuilder.go(ball.at, hang + 0.4, hang + 1.3, 'run');
      catcherBuilder.pose('field', catcherBuilder.clock, catcherBuilder.clock + 0.35, ball.at);
      ball.holdUntil(catcherBuilder.clock);
      ball.held(catcherBuilder.actor.id, catcherBuilder.clock + 1.2, ball.at, 0.8);
    } else ball.held(catcherBuilder.actor.id, hang + 0.6, spot, catchHeight);

    let firstArrival = runBases('batter', 0, 1, leave)[0]!;
    if (!dropped) {
      call(
        hang + 0.1,
        outfieldSlot ? 2 : slot === '捕手' ? 4 : slot === '三塁手' ? 3 : 1,
        'out',
        false,
        spot,
      );
      retire('batter', Math.min(firstArrival, hang + 0.4));
    } else call(firstArrival + 0.05, 1, 'safe', false);
    let throwHome = false;
    for (const runner of others) {
      if (runner.to === 4 && result === 'SF') {
        // Tagging up: back to third, gone as the ball is caught; the throw home is late.
        throwHome = true;
        actor(runner.id).go(BASES[3], 0.15, 0.7, 'jog', { face: spot });
        const home = runBases(runner.id, 3, 4, hang + 0.04, { slide: true })[0]!;
        const release = hang + 0.75;
        const flight = throwTime(distance(spot, BASES[0]), OUTFIELD_THROW, catcherBuilder.arm);
        const arrive = Math.max(release + flight, home + 0.12);
        catcherBuilder.pose('throw', release - 0.3, release + 0.2, BASES[0]);
        ball.holdUntil(arrive - flight);
        ball.fly({ x: 0.5, y: 0.7, z: 0.9 }, arrive, 0.1);
        const catcher = fielder('捕手');
        busy.add(catcher.actor.id);
        catcher.go({ x: 0.7, y: 1.2 }, hang - 0.6, hang, 'shuffle', { face: spot });
        catcher.pose('tag', arrive - 0.05, arrive + 0.5, BASES[3]);
        ball.held('f:捕手', arrive + 0.8, { x: 0.7, y: 1.2 });
        call(Math.max(arrive, home) + 0.05, 4, 'safe', true);
        scoreRun(runner.id, home);
        highlights.add('homeThrow');
        end = Math.max(end, arrive + 1.4);
      } else if (runner.to !== null && runner.to > runner.from) {
        advance(runner, dropped ? hang : 0.2);
      } else {
        // Halfway, and back once it is caught.
        const builder = actor(runner.id);
        const half = toward(baseAt(runner.from), baseAt(runner.from + 1), twoOut ? 12 : 6.5);
        builder.go(half, 0.2, Math.min(hang, 1.8), 'run');
        builder.go(toward(baseAt(runner.from), half, 0.5), hang + 0.1, hang + 1.4, 'run');
      }
    }
    if (!throwHome && !dropped && outfieldSlot) {
      // The ball back in to the infield.
      const cut = toward(spot, BASES[2], distance(spot, BASES[2]) * 0.6);
      const release = hang + 0.95;
      catcherBuilder.pose('throw', release - 0.3, release + 0.2, cut);
      ball.holdUntil(release);
      ball.fly({ ...cut, z: 1.4 }, release + throwTime(distance(spot, cut), 22));
    }
    firstArrival = Math.min(firstArrival, hang + 1);
    cover(spot, 0.3);
    end = Math.max(end, hang + 1.6, dropped ? firstArrival + 1 : 0, ball.clock + 0.5);
    return finish();
  }

  // ---- Hits to the outfield: singles, doubles, triples ----
  const extra = result === '2B' || result === '3B';
  let fieldSlot: FieldSlot = outfieldSlot
    ? slot
    : angleOf(READY[slot]) < -12
      ? '左翼手'
      : angleOf(READY[slot]) > 12
        ? '右翼手'
        : '中堅手';
  let angle: number;
  if (extra) {
    const gap = frame.spray === 'center' || /[左右]中/.test(frame.desc);
    const fieldAngle = angleOf(READY[fieldSlot]);
    const sideSign = fieldAngle === 0 ? (rng() < 0.5 ? -1 : 1) : Math.sign(fieldAngle);
    angle = gap ? sideSign * between(14, 25) : sideSign * between(35, 43);
    if (/左中/.test(frame.desc)) angle = -between(14, 25);
    if (/右中/.test(frame.desc)) angle = between(14, 25);
    if (fieldSlot === '中堅手' && !gap) angle = between(-7, 7);
    fieldSlot = Math.abs(angle) < 12 ? '中堅手' : angle < 0 ? '左翼手' : '右翼手';
  } else angle = angleOf(READY[fieldSlot]) + between(-11, 11);
  angle = clamp(angle, -43.5, 43.5);
  busy.add(fielderId(fieldSlot));
  const wall = fence.at(angle);
  const airKind = kind === 'line' || kind === 'ground' ? 'line' : 'fly';
  const carry = extra ? Math.min(wall - 9, between(72, 94)) : between(42, 58);
  const touch = polar(angle, carry);
  const hang = airKind === 'line' ? 0.85 + carry / 34 : 2.3 + carry / 52;
  const rollTo = extra
    ? polar(angle, wall - between(1.2, 2.6))
    : polar(angle, carry + between(6, 12));
  ball.carry(onGround(touch), hang);
  ball.fly(
    onGround(toward(touch, rollTo, Math.min(7, distance(touch, rollTo) * 0.5))),
    hang + 0.45,
  );
  ball.roll(rollTo, hang + (extra ? between(1.6, 2.4) : between(0.9, 1.4)));
  landing = { t: hang, at: touch, gone: false };
  const outfielder = fielder(fieldSlot);
  const pickupTime = Math.max(
    ball.clock,
    reachTime(distance(outfielder.at, rollTo), outfielder.range),
  );
  ball.holdUntil(pickupTime);
  outfielder.go(toward(rollTo, BASES[0], 0.8), REACTION, pickupTime, 'run', { face: rollTo });
  if (extra && distance(rollTo, polar(angle, wall)) < 4) highlights.add('wall');
  return outfieldHit(fieldSlot, rollTo, pickupTime);

  /** After an outfielder picks up a hit: the runners as the record has them, the throw in. */
  function outfieldHit(fieldSlot: FieldSlot, pickup: P2, pickupTime: number): PlayScript {
    const outfielder = fielder(fieldSlot);
    outfielder.pose('field', pickupTime, pickupTime + 0.3, pickup);
    ball.held(outfielder.actor.id, pickupTime + 0.55, pickup, 0.8);
    const release = pickupTime + 0.55;
    let homeRunner: { id: string; home: number } | null = null;
    let batterArrival = 0;
    for (const runner of [...others, ...(batterPlan ? [batterPlan] : [])]) {
      if (runner.to === null || runner.to === runner.from) continue;
      const start = runner.from === 0 ? leave : twoOut ? 0.05 : 0.18;
      const arrivals = runBases(runner.id, runner.from, runner.to, start, {
        slide: runner.from === 0 && runner.to === 3,
      });
      const last = arrivals.at(-1)!;
      if (runner.to === 4) {
        if (runner.from <= 2 && (!homeRunner || last > homeRunner.home))
          homeRunner = { id: runner.id, home: last };
        scoreRun(runner.id, last);
      } else if (runner.from === 0) {
        batterArrival = last;
        // Rounding the last base and back.
        const bag = baseAt(runner.to);
        const builder = actor('batter');
        if (runner.to < 3) {
          builder.go(toward(bag, baseAt(runner.to + 1), 3.5), last, last + 0.55, 'run', {
            ease: 'out',
          });
          builder.go(bag, last + 0.65, last + 1.3, 'jog');
        }
      } else {
        const builder = actor(runner.id);
        if (runner.to < 3) {
          builder.go(toward(baseAt(runner.to), baseAt(runner.to + 1), 3), last, last + 0.5, 'run', {
            ease: 'out',
          });
          builder.go(baseAt(runner.to), last + 0.6, last + 1.2, 'jog');
        }
      }
    }
    if (homeRunner)
      actor('c:third').pose(
        'wave',
        Math.max(0.2, homeRunner.home - 2.8),
        homeRunner.home - 1.2,
        BASES[0],
      );
    outfielder.pose('throw', release - 0.3, release + 0.25, BASES[2]);
    const homeFlight = throwTime(distance(pickup, BASES[0]), OUTFIELD_THROW, outfielder.arm);
    // A play at the plate when the throw comes in close behind the runner (a fast runner who
    // is in well before it sees the ball go to the cut-off man).
    if (
      homeRunner &&
      homeRunner.home - release < 2.6 &&
      release + homeFlight < homeRunner.home + HOME_THROW_LATE
    ) {
      // A play at the plate: the throw home is a step late.
      const flight = homeFlight;
      const arrive = Math.max(release + flight, homeRunner.home + 0.12);
      ball.holdUntil(arrive - flight);
      ball.fly({ x: 0.6, y: 0.8, z: 0.9 }, arrive, 0.12);
      const catcher = fielder('捕手');
      busy.add(catcher.actor.id);
      catcher.go({ x: 0.7, y: 1.2 }, 0.5, 1.4, 'shuffle', { face: pickup });
      catcher.pose('tag', arrive - 0.05, arrive + 0.5, BASES[3]);
      ball.held('f:捕手', arrive + 0.9, { x: 0.7, y: 1.2 });
      const runner = actor(homeRunner.id);
      const lastLeg = runner.actor.moves.find(
        (move) => Math.abs(move.t1 - homeRunner!.home) < 1e-6,
      );
      if (lastLeg) lastLeg.action = 'slide';
      call(Math.max(arrive, homeRunner.home) + 0.05, 4, 'safe', true);
      highlights.add('homeThrow');
      end = Math.max(end, arrive + 1.5);
    } else {
      // To the cut-off man, who holds it.
      const cutSlot: FieldSlot = angleOf(pickup) > 0 ? '二塁手' : '遊撃手';
      const cut = toward(BASES[2], pickup, Math.min(24, distance(BASES[2], pickup) * 0.45));
      const cutter = fielder(cutSlot);
      busy.add(cutter.actor.id);
      cutter.runTo(cut, REACTION + 0.3, 'run', pickup);
      const arrive = release + throwTime(distance(pickup, cut), OUTFIELD_THROW, outfielder.arm);
      ball.fly({ ...cut, z: 1.6 }, arrive, 0.08);
      cutter.pose('catch', Math.min(cutter.clock, arrive - 0.1), arrive + 0.4, pickup);
      ball.held(cutter.actor.id, arrive + 1.4, cut, 1.4);
      end = Math.max(end, arrive + 1.2);
    }
    if (result === '3B' && batterArrival) {
      call(batterArrival + 0.08, 3, 'safe', true);
      highlights.add('slide');
    }
    cover(pickup, 0.3);
    end = Math.max(end, batterArrival + 1.4);
    return finish();
  }
}
