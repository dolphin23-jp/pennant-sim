import type { LiveFrame } from '../liveTimeline';
import type { ReplayPitch } from '../pitchReplay';
import {
  ballAt,
  figureAt,
  kitFor,
  type BallFrame,
  type FigureFrame,
  type SceneEnv,
  type Teams,
} from './broadcastScene';
import { fitFov, type CameraPose, type Viewport } from './camera';
import type { Rgb } from './colors';
import { buildSkeleton, type Kit } from './figures';
import { CONTACT, angleOf, batterSpot, type FenceProfile, type P2, type P3 } from './fieldGeometry';
import { pitchPath } from './pitchFlight';
import { arrival, pitchScene } from './pitchScene';
import {
  WIPE,
  baseCamera,
  homeRunCamera,
  replayCamera,
  replayLength,
  replayPlan,
  type ReplayPlan,
} from './replay';
import {
  buildPlayScript,
  hasFieldPlay,
  scriptTime,
  screenSeconds,
  type PlayScript,
} from './playScript';
import { PITCHER_FIELDING, STAND, mixPose } from './poses';

/*
 * The broadcast's direction: what the picture shows at a moment of the replay. The
 * replay's clock (useLivePlayback) moves a pitch or a play at a time; between its ticks the
 * broadcast runs on its own clock, timed so each pitch reaches the plate on its tick and a
 * play starts with the contact. The shots: the center-field camera for the pitches, a
 * close-up of the batter stepping in, and the camera high behind the plate following the
 * ball for the play.
 */

/** The replay's timing with the broadcast on (milliseconds at 1×). */
export const BROADCAST_TIMING = {
  /** From a new batter to the first pitch reaching the plate. */
  firstPitchMs: 2600,
  /** From one pitch reaching the plate to the next. */
  pitchMs: 1850,
  /** A play stays up this long after it ends. */
  playTailMs: 800,
  /** A strikeout or a walk at the plate stays up this long. */
  plateHoldMs: 2000,
} as const;

/** The first part of a play stays on the center-field camera (seconds at 1×). */
const CONTACT_SHOT = 0.42;

export type Moment =
  | { kind: 'idle'; time: number }
  | { kind: 'pitch'; index: number; tau: number; time: number }
  | { kind: 'play'; shown: number; time: number };

export interface StageClock {
  frame: number;
  pitch: number;
  resolved: boolean;
  /** Seconds at 1× since the stage last moved on, and since the frame began. */
  elapsed: number;
  frameElapsed: number;
  /** The replay's wait at this stage before it moves on (seconds at 1×). */
  delay: number;
}

/** A time of the play on screen at 1× (the inverse of scriptTime). */
export function onScreen(script: Pick<PlayScript, 'pace' | 'cuts'>, t: number): number {
  let skipped = 0;
  for (const cut of script.cuts) if (t >= cut.to) skipped += cut.to - cut.from;
  return (t - skipped) / script.pace;
}

const isRunning = (result: string) => result === 'SB' || result === 'CS';

/** Where the broadcast is for a stage of the replay. */
export function momentFor(
  clock: StageClock,
  frame: LiveFrame | undefined,
  pitches: readonly ReplayPitch[],
  throws: 'R' | 'L',
): Moment {
  const time = clock.frameElapsed;
  if (!frame || clock.frame < 0) return { kind: 'idle', time: clock.elapsed };
  if (isRunning(frame.result)) return { kind: 'play', shown: clock.frameElapsed, time };
  const arrivalOf = (index: number) => {
    const pitch = pitches[index];
    return pitch ? arrival(pitchPath(pitch, throws, pitch.call === 'inPlay')) : 1.2;
  };
  if (clock.resolved) {
    if (hasFieldPlay(frame)) return { kind: 'play', shown: clock.elapsed, time };
    const last = Math.max(0, pitches.length - 1);
    return { kind: 'pitch', index: last, tau: arrivalOf(last) + clock.elapsed, time };
  }
  const k = clock.pitch;
  // The next pitch reaches the plate when the replay ticks on.
  if (k < pitches.length) {
    const start = clock.delay - arrivalOf(k);
    if (clock.elapsed >= start || k === 0)
      return { kind: 'pitch', index: k, tau: clock.elapsed - start, time };
  }
  const previous = Math.min(k, pitches.length) - 1;
  if (previous < 0) return { kind: 'pitch', index: 0, tau: -1, time };
  return { kind: 'pitch', index: previous, tau: arrivalOf(previous) + clock.elapsed, time };
}

