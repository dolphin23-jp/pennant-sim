import { hashSeed, seededRandom } from '../../../engine/random';
import type { MotionOverride, PitchDefinition, Player, PlayerParams } from '../../../engine';
import type { FieldSlot } from './fieldGeometry';
import type { PlayPeople } from './onField';
import { RUNNER_SPEED, TROT_SPEED } from './playScript';
import {
  DELIVERY_PLAIN,
  SWING_PLAIN,
  type DeliveryForm,
  type Pose,
  type SwingForm,
  type V3,
} from './poses';

/*
 * 選手の個性: each player moves their own way, the same in every game. The body a little
 * bigger or smaller; a batting stance (wide or narrow, crouched or upright, hands high or
 * low, open or closed, the bat laid flat or held straight up, a waggle); a swing (a high
 * leg kick, a lift, a toe tap or a slide of the front foot, a long or short stride, a
 * one-handed finish); a pitcher's delivery (over the top, three-quarter, sidearm or
 * submarine, the leg lift, the tempo, the set, the stride, the glove arm, the fall-off);
 * a fielder's set and throwing arm; a runner's speed, arms and lean.
 *
 * Each trait is drawn from the player's id with its own seed (`style:<id>:<trait>`), so a
 * player keeps a trait when another is added. What the ratings say shows through: a power
 * hitter stands wider and kicks the leg higher, a contact hitter taps or slides, a fast
 * runner gets down the line quicker and pumps the arms, a strong arm throws harder, a
 * pitcher with a sinker and a shuuto drops down more often, one with a forkball and a curve
 * comes over the top. A player the broadcast cannot name (a game without a box score) is
 * drawn from the team and the position instead, at the standard speeds.
 */

/** What the broadcast knows of a player, for how the player moves and looks. */
export interface PlayerLook {
  p?: Partial<PlayerParams>;
  /** The throwing hand (a pitcher's; a position player's data has none). */
  th?: '右' | '左';
  /** The batting side. */
  bat?: '右' | '左' | '両';
  /** A position player's own position (where a left-hander can play). */
  pos?: string;
  /** Special abilities, by id (盗塁○ is 'sb', 強肩 'strong_arm'…). */
  specials?: readonly string[];
  /** Uniform number. */
  number?: number;
  /** Age, and 調子 (-10 絶不調 to 10 絶好調). */
  age?: number;
  condition?: number;
  /** The form as the user set it (選手詳細). */
  motion?: MotionOverride;
}

/** The forms a player's `motion` can pin, each kind's values. */
export const MOTION_CHOICES = {
  arm: ['over', 'three', 'side', 'under'],
  legKick: ['high', 'lift', 'toe', 'slide'],
  bat: ['flat', 'angled', 'tall'],
  throws: ['右', '左'],
  homeRunBat: ['drop', 'toss', 'flip'],
} as const satisfies {
  [K in Exclude<keyof MotionOverride, 'oneHand'>]: readonly NonNullable<MotionOverride[K]>[];
};

const pick = <T extends string>(value: unknown, choices: readonly T[]): T | undefined =>
  typeof value === 'string' && (choices as readonly string[]).includes(value)
    ? (value as T)
    : undefined;

/** A player's pinned forms, only those the broadcast knows (a save written by hand, or by a
 * later version, may hold others): undefined when none is left. */
export function motionOf(raw: unknown): MotionOverride | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const source = raw as Record<string, unknown>;
  const motion: MotionOverride = {
    arm: pick(source.arm, MOTION_CHOICES.arm),
    legKick: pick(source.legKick, MOTION_CHOICES.legKick),
    bat: pick(source.bat, MOTION_CHOICES.bat),
    oneHand: typeof source.oneHand === 'boolean' ? source.oneHand : undefined,
    throws: pick(source.throws, MOTION_CHOICES.throws),
    homeRunBat: pick(source.homeRunBat, MOTION_CHOICES.homeRunBat),
  };
  const kept = Object.fromEntries(
    Object.entries(motion).filter(([, value]) => value !== undefined),
  ) as MotionOverride;
  return Object.keys(kept).length ? kept : undefined;
}

/** What the broadcast shows of a player: the ratings, the hands, the position, the special
 * abilities, the uniform number, the age and the 調子, and the form the user set. */
