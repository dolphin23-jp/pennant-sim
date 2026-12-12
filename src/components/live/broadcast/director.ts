import { hashSeed } from '../../../engine/random';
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
import { fitFov, handHeld, type CameraPose, type Viewport } from './camera';
import type { Rgb } from './colors';
import type { Kit } from './figures';
import { CONTACT, angleOf, batterSpot, type FenceProfile, type P2, type P3 } from './fieldGeometry';
import { fireworkBursts } from './fireworks';
import { pitchPath } from './pitchFlight';
import { arrival, pitchScene, pitcherOf } from './pitchScene';
import {
  WIPE,
  baseCamera,
  chooseLens,
  homeRunCamera,
  replayCamera,
  replayLength,
  replayPlan,
  type ReplayPlan,
} from './replay';
import { fitContacts } from './contacts';
import { ROUTINE_LEAD } from './routine';
import { batAfterSwing } from './celebrate';
import { castStyle, type PlayerLook, type StyleCast } from './style';
import type { PlayPeople } from './onField';
import { battedBall, type BattedBall } from './battedBall';
import {
  buildPlayScript,
  hasFieldPlay,
  scriptTime,
  screenSeconds,
  type Call,
  type PlayScript,
  type ScriptFrame,
} from './playScript';
import { playFrame } from './playFrame';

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
  /** From a new batter to the first pitch reaching the plate (the batter's close-up and
   * habits, then the pitcher's: routine.ts). */
  firstPitchMs: 3300,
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