export type ShotKind = 'battery' | 'closeup' | 'wide' | 'establish' | 'base' | 'replay';

export interface Composition {
  shot: ShotKind;
  camera: CameraPose;
  figures: Array<{ figure: FigureFrame; kit: Kit }>;
  ball: BallFrame;
  /** The bat dropped on the ground after the swing. */
  bat: { knob: P3; tip: P3 } | null;
  /** The play's script (for the banner's and the replay's timing). */
  script: PlayScript | null;
  /** 0-1: a quick dip between pitches. */
  dip: number;
  /** The flash where the bat meets the ball (strength 1 → 0). */
  impact: { at: P3; strength: number } | null;
  /** Fireworks over the outfield after a home run: seconds since the first went up. */
  fireworks: { time: number; seed: string; angle: number; reach: number; colors: Rgb[] } | null;
  /** The replay: its tag on screen, the wipe across (0-1, null between the wipes). */
  replay: { tag: boolean; wipe: number | null; color: Rgb } | null;
  /** Changes at every cut (the ball's streak starts again). */
  cut: string;
}

export interface DirectorSetup {
  gameId: string;
  fence: FenceProfile;
  home: Teams['home'];
  away: Teams['away'];
  homeKey: string;
}

const BATTERY_DISTANCE = 124;

const WIDE_ONE: ReplayPitch = {
  n: 1,
  type: '直球',
  kmh: 105,
  x: 3.2,
  z: 0.2,
  call: 'ball',
  balls: 4,
  strikes: 0,
};

function batteryCamera(viewport: Viewport): CameraPose {
  const aspect = viewport.width / Math.max(1, viewport.height);
  // Enough width for the batter and the umpire on a narrow stage.
  const across =
    (2 * Math.atan(Math.tan(Math.atan(3.4 / BATTERY_DISTANCE)) / aspect) * 180) / Math.PI;
  return {
    position: { x: -1.1, y: BATTERY_DISTANCE, z: 6.4 },
    target: { x: 0.15, y: 0, z: 1.0 },
    fov: Math.max(2.3, across),
  };
}

function closeupCamera(side: 'R' | 'L', time: number, viewport: Viewport): CameraPose {
  const box = batterSpot(side);
  const from = side === 'R' ? 1 : -1;
  const drift = Math.min(1, time / 2.2) * 0.6;
  const aspect = viewport.width / Math.max(1, viewport.height);
  return {
    position: { x: box.x + from * 13, y: box.y + 5.5 - drift, z: 1.55 },
    target: { x: box.x, y: box.y, z: 1.38 },
    fov: aspect < 1.2 ? 11.5 : 8.5,
  };
}

function establishCamera(time: number): CameraPose {
  const angle = -0.35 + time * 0.04;
  return {
    position: { x: Math.sin(angle) * 70, y: -62 + Math.cos(angle) * 4, z: 40 },
    target: { x: 0, y: 52, z: 0 },
    fov: 46,
  };
}

const WIDE_POSITION: P3 = { x: 0, y: -46, z: 27 };