export function lookOf(player: Player | undefined): PlayerLook | undefined {
  if (!player) return undefined;
  const motion = motionOf(player.motion);
  return {
    p: player.p,
    ...(player.hand?.th ? { th: player.hand.th } : {}),
    ...(player.hand?.bat ? { bat: player.hand.bat } : {}),
    ...(!player.isP && player.pos ? { pos: player.pos } : {}),
    ...(player.specials?.length ? { specials: player.specials.map((special) => special.id) } : {}),
    ...(player.jerseyNumber === undefined ? {} : { number: player.jerseyNumber }),
    ...(typeof player.age === 'number' ? { age: player.age } : {}),
    ...(typeof player.form === 'number' && player.form !== 0 ? { condition: player.form } : {}),
    ...(motion ? { motion } : {}),
  };
}

export type ArmSlot = NonNullable<MotionOverride['arm']>;
export type LegKick = NonNullable<MotionOverride['legKick']>;
export type BatAngle = NonNullable<MotionOverride['bat']>;
export type HomeRunBat = NonNullable<MotionOverride['homeRunBat']>;

/** Habits before the pitch: the batter's as the batter steps in (practice swings, a tap of
 * the plate with the bat, a hand to the helmet or the batting gloves), the pitcher's on the
 * rubber before an at-bat's first pitch (a hand to the cap, a wipe of the brow, a tug at
 * the sleeve, a nod at the catcher's sign). */
export interface Routine {
  swings: number;
  tap: boolean;
  touch: 'helmet' | 'gloves' | null;
  gesture: 'cap' | 'brow' | 'sleeve' | null;
  nod: boolean;
}

/** After a home run: what the batter does with the bat, on the way in from third (a fist pump, an
 * arm pointed up), and at the plate (a step on it, a jump on it, a point to the sky, a
 * clap). */
export interface Celebration {
  bat: HomeRunBat;
  trot: 'none' | 'pump' | 'point';
  home: 'step' | 'jump' | 'point' | 'clap';
}

export interface Stance {
  /** Feet apart (+ wider, metres), hips lower (metres), hands higher (metres), hips turned
   * open (radians). */
  width: number;
  crouch: number;
  hands: number;
  open: number;
  /** The bat laid flatter, or held straight up (0-1 each; one of them is 0). */
  flat: number;
  tall: number;
  /** The bat's waggle while waiting: how much (0-1), how fast (cycles a second), and where
   * in it the batter is (radians). */
  waggle: number;
  waggleRate: number;
  wagglePhase: number;
}

export interface Running {
  /** The arms' swing (1 standard) and the lean forward (radians). */
  arms: number;
  lean: number;
  /** Top speed and the home-run trot's (metres a second), and the stride (1 standard). */
  speed: number;
  trot: number;
  gait: number;
}

export interface Fielding {
  /** How much deeper the set (0-1). */
  ready: number;
  /** How hard the throws (1 standard), and the arm's angle (−1 a low three-quarter, 1 over
   * the top). */
  arm: number;
  throwSlot: number;
  /** How quickly the fielder gets to a ball (1 standard). */
  range: number;
}

export interface Style {
  /** Body size (1: the standard figure). */
  size: number;
  /** The player, when the broadcast knows who it is: the same face and number every game. */
  who?: { id: string; number?: number };
  /** The forms in words. */
  kind: { legKick: LegKick; arm: ArmSlot; bat: BatAngle };
  /** The throwing hand (a left-hander wears the glove on the right and throws mirrored). */
  throws: 'R' | 'L';
  /** How the player feels today (-1 絶不調 to 1 絶好調): a livelier waggle, a fist pump. */
  mood: number;
  stance: Stance;
  swing: SwingForm;
  run: Running;
  field: Fielding;
  delivery: DeliveryForm;
  /** How much of the leg lift the pitcher keeps with runners on (0-1). */
  quick: number;
  routine: Routine;
  celebrate: Celebration;
}

export const PLAIN: Style = {
  size: 1,
  kind: { legKick: 'lift', arm: 'three', bat: 'angled' },
  throws: 'R',
  mood: 0,
  stance: {
    width: 0,
    crouch: 0,
    hands: 0,
    open: 0,
    flat: 0,
    tall: 0,
    waggle: 0,
    waggleRate: 1,
    wagglePhase: 0,
  },
  swing: SWING_PLAIN,
  run: { arms: 1, lean: 0, speed: RUNNER_SPEED, trot: TROT_SPEED, gait: 1 },
  field: { ready: 0, arm: 1, throwSlot: 0, range: 1 },
  delivery: DELIVERY_PLAIN,
  quick: 0.55,
  routine: { swings: 0, tap: false, touch: null, gesture: null, nod: false },
  celebrate: { bat: 'drop', trot: 'none', home: 'step' },
};