/** A play's script, built and fitted to the figures (contacts.ts). */
export function fittedScript(
  gameId: string,
  frame: ScriptFrame,
  side: 'R' | 'L',
  fence: FenceProfile,
  {
    battingHome,
    throws,
    cast,
  }: { battingHome: boolean; throws: 'R' | 'L'; cast?: Omit<StyleCast, 'gameId' | 'index'> },
): PlayScript {
  // Each figure moves its own way (how fast, how hard the throws: the script is built to
  // them), styled before the contacts are fitted to the bodies.
  const who: StyleCast = {
    gameId,
    index: frame.index,
    batting: battingHome ? 'home' : 'away',
    fielding: battingHome ? 'away' : 'home',
    ...cast,
  };
  const script = buildPlayScript(gameId, frame, side, fence, battingHome, (actor) =>
    castStyle(who, actor),
  );
  return fitContacts(script, {
    batterSide: side,
    throws,
    ballGround: null,
    batted: Boolean(frame.ball),
    bunt: frame.result === 'SH' || /バント/.test(frame.desc),
  });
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

/** The sounds of a play: a ball into a glove, the crowd rising with a ball in the air,
 * the crowd's answer to what happened, a firework, the replay's wipe. */
export type PlayCue = 'glove' | 'rise' | 'reaction' | 'firework' | 'swoosh';

export interface TimedCue {
  /** When, in seconds of the play on screen at 1×. */
  shown: number;
  cue: PlayCue;
  /** Part of the replay (only with replays on). */
  replay?: true;
}

/** When the crowd learns what happened: the ball gone, the first run in, the ball landing
 * for a hit, the call. */
function reactionTime(script: PlayScript, frame: ScriptFrame): number | null {
  if (frame.result === 'HR') return script.landing?.t ?? null;
  if (script.scores.length) return script.scores[0]!;
  const firstCall = (kind: 'out' | 'safe') =>
    script.calls.find((call) => call.kind === kind)?.t ?? null;
  if (['1B', '2B', '3B', 'E'].includes(frame.result)) {
    const landing = script.landing;
    if (landing && Math.hypot(landing.at.x, landing.at.y) > 40) return landing.t;
    return firstCall('safe') ?? landing?.t ?? null;
  }
  if (frame.result === 'SB') return firstCall('safe');
  return firstCall('out') ?? script.landing?.t ?? null;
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
  /** The batted ball's numbers on screen (after a home run lands, and in the replay):
   * how much of the panel shows (0-1), and whether it is the big one. */
  stats: { ball: BattedBall; alpha: number; big: boolean } | null;
}

export interface DirectorSetup {
  gameId: string;
  fence: FenceProfile;
  home: Teams['home'];
  away: Teams['away'];
  homeKey: string;
  awayKey?: string;
  /** What is known of a player, for how the player moves and looks (style.ts). */
  look?: (id: string) => PlayerLook | undefined;
  /** Each play's fielders and runners (onField.ts), by the frame's index. */
  people?: readonly PlayPeople[];
}

const BATTERY_DISTANCE = 124;

/** How long after a home run comes down its numbers stay up (seconds on screen). */
const STATS_HOLD = 6.5;

/** How much each shot sways in the operator's hands (the long lens behind the pitcher the
 * least: it is on a heavy head; the crane over the park not at all). */
const HANDS: Record<ShotKind, number> = {
  battery: 0.2,
  closeup: 0.6,
  wide: 1,
  base: 1.2,
  replay: 0.8,
  establish: 0,
};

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
  private readonly scripts = new Map<string, PlayScript>();
  private readonly replays = new Map<number, ReplayPlan | null>();
  private readonly cueLists = new Map<string, TimedCue[]>();
  private readonly lenses = new Map<string, P2>();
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

  /** A play's script, fitted to the bodies acting it out (the pitcher's arm decides which
   * hand the pitcher's glove is on; the times are the same either way). */
  script(frame: LiveFrame, side: 'R' | 'L', throws: 'R' | 'L' = 'R'): PlayScript {
    const key = `${frame.index}:${side}:${throws}`;
    let script = this.scripts.get(key);
    if (!script) {
      const battingHome = frame.battingTeam === this.setup.homeKey;
      script = fittedScript(this.setup.gameId, frame, side, this.setup.fence, {
        battingHome,
        throws,
        cast: {
          batterId: frame.batterId,
          pitcherId: frame.pitcherId,
          batting: frame.battingTeam,
          fielding: battingHome ? (this.setup.awayKey ?? 'away') : this.setup.homeKey,
          look: this.setup.look,
          people: this.setup.people?.[frame.index],
        },
      });
      this.scripts.set(key, script);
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

  /** The sounds of a play at their moments on screen. */
  cues(frame: LiveFrame, side: 'R' | 'L', throws: 'R' | 'L' = 'R'): TimedCue[] {
    if (!hasFieldPlay(frame)) return [];
    const key = `${frame.index}:${side}:${throws}`;
    const known = this.cueLists.get(key);
    if (known) return known;
    const script = this.script(frame, side, throws);
    const shown = (t: number) => onScreen(script, t);
    const seen = (t: number) => !script.cuts.some((cut) => t > cut.from && t < cut.to);
    const cues: TimedCue[] = [];
    script.ball.forEach((segment, index) => {
      const before = script.ball[index - 1];
      if (
        segment.kind === 'held' &&
        (before?.kind === 'fly' || before?.kind === 'roll') &&
        seen(segment.t0)
      )
        cues.push({ shown: shown(segment.t0), cue: 'glove' });
    });
    if (frame.ball && (frame.result === 'HR' || frame.ball.kind === 'fly'))
      cues.push({ shown: 0.2, cue: 'rise' });
    const reaction = reactionTime(script, frame);
    if (reaction !== null) cues.push({ shown: shown(reaction), cue: 'reaction' });
    const landing = script.landing;
    if (frame.result === 'HR' && landing) {
      const angle = angleOf(landing.at);
      const launches = fireworkBursts({
        time: 0,
        seed: `${this.setup.gameId}:${frame.index}`,
        angle,
        reach: this.setup.fence.at(angle),
        colors: [],
      });
      for (const launch of launches)
        cues.push({ shown: shown(landing.t) + launch, cue: 'firework' });
    }
    const replay = this.playTiming(frame, side)?.replay;
    if (replay) {
      cues.push({ shown: replay.start, cue: 'swoosh', replay: true });
      cues.push({ shown: replay.start + replay.length - WIPE, cue: 'swoosh', replay: true });
    }
    cues.sort((a, b) => a.shown - b.shown);
    this.cueLists.set(key, cues);
    return cues;
  }

  private envFor(frame: LiveFrame, side: 'R' | 'L', throws: 'R' | 'L' = 'R'): SceneEnv {
    return {
      batterSide: side,
      throws,
      ballGround: null,
      batted: Boolean(frame.ball),
      bunt: frame.result === 'SH' || /バント/.test(frame.desc),
    };
  }

  /** The low camera's angle on a bang-bang play at a base (chosen once for the shot). */
  private baseLens(frame: LiveFrame, side: 'R' | 'L', close: Call): P2 {
    const key = `${frame.index}:${side}:${close.t}`;
    let lens = this.lenses.get(key);
    if (!lens) {
      lens = chooseLens(
        this.script(frame, side),
        close.at,
        { from: close.t - 0.95, to: close.t + 0.75 },
        this.envFor(frame, side),
        this.setup.fence,
      );
      this.lenses.set(key, lens);
    }
    return lens;
  }

  /** The slow-motion replay of the play's best moment, or null. */
  replay(frame: LiveFrame, side: 'R' | 'L'): ReplayPlan | null {
    if (!hasFieldPlay(frame)) return null;
    let plan = this.replays.get(frame.index);
    if (plan === undefined) {
      const script = this.script(frame, side);
      plan = replayPlan(script, frame);
      // A low camera on a spot: the angle where the play there is seen best.
      if (plan && plan.kind !== 'homeRun' && plan.kind !== 'wall' && plan.kind !== 'doublePlay')
        plan = {
          ...plan,
          lens: chooseLens(script, plan.focus, plan, this.envFor(frame, side), this.setup.fence),
        };
      this.replays.set(frame.index, plan);
    }
    return plan;
  }

  /** The picture at a moment, as the camera operator holds it (see handHeld). */
  compose(
    moment: Moment,
    frame: LiveFrame | undefined,
    atBat: AtBat | null,
    viewport: Viewport,
    options: { replays?: boolean } = {},
  ): Composition {
    const picture = this.shoot(moment, frame, atBat, viewport, options);
    const amount = HANDS[picture.shot];
    if (!amount) return picture;
    return {
      ...picture,
      camera: handHeld(picture.camera, hashSeed(picture.cut), moment.time, amount),
    };
  }

  private shoot(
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
      stats: null,
    };
    if (moment.kind === 'idle' || !frame) return empty;
    const side = atBat?.batterSide ?? 'R';
    const throws = atBat?.throws ?? 'R';
    const teams = this.teams(frame, throws);
    const script = this.script(frame, side, throws);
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
          turn: frame.index,
        },
        script.actors,
        { batterSide: side, throws },
      );
      // The batter stepping in: a close-up before the first pitch's delivery.
      const closeup = moment.index === 0 && moment.tau < -ROUTINE_LEAD;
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
        stats: null,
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
      const path = pitchPath(lastPitch, throws, true, pitcherOf(script.actors));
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
        camera: replayCamera(plan, script, t, env, viewport, this.setup.fence),
        figures: dress(scene.figures),
        ball: scene.ball,
        bat: null,
        script,
        dip: 0,
        impact: null,
        fireworks: null,
        replay,
        cut: `replay:${frame.index}`,
        stats: null,
      };
    }
    const { figures, ball } = playFrame(script, t, env);
    env.ballGround = { x: ball.at.x, y: ball.at.y };
    // The bat after the swing: dropped, or on a home run tossed or flipped, the hitter's
    // own way (celebrate.ts).
    let bat: Composition['bat'] = null;
    if (frame.ball && !bunt) {
      const hitter = script.actors.find((actor) => actor.role === 'batter')?.style;
      const kind = frame.result === 'HR' ? (hitter?.celebrate.bat ?? 'drop') : 'drop';
      bat = batAfterSwing(kind, side, t);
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
      camera = replayCamera(plan, script, t, env, viewport, this.setup.fence);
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
      camera = baseCamera(close.at, this.baseLens(frame, side, close), this.setup.fence);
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
    // The batted ball's numbers: as a home run comes down, and through the replay.
    let stats: Composition['stats'] = null;
    const measured = frame.ball && !bunt ? battedBall(script) : null;
    if (measured) {
      const fade = (k: number) => Math.min(1, Math.max(0, k));
      if (replaying) {
        const alpha = fade((t - 0.5) / 0.3);
        if (alpha > 0) stats = { ball: measured, alpha, big: false };
      } else if (frame.result === 'HR' && script.landing) {
        const since = moment.shown - onScreen(script, script.landing.t);
        const alpha = fade((since - 0.3) / 0.35) * fade((STATS_HOLD - since) / 0.4);
        if (alpha > 0) stats = { ball: measured, alpha, big: true };
      }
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
      stats,
    };
  }
}