/** The high camera behind the plate, framing the ball and the play around it. */
function wideCamera(script: PlayScript, t: number, env: SceneEnv, viewport: Viewport): CameraPose {
  // Averaged over a moment either side: the camera follows smoothly, a little ahead.
  const samples = [-0.6, -0.3, 0, 0.3, 0.55];
  let tx = 0;
  let ty = 0;
  let tz = 0;
  let fov = 0;
  for (const offset of samples) {
    const time = Math.max(0, Math.min(script.duration, t + offset));
    const ball = ballAt(script.ball, time);
    const points: P3[] = [ball.at, { x: ball.at.x, y: ball.at.y, z: 0 }];
    const ground: P2 = { x: ball.at.x, y: ball.at.y };
    for (const actor of script.actors) {
      if (actor.exit !== undefined && time > actor.exit) continue;
      const figure = figureAt(actor, time, { ...env, ballGround: ground });
      const near = Math.hypot(figure.at.x - ground.x, figure.at.y - ground.y) < 14;
      const running = actor.role === 'runner' || actor.role === 'batter';
      if ((actor.role === 'fielder' && near) || (running && figure.at.y > -1)) {
        points.push(
          { x: figure.at.x, y: figure.at.y, z: 0 },
          { x: figure.at.x, y: figure.at.y, z: 2 },
        );
      }
    }
    // Aim between the ball (twice) and the rest.
    let cx = ball.at.x * 2;
    let cy = ball.at.y * 2;
    let cz = Math.min(ball.at.z, 30) * 0.8;
    for (const point of points.slice(2)) {
      cx += point.x;
      cy += point.y;
    }
    const count = points.length - 2 + 2;
    cx /= count;
    cy /= count;
    cz /= 2;
    const target = { x: cx, y: Math.max(4, cy), z: cz };
    tx += target.x;
    ty += target.y;
    tz += target.z;
    fov += fitFov({ position: WIDE_POSITION, target }, viewport, points, 0.78);
  }
  const n = samples.length;
  return {
    position: WIDE_POSITION,
    target: { x: tx / n, y: ty / n, z: tz / n },
    fov: Math.max(12, Math.min(50, fov / n)),
  };
}

/** A play's time on screen at 1× (seconds): how long it runs, when its banner comes up,
 * and when its replay rolls and for how long. */
export interface PlayTiming {
  seconds: number;
  banner: number | null;
  replay: { start: number; length: number } | null;
}

interface AtBat {
  batterSide: 'R' | 'L';
  throws: 'R' | 'L';
  pitches: readonly ReplayPitch[];
}

/** The broadcast's director for one game: builds and keeps each play's script. */
export class BroadcastDirector {
  private readonly scripts = new Map<number, PlayScript>();
  private readonly replays = new Map<number, ReplayPlan | null>();
  constructor(private readonly setup: DirectorSetup) {}

  teams(frame: LiveFrame, throws: 'R' | 'L'): Teams {
    return {
      home: this.setup.home,
      away: this.setup.away,
      battingHome: frame.battingTeam === this.setup.homeKey,
      throws,
      seed: this.setup.gameId,
    };
  }

  script(frame: LiveFrame, side: 'R' | 'L'): PlayScript {
    let script = this.scripts.get(frame.index);
    if (!script) {
      script = buildPlayScript(
        this.setup.gameId,
        frame,
        side,
        this.setup.fence,
        frame.battingTeam === this.setup.homeKey,
      );
      this.scripts.set(frame.index, script);
    }
    return script;
  }

  /**
   * How long a play runs on screen at 1×, and when its banner should come up: as the ball
   * leaves the park, as the last run crosses, as the last out is called (null when there is
   * no field play to show).
   */
  playTiming(frame: LiveFrame, side: 'R' | 'L'): PlayTiming | null {
    if (!hasFieldPlay(frame)) return null;
    const script = this.script(frame, side);
    const seconds = screenSeconds(script);
    let at: number | null = null;
    if (frame.result === 'HR' && script.landing) at = script.landing.t;
    else if (frame.runs > 0 && script.scores.length) at = Math.max(...script.scores);
    else if (script.calls.length) at = Math.max(...script.calls.map((call) => call.t));
    const banner = at === null ? null : Math.min(seconds, onScreen(script, at));
    const plan = this.replay(frame, side);
    // The replay rolls once the play is over and its banner has gone.
    const replay = plan
      ? { start: Math.max(seconds + 0.4, (banner ?? 0) + 1.9), length: replayLength(plan) }
      : null;
    return { seconds, banner, replay };
  }

  /** The slow-motion replay of the play's best moment, or null. */
  replay(frame: LiveFrame, side: 'R' | 'L'): ReplayPlan | null {
    if (!hasFieldPlay(frame)) return null;
    let plan = this.replays.get(frame.index);
    if (plan === undefined) {
      plan = replayPlan(this.script(frame, side), frame);
      this.replays.set(frame.index, plan);
    }
    return plan;
  }