/** 0-1 from a rating (ratings run about 1-100), 0.5 without one. */
const share = (rating: number | undefined) =>
  rating === undefined ? 0.5 : Math.min(1, Math.max(0, (rating - 20) / 70));

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** One of `weights`' keys, by a draw (0-1). */
function choose<K extends string>(weights: Record<K, number>, draw: number): K {
  const entries = Object.entries(weights) as Array<[K, number]>;
  const total = entries.reduce((sum, [, weight]) => sum + Math.max(0.005, weight), 0);
  let left = draw * total;
  for (const [key, weight] of entries) {
    left -= Math.max(0.005, weight);
    if (left < 0) return key;
  }
  return entries.at(-1)![0];
}

const SINKERS = new Set(['シンカー', 'シュート']);
const OVERHAND = new Set(['フォーク', 'カーブ']);

/** How much of a pitcher's breaking stuff (weighed by how much each pitch breaks) is of a
 * kind. */
function arsenalShare(pitches: readonly PitchDefinition[] | undefined, kinds: Set<string>) {
  const breaking = (pitches ?? []).filter((pitch) => pitch.type !== '直球');
  const weight = (pitch: PitchDefinition) => 0.5 + clamp(pitch.brk, 0, 100) / 200;
  const total = breaking.reduce((sum, pitch) => sum + weight(pitch), 0);
  if (total <= 0) return 0;
  const of = breaking.reduce((sum, pitch) => sum + (kinds.has(pitch.type) ? weight(pitch) : 0), 0);
  return of / total;
}

/** The arm slot's range on the 0-3 scale (over the top to submarine). */
const SLOT_RANGE: Record<ArmSlot, readonly [number, number]> = {
  over: [0, 0.35],
  three: [0.75, 1.3],
  side: [1.8, 2.2],
  under: [2.85, 3],
};

/** The front foot's lift (metres) and the stride's length, by the kind of leg kick. */
const KICK_RANGE: Record<
  LegKick,
  { lift: readonly [number, number]; stride: readonly [number, number] }
> = {
  high: { lift: [0.4, 0.48], stride: [1, 1.12] },
  lift: { lift: [0.2, 0.27], stride: [0.95, 1.07] },
  toe: { lift: [0.1, 0.14], stride: [0.9, 1] },
  slide: { lift: [0.05, 0.07], stride: [0.82, 0.92] },
};

const memo = new Map<string, Style>();

/**
 * A player's style (`key`: the player's id, or the team and position without one), with
 * what the broadcast knows of them. The same key and look give the same style.
 */