  compose(
    moment: Moment,
    frame: LiveFrame | undefined,
    atBat: AtBat | null,
    viewport: Viewport,
    options: { replays?: boolean } = {},
  ): Composition {
    const empty: Composition = {
      shot: 'establish',
      camera: establishCamera(moment.time),
      figures: [],
      ball: { at: CONTACT, holder: null, visible: false, speed: 0 },
      bat: null,
      script: null,
      dip: 0,
      impact: null,
      fireworks: null,
      replay: null,
      cut: 'establish',
    };
    if (moment.kind === 'idle' || !frame) return empty;
    const side = atBat?.batterSide ?? 'R';
    const throws = atBat?.throws ?? 'R';
    const teams = this.teams(frame, throws);
    const script = this.script(frame, side);
    const bunt = frame.result === 'SH' || /バント/.test(frame.desc);
    const env: SceneEnv = {
      batterSide: side,
      throws,
      ballGround: null,
      batted: Boolean(frame.ball),
      bunt,
    };
    const dress = (figures: FigureFrame[]) =>
      figures.map((figure) => {
        const actor = script.actors.find((candidate) => candidate.id === figure.id)!;
        return { figure, kit: kitFor(actor, teams) };
      });

    if (moment.kind === 'pitch') {
      // An intentional walk has no pitches of its own: four wide ones, shown as one.
      const pitch = atBat?.pitches[moment.index] ?? WIDE_ONE;
      const scene = pitchScene(
        {
          pitch,
          follows: moment.index > 0,
          last: moment.index === (atBat?.pitches.length ?? 1) - 1,
          result: frame.result,
          bunt,
          tau: moment.tau,
        },
        script.actors,
        { batterSide: side, throws },
      );
      // The batter stepping in: a close-up before the first pitch's delivery.
      const closeup = moment.index === 0 && moment.tau < -0.15 && moment.time > 0.15;
      const dip =
        moment.index > 0 && moment.tau >= 0 && moment.tau < 0.12 ? 1 - moment.tau / 0.12 : 0;
      // A foul: the flash off the bat.
      const since = moment.tau - arrival(scene.path);
      const impact =
        pitch.call === 'foul' && since >= 0 && since < 0.14
          ? { at: scene.path.plate, strength: 1 - since / 0.14 }
          : null;
      return {
        shot: closeup ? 'closeup' : 'battery',
        camera: closeup ? closeupCamera(side, moment.time, viewport) : batteryCamera(viewport),
        figures: dress(scene.figures),
        ball: scene.ball,
        bat: null,
        script,
        dip: closeup ? 0 : dip,
        impact,
        fireworks: null,
        replay: null,
        cut: closeup ? `closeup:${frame.index}` : `battery:${frame.index}:${moment.index}`,
      };
    }

    // The play, or its replay after it.
    const timing = this.playTiming(frame, side);
    const plan = this.replay(frame, side);
    let t = scriptTime(script, moment.shown);
    let replaying = false;
    let replay: Composition['replay'] = null;
    if (
      plan &&
      timing?.replay &&
      options.replays !== false &&
      moment.shown >= timing.replay.start
    ) {
      const into = moment.shown - timing.replay.start;
      const body = timing.replay.length - WIPE * 2;
      const color = frame.battingTeam === this.setup.homeKey ? this.setup.home : this.setup.away;
      if (into < WIPE) {
        replaying = into >= WIPE / 2;
        t = replaying ? plan.from : script.duration;
        replay = { tag: replaying, wipe: into / WIPE, color };
      } else if (into < WIPE + body) {
        replaying = true;
        t = plan.from + (into - WIPE) * plan.pace;
        replay = { tag: true, wipe: null, color };
      } else {
        const out = Math.min(1, (into - WIPE - body) / WIPE);
        replaying = out < 0.5;
        t = replaying ? plan.to : script.duration;
        replay = out < 1 ? { tag: replaying, wipe: out, color } : null;
      }
    }
    // A home run's replay begins as the pitch comes in: the pitch scene, slowed.
    const lastPitch = atBat?.pitches.at(-1);
    if (replaying && plan && t < 0 && lastPitch) {
      const path = pitchPath(lastPitch, throws, true);
      const scene = pitchScene(
        {
          pitch: lastPitch,
          follows: false,
          last: true,
          result: frame.result,
          bunt,
          tau: arrival(path) + t,
        },
        script.actors,
        { batterSide: side, throws },
      );
      return {
        shot: 'replay',
        camera: replayCamera(plan, script, t, env, viewport),
        figures: dress(scene.figures),
        ball: scene.ball,
        bat: null,
        script,
        dip: 0,
        impact: null,
        fireworks: null,
        replay,
        cut: `replay:${frame.index}`,
      };
    }
    const ball = ballAt(script.ball, Math.max(0, t));
    env.ballGround = { x: ball.at.x, y: ball.at.y };
    const figures = script.actors.map((actor) => {
      const figure = figureAt(actor, t, env);
      // The pitcher holds the delivery's finish a moment before standing.
      if (actor.slot === '投手' && actor.moves.length > 0 && t < actor.moves[0]!.t0 && frame.ball) {
        const pose =
          t < 0.3
            ? PITCHER_FIELDING
            : mixPose(PITCHER_FIELDING, STAND, Math.min(1, (t - 0.3) / 0.4));
        return { ...figure, pose };
      }
      if (actor.slot === '投手' && actor.moves.length === 0 && frame.ball) {
        const pose =
          t < 0.3
            ? PITCHER_FIELDING
            : mixPose(PITCHER_FIELDING, STAND, Math.min(1, (t - 0.3) / 0.4));
        return { ...figure, pose };
      }
      return figure;
    });
    // The ball in someone's glove (or throwing hand) goes with it.
    if (ball.holder) {
      const holder = figures.find((figure) => figure.id === ball.holder);
      if (holder) {
        const skeleton = buildSkeleton(holder.pose, holder.at, holder.facing);
        const glove = holder.ballInHand ? skeleton.handR : skeleton.handL;
        ball.at = glove;
      }
    }
    let bat: Composition['bat'] = null;
    if (frame.ball && !bunt && t > 0.42) {
      const box = batterSpot(side);
      const toward = side === 'R' ? 1 : -1;
      bat = {
        knob: { x: box.x + toward * 0.6, y: box.y - 0.9, z: 0.035 },
        tip: { x: box.x + toward * 0.15, y: box.y - 1.7, z: 0.035 },
      };
    }
    const running = isRunning(frame.result);
    const atContact = !running && !replaying && moment.shown < CONTACT_SHOT;
    // A bang-bang play at a base: the low camera there, round the call.
    const close = replaying
      ? undefined
      : script.calls.find((call) => call.close && t > call.t - 0.95 && t < call.t + 0.75);
    let camera: CameraPose;
    let shot: ShotKind;
    let cut: string;
    if (replaying && plan) {
      camera = replayCamera(plan, script, t, env, viewport);
      shot = 'replay';
      cut = `replay:${frame.index}`;
    } else if (atContact) {
      camera = batteryCamera(viewport);
      shot = 'battery';
      cut = `battery:${frame.index}:play`;
    } else if (frame.result === 'HR' && script.landing) {
      const since = moment.shown - onScreen(script, script.landing.t);
      const reach = this.setup.fence.at(angleOf(script.landing.at));
      const homeRun = homeRunCamera(script, t, env, viewport, reach, since);
      camera = homeRun.camera;
      shot = 'wide';
      cut = `hr:${frame.index}:${homeRun.stage}`;
    } else if (close) {
      camera = baseCamera(close.at);
      shot = 'base';
      cut = `base:${frame.index}:${close.t}`;
    } else {
      camera = wideCamera(script, t, env, viewport);
      shot = 'wide';
      cut = `wide:${frame.index}`;
    }
    const swung = Boolean(frame.ball) && !bunt;
    const impact =
      swung && t >= 0 && t < 0.14 && (!running || replaying)
        ? { at: CONTACT, strength: 1 - t / 0.14 }
        : null;
    // Fireworks once the ball is gone, until well after the trot.
    let fireworks: Composition['fireworks'] = null;
    if (frame.result === 'HR' && script.landing && !replaying) {
      const since = moment.shown - onScreen(script, script.landing.t);
      if (since > 0 && since < 9)
        fireworks = {
          time: since,
          seed: `${this.setup.gameId}:${frame.index}`,
          angle: angleOf(script.landing.at),
          reach: this.setup.fence.at(angleOf(script.landing.at)),
          colors: [
            frame.battingTeam === this.setup.homeKey ? this.setup.home : this.setup.away,
            [255, 214, 102],
            [255, 250, 240],
          ],
        };
    }
    return {
      shot,
      camera,
      figures: dress(figures),
      ball,
      bat,
      script,
      dip: 0,
      impact,
      fireworks,
      replay,
      cut,
    };
  }
}