export function styleFor(key: string, look?: PlayerLook): Style {
  const signature = look ? `${key}|${JSON.stringify(look)}` : key;
  const known = memo.get(signature);
  if (known) return known;
  const draw = (trait: string) => seededRandom(hashSeed(`style:${key}:${trait}`))();
  const spread = (trait: string, low: number, high: number) => low + (high - low) * draw(trait);
  const within = (trait: string, [low, high]: readonly [number, number]) =>
    spread(trait, low, high);
  const p = look?.p;
  const has = (...ids: string[]) => ids.some((id) => look?.specials?.includes(id));
  const power = share(p?.pw);
  const speed = share(p?.sp);
  const contact = (share(p?.cf) + share(p?.cb)) / 2;
  const eye = share(p?.dc);
  const set = look?.motion;
  // The years and the day: a veteran's moves get smaller, a young player's livelier; on a
  // good day the bat waggles more and a home run gets a fist pump.
  const old = look?.age === undefined ? 0 : clamp((look.age - 31) / 7, 0, 1);
  const young = look?.age === undefined ? 0 : clamp((24 - look.age) / 6, 0, 1);
  const mood = look?.condition === undefined ? 0 : clamp(look.condition / 10, -1, 1);

  // The bat: most hold it at an angle, some lay it flat, a few hold it straight up.
  const angle = draw('batAngle');
  const bat: BatAngle = set?.bat ?? (angle < 0.22 ? 'flat' : angle > 0.86 ? 'tall' : 'angled');
  const stance: Stance = {
    width: spread('width', -0.06, 0.06) + (power - 0.5) * 0.08,
    crouch: Math.max(0, spread('crouch', -0.02, 0.07) + (power - 0.5) * 0.04),
    hands: spread('hands', -0.07, 0.09),
    open: spread('open', -0.12, 0.2),
    // Where in its range the bat is held (the draw's own, or anywhere when set by hand).
    flat: bat !== 'flat' ? 0 : angle < 0.22 ? 0.3 + 0.5 * (angle / 0.22) : 0.3 + 0.5 * angle,
    tall:
      bat !== 'tall' ? 0 : angle > 0.86 ? 0.4 + 0.6 * ((angle - 0.86) / 0.14) : 0.4 + 0.6 * angle,
    waggle: clamp(
      spread('waggle', 0.15, 1) * (1 + 0.4 * mood) * (1 - 0.3 * old) * (1 + 0.15 * young),
      0,
      1.3,
    ),
    waggleRate: spread('waggleRate', 0.6, 1.5) * (1 + 0.15 * mood),
    wagglePhase: draw('wagglePhase') * Math.PI * 2,
  };

  const contactHitter = has('avg', 'avg_gold', 'spray', 'spray_gold', 'oppo');
  const legKick =
    set?.legKick ??
    choose<LegKick>(
      {
        high:
          0.16 + (power - 0.5) * 0.5 + (has('slugger_gold') ? 0.15 : 0) + (has('pull') ? 0.08 : 0),
        lift: 0.42,
        toe: 0.26 + (contact - 0.5) * 0.3 + (contactHitter ? 0.08 : 0),
        slide: 0.16 + (eye - 0.5) * 0.3 + (contactHitter ? 0.05 : 0),
      },
      draw('legKick'),
    );
  const swing: SwingForm = {
    lift: Math.max(0.05, within('lift', KICK_RANGE[legKick].lift) * (1 - 0.25 * old)),
    stride: within('stride', KICK_RANGE[legKick].stride) * (1 - 0.05 * old),
    load: spread('load', 0.85, 1.2),
    oneHand: set?.oneHand ?? draw('oneHand') < 0.32 + (power - 0.5) * 0.2,
  };

  // Running: the standard speeds for a runner the broadcast cannot rate.
  const run: Running = {
    arms: (spread('arms', 0.85, 1.15) + (speed - 0.5) * 0.2) * (1 - 0.12 * old + 0.06 * young),
    lean: spread('lean', -0.04, 0.06) + (speed - 0.5) * 0.04,
    speed:
      p?.sp === undefined
        ? RUNNER_SPEED
        : clamp(
            RUNNER_SPEED +
              0.026 * (p.sp - 50) +
              (has('sb_gold') ? 0.15 : has('sb', 'run') ? 0.06 : 0) +
              spread('speed', -0.08, 0.08),
            6.5,
            9,
          ),
    trot: p ? TROT_SPEED + spread('trot', -0.7, 0.5) : TROT_SPEED,
    gait: spread('gait', 0.94, 1.06),
  };

  const fielding = p?.df ?? p?.fld;
  const field: Fielding = {
    ready: spread('ready', 0, 1),
    arm:
      p?.arm === undefined
        ? 1
        : clamp(1 + 0.0035 * (p.arm - 50) + (has('strong_arm') ? 0.04 : 0), 0.86, 1.2),
    throwSlot: spread('throwSlot', -0.9, 0.9),
    range:
      p?.sp === undefined && fielding === undefined
        ? 1
        : clamp(1 + 0.0018 * ((p?.sp ?? 50) - 50) + 0.0012 * ((fielding ?? 50) - 50), 0.9, 1.1),
  };

  // The delivery's arm slot: three-quarter most often, sidearm and over the top now and
  // then, a submarine rarely; a sinker and a shuuto drop the arm, a forkball and a curve
  // raise it; a left-hander or a hard thrower seldom goes all the way under.
  const sinkers = arsenalShare(p?.pitches, SINKERS);
  const overhand = arsenalShare(p?.pitches, OVERHAND);
  const lefty = look?.th === '左';
  const hard = (p?.vel ?? 0) >= 150;
  const arm =
    set?.arm ??
    choose<ArmSlot>(
      {
        over: 0.24 + overhand * 0.35,
        three: 0.55,
        side: (0.15 + sinkers * 0.25) * (lefty ? 0.75 : 1) * (hard ? 0.7 : 1),
        under: (0.012 + sinkers * 0.035) * (lefty ? 0.4 : 1) * (hard ? 0.3 : 1),
      },
      draw('armSlot'),
    );
  const delivery: DeliveryForm = {
    slot: within('slot', SLOT_RANGE[arm]),
    kick: spread('kick', 0.8, 1.2) * (1 - 0.15 * old + 0.05 * young),
    kickAt: spread('kickAt', 0.32, 0.43),
    hold: draw('hold') < 0.3 ? spread('holdLength', 0.02, 0.06) : 0,
    setEnd: spread('setEnd', 0.06, 0.16),
    setHands: spread('setHands', 1.02, 1.42),
    stride: spread('pitchStride', 0.92, 1.07) + (arm === 'under' ? 0.05 : 0),
    tuck: draw('tuck'),
    fall: draw('fall') < 0.35 ? spread('fallBy', 0.25, 0.8) : spread('fallBy', 0, 0.12),
    backKick: spread('backKick', 0.3, 0.75),
  };

  // A left-handed position player plays first or the outfield; most of them bat left too.
  // (A pitcher's hand is in the data; the pitcher in the field throws with it.)
  const outfieldOrFirst = ['一塁手', '左翼手', '中堅手', '右翼手'].includes(look?.pos ?? '');
  const leftyChance = !outfieldOrFirst
    ? 0
    : look?.bat === '左'
      ? 0.5
      : look?.bat === '両'
        ? 0.2
        : 0.06;
  const hand = look?.th ?? set?.throws;
  const throws: 'R' | 'L' = hand
    ? hand === '左'
      ? 'L'
      : 'R'
    : draw('throws') < leftyChance
      ? 'L'
      : 'R';

  const routine: Routine = {
    // A batter in a slump takes an extra practice swing.
    swings: Math.min(
      2,
      (draw('swings') < 0.3 ? 0 : draw('swings') < 0.75 ? 1 : 2) + (mood < -0.4 ? 1 : 0),
    ),
    tap: draw('tap') < 0.45,
    touch: draw('touch') < 0.35 ? 'helmet' : draw('touch') < 0.6 ? 'gloves' : null,
    gesture:
      draw('gesture') < 0.3
        ? 'cap'
        : draw('gesture') < 0.5
          ? 'brow'
          : draw('gesture') < 0.65
            ? 'sleeve'
            : null,
    nod: draw('nod') < 0.6,
  };
  const celebrate: Celebration = {
    bat:
      set?.homeRunBat ??
      choose<HomeRunBat>(
        {
          drop: 0.45,
          toss: 0.35 + power * 0.1,
          flip: 0.08 + (power - 0.5) * 0.2,
        },
        draw('homeRunBat'),
      ),
    trot: choose({ none: 0.4 - mood * 0.15, pump: 0.4 + mood * 0.15, point: 0.2 }, draw('trot')),
    home: choose(
      { step: 0.45, jump: 0.2 + young * 0.1, point: 0.2, clap: 0.15 },
      draw('homePlate'),
    ),
  };

  const style: Style = {
    size: spread('size', 0.95, 1.06) + (power - 0.5) * 0.03,
    kind: { legKick, arm, bat },
    throws,
    mood,
    stance,
    swing,
    run,
    field,
    delivery,
    quick: spread('quick', 0.35, 0.7),
    routine,
    celebrate,
  };
  if (memo.size > 4000) memo.clear();
  memo.set(signature, style);
  return style;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpV = (a: V3, b: V3, k: number): V3 => ({
  u: lerp(a.u, b.u, k),
  v: lerp(a.v, b.v, k),
  w: lerp(a.w, b.w, k),
});

/** The bat held straight up. */
const UPRIGHT: V3 = { u: 0.1, v: -0.04, w: 1 };

/**
 * The batting stance of a style over the standard one, by `weight` (1 set, 0 swinging),
 * with the bat's waggle at `time` (seconds) by `waggle` (1 while the batter waits, 0 once
 * the pitcher is on the way).
 */
export function styledStance(pose: Pose, style: Style, weight: number, time = 0, waggle = 0): Pose {
  if (weight <= 0) return pose;
  const stance = style.stance;
  const half = (stance.width / 2) * weight;
  const footL = { ...pose.footL, u: pose.footL.u - half };
  const footR = { ...pose.footR, u: pose.footR.u + half };
  const up = stance.hands * weight;
  let bat = pose.bat
    ? lerpV(
        { ...pose.bat, w: lerp(pose.bat.w, pose.bat.w * 0.35, stance.flat * weight) },
        UPRIGHT,
        stance.tall * weight,
      )
    : null;
  let handL = { ...pose.handL, w: pose.handL.w + up - stance.crouch * weight * 0.5 };
  let handR = { ...pose.handR, w: pose.handR.w + up - stance.crouch * weight * 0.5 };
  const wobble = stance.waggle * weight * waggle;
  if (wobble > 0 && bat) {
    const turn = Math.PI * 2 * stance.waggleRate * time + stance.wagglePhase;
    bat = {
      u: bat.u + 0.22 * wobble * Math.sin(turn),
      v: bat.v + 0.12 * wobble * Math.cos(turn),
      w: bat.w + 0.06 * wobble * Math.sin(turn * 2),
    };
    const sway = (hand: V3): V3 => ({
      ...hand,
      v: hand.v + 0.03 * wobble * Math.cos(turn),
      w: hand.w + 0.025 * wobble * Math.sin(turn),
    });
    handL = sway(handL);
    handR = sway(handR);
  }
  return {
    ...pose,
    pelvis: { ...pose.pelvis, w: pose.pelvis.w - stance.crouch * weight },
    hipYaw: pose.hipYaw + stance.open * weight,
    footL,
    footR,
    handL,
    handR,
    bat,
  };
}

/** A fielder's set, deeper by the style. */
export function styledReady(pose: Pose, style: Style, weight = 1): Pose {
  const deeper = style.field.ready * weight;
  if (deeper <= 0) return pose;
  return {
    ...pose,
    pelvis: { ...pose.pelvis, w: pose.pelvis.w - 0.07 * deeper },
    lean: pose.lean + 0.12 * deeper,
    handL: { ...pose.handL, w: pose.handL.w - 0.06 * deeper },
    handR: { ...pose.handR, w: pose.handR.w - 0.06 * deeper },
  };
}

/** A run by the style: the arms' swing and the lean (`weight`: how much of a run it is). */
export function styledRun(pose: Pose, style: Style, weight = 1): Pose {
  if (weight <= 0) return pose;
  const arms = lerp(1, style.run.arms, weight);
  return {
    ...pose,
    lean: pose.lean + style.run.lean * weight,
    handL: { ...pose.handL, v: pose.handL.v * arms },
    handR: { ...pose.handR, v: pose.handR.v * arms },
  };
}

/** Who a play's figures are, for their styles. */
export interface StyleCast {
  gameId: string;
  /** The play (a runner the broadcast cannot name keeps a style for the play only). */
  index: number;
  batterId?: string;
  pitcherId?: string;
  /** The teams at bat and in the field. */
  batting: string;
  fielding: string;
  /** The play's fielders by position and runners on base (onField.ts), when known. */
  people?: PlayPeople;
  look?: (id: string) => PlayerLook | undefined;
}

/** A figure's style in a play: the player's own when the broadcast knows who it is. */
export function castStyle(
  cast: StyleCast,
  actor: { id: string; role: string; slot?: FieldSlot },
): Style {
  const person = (id: string | null | undefined, fallback: string): Style => {
    if (!id) return styleFor(fallback);
    const look = cast.look?.(id);
    return {
      ...styleFor(id, look),
      who: { id, ...(look?.number === undefined ? {} : { number: look.number }) },
    };
  };
  if (actor.role === 'batter') return person(cast.batterId, `${cast.batting}:${cast.index}:batter`);
  if (actor.role === 'fielder') {
    if (actor.slot === '投手')
      return person(cast.pitcherId ?? cast.people?.fielders.投手, `${cast.fielding}:投手`);
    return person(
      actor.slot ? cast.people?.fielders[actor.slot] : undefined,
      `${cast.fielding}:${actor.slot ?? actor.id}`,
    );
  }
  if (actor.role === 'runner') {
    const base = Number(actor.id.slice(1));
    return person(cast.people?.runners[base - 1], `${cast.batting}:${cast.index}:${actor.id}`);
  }
  return styleFor(`${cast.gameId}:${actor.id}`);
}
