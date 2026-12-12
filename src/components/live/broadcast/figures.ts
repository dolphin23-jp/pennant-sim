import { project, type CameraBasis, type Projected } from './camera';
import { css, mixRgb, shade, withLight, type Rgb } from './colors';
import type { P2, P3 } from './fieldGeometry';
import { headPart, type Part } from './heads';
import type { Pose, V3 } from './poses';
import { add, cross, dot, length, scale, smoothClosed, smoothOpen, sub, unit } from './vec';

/*
 * The figures of the broadcast: a pose (poses.ts) built into a skeleton in the world, then
 * drawn on the 2D canvas through the same camera as the park: tapered limbs with a dark
 * outline, flat colours lit from one side (a cel-shaded look), far limbs first. Seen from
 * any side, so the center-field camera shows the pitcher's back and the catcher's mask.
 */

// --- The skeleton ----------------------------------------------------------------------

const UPPER_ARM = 0.3;
const FOREARM = 0.29;
const THIGH = 0.46;
const SHIN = 0.45;
const SPINE = 0.5;
const SHOULDER = 0.2;
const HIP = 0.1;
const BAT = 0.86;

export interface Skeleton {
  pelvis: P3;
  chest: P3;
  neck: P3;
  head: P3;
  /** Which way the face looks (unit, world). */
  face: P3;
  shoulderL: P3;
  shoulderR: P3;
  elbowL: P3;
  elbowR: P3;
  handL: P3;
  handR: P3;
  hipL: P3;
  hipR: P3;
  kneeL: P3;
  kneeR: P3;
  ankleL: P3;
  ankleR: P3;
  toeL: P3;
  toeR: P3;
  /** The bat's knob and tip, for a batter. */
  bat: { knob: P3; tip: P3 } | null;
  /** Unit vectors of the body's frame in the world: right, ahead; and of the chest. */
  right: P3;
  ahead: P3;
  chestRight: P3;
  chestAhead: P3;
}

/** Two-bone IK: the middle joint for a root, a target and the bone lengths, bending toward
 * `pole`. Returns the middle joint and the (reachable) end. */
const lerp3 = (a: P3, b: P3, k: number): P3 => ({
  x: a.x + (b.x - a.x) * k,
  y: a.y + (b.y - a.y) * k,
  z: a.z + (b.z - a.z) * k,
});

function bend(root: P3, target: P3, upper: number, lower: number, pole: P3): [P3, P3] {
  const toTarget = sub(target, root);
  const reach = Math.min(
    Math.max(length(toTarget), Math.abs(upper - lower) + 0.01),
    upper + lower - 0.002,
  );
  const direction = unit(toTarget);
  const end = add(root, scale(direction, reach));
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const height = Math.sqrt(Math.max(0, upper * upper - along * along));
  let side = sub(pole, scale(direction, dot(pole, direction)));
  if (length(side) < 1e-4) side = { x: 0, y: 0, z: 1 };
  side = unit(side);
  return [add(add(root, scale(direction, along)), scale(side, height)), end];
}

/**
 * The skeleton of a pose for a body standing at `at` and facing `facing` (a unit vector on
 * the ground), `grow` times life size (the wide shots draw the players a little larger, to
 * read).
 */
/** A figure's body as drawn: its pose where it stands, at its size (and `grow` more). */
export function bodyOf(
  figure: { pose: Pose; at: P2; facing: P2; size?: number },
  grow = 1,
): Skeleton {
  return buildSkeleton(figure.pose, figure.at, figure.facing, grow * (figure.size ?? 1));
}

export function buildSkeleton(pose: Pose, at: P2, facing: P2, grow = 1): Skeleton {
  const skeleton = lifeSize(pose, at, facing);
  if (grow === 1) return skeleton;
  const scaled = (point: P3): P3 => ({
    x: at.x + (point.x - at.x) * grow,
    y: at.y + (point.y - at.y) * grow,
    z: point.z * grow,
  });
  const out = { ...skeleton } as Record<string, unknown>;
  for (const [key, value] of Object.entries(skeleton))
    if (
      value &&
      typeof value === 'object' &&
      'z' in value &&
      !['face', 'right', 'ahead', 'chestRight', 'chestAhead'].includes(key)
    )
      out[key] = scaled(value as P3);
  if (skeleton.bat) out.bat = { knob: scaled(skeleton.bat.knob), tip: scaled(skeleton.bat.tip) };
  return out as unknown as Skeleton;
}

function lifeSize(pose: Pose, at: P2, facing: P2): Skeleton {
  const ahead: P3 = { x: facing.x, y: facing.y, z: 0 };
  const right: P3 = { x: facing.y, y: -facing.x, z: 0 };
  const up: P3 = { x: 0, y: 0, z: 1 };
  const local = (point: V3): P3 => ({
    x: at.x + right.x * point.u + ahead.x * point.v,
    y: at.y + right.y * point.u + ahead.y * point.v,
    z: point.w,
  });
  // A direction turned left by an angle (about the vertical).
  const turned = (angle: number): { right: P3; ahead: P3 } => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return {
      right: add(scale(right, c), scale(ahead, s)),
      ahead: add(scale(ahead, c), scale(right, -s)),
    };
  };
  const pelvis = local(pose.pelvis);
  const hips = turned(pose.hipYaw);
  const chestFrame = turned(pose.hipYaw + pose.twist * 0.5);
  const spine = unit(
    add(
      add(
        scale(up, Math.cos(pose.lean) * Math.cos(pose.side)),
        scale(chestFrame.ahead, Math.sin(pose.lean)),
      ),
      scale(chestFrame.right, Math.sin(pose.side)),
    ),
  );
  const chest = add(pelvis, scale(spine, SPINE));
  const neck = add(chest, scale(spine, 0.09));
  const shoulders = turned(pose.hipYaw + pose.twist);
  const shoulderL = add(chest, scale(shoulders.right, -SHOULDER));
  const shoulderR = add(chest, scale(shoulders.right, SHOULDER));
  const headFrame = turned(pose.hipYaw + pose.twist + pose.headTurn);
  const head = add(neck, add(scale(spine, 0.13), scale(headFrame.ahead, 0.02)));
  const face = unit(
    add(headFrame.ahead, scale(up, Math.sin(pose.headUp) - Math.sin(pose.lean) * 0.6)),
  );

  const hipL = add(pelvis, scale(hips.right, -HIP));
  const hipR = add(pelvis, scale(hips.right, HIP));
  const kneePole = (sign: number) =>
    add(add(scale(hips.ahead, 0.7), scale(up, 0.5)), scale(hips.right, sign * 0.12));
  const [kneeL, ankleL] = bend(hipL, local(pose.footL), THIGH, SHIN, kneePole(-1));
  const [kneeR, ankleR] = bend(hipR, local(pose.footR), THIGH, SHIN, kneePole(1));
  const toeDirection = turned(pose.hipYaw * 0.6).ahead;
  const toe = (ankle: P3) => add(ankle, add(scale(toeDirection, 0.2), { x: 0, y: 0, z: -0.04 }));
  const elbowPole = (sign: number) =>
    add(add(scale(shoulders.right, sign * 0.5), scale(shoulders.ahead, -0.6)), scale(up, -0.5));
  const [elbowL, handL] = bend(shoulderL, local(pose.handL), UPPER_ARM, FOREARM, elbowPole(-1));
  const [elbowR, handR] = bend(shoulderR, local(pose.handR), UPPER_ARM, FOREARM, elbowPole(1));
  let bat: Skeleton['bat'] = null;
  if (pose.bat) {
    const direction = unit({
      x: right.x * pose.bat.u + ahead.x * pose.bat.v,
      y: right.y * pose.bat.u + ahead.y * pose.bat.v,
      z: pose.bat.w,
    });
    // Both hands on the bat, or one let go (−1 held in the left alone, 1 the right).
    const middle = scale(add(handL, handR), 0.5);
    const one = pose.grip ?? 0;
    const grip =
      one < 0 ? lerp3(middle, handL, -one) : one > 0 ? lerp3(middle, handR, one) : middle;
    bat = { knob: add(grip, scale(direction, -0.08)), tip: add(grip, scale(direction, BAT)) };
  }
  return {
    pelvis,
    chest,
    neck,
    head,
    face,
    shoulderL,
    shoulderR,
    elbowL,
    elbowR,
    handL,
    handR,
    hipL,
    hipR,
    kneeL,
    kneeR,
    ankleL,
    ankleR,
    toeL: toe(ankleL),
    toeR: toe(ankleR),
    bat,
    right,
    ahead,
    chestRight: shoulders.right,
    chestAhead: shoulders.ahead,
  };
}

// --- The kit ------------------------------------------------------------------------------

export type Headwear = 'cap' | 'helmet' | 'catcher' | 'umpire';

export interface Kit {
  jersey: Rgb;
  /** Sleeves under the jersey, the socks' stripe, the piping. */
  trim: Rgb;
  pants: Rgb;
  socks: Rgb;
  cap: Rgb;
  skin: Rgb;
  headwear: Headwear;
  /** Shin guards and a chest protector (the catcher), or the umpire's protector. */
  gear: Rgb | null;
  /** The number on the back. */
  number?: string;
  /** The batting helmet's ear flap (the side toward the pitcher). */
  flap?: 'L' | 'R';
  glove: 'L' | 'R' | null;
}

const SKIN_TONES: Rgb[] = [
  [236, 196, 160],
  [222, 178, 140],
  [206, 160, 122],
  [178, 128, 92],
  [140, 96, 66],
];

export const skinTone = (seed: number): Rgb => SKIN_TONES[Math.abs(seed) % SKIN_TONES.length]!;

/** A side's colours: the home side in white with the club's colour, the visitors in it. */
export function teamKit(
  color: Rgb,
  home: boolean,
): Omit<Kit, 'skin' | 'headwear' | 'gear' | 'glove'> {
  const deep = withLight(color, 0.3, 0.45);
  if (home)
    return {
      jersey: [242, 242, 238],
      trim: deep,
      pants: [236, 236, 232],
      socks: deep,
      cap: deep,
    };
  const jersey = withLight(color, 0.42, 0.4);
  return {
    jersey,
    trim: [236, 236, 232],
    pants: [172, 176, 184],
    socks: shade(jersey, -0.3),
    cap: shade(jersey, -0.25),
  };
}

export const UMPIRE_KIT: Omit<Kit, 'skin' | 'headwear' | 'gear' | 'glove'> = {
  jersey: [30, 36, 54],
  trim: [30, 36, 54],
  pants: [86, 90, 100],
  socks: [24, 24, 28],
  cap: [22, 24, 30],
};

// --- Drawing -------------------------------------------------------------------------------

const OUTLINE: Rgb = [16, 18, 24];
const SHOE: Rgb = [26, 26, 30];
const GLOVE_COLOR: Rgb = [150, 94, 50];
const BAT_COLOR: Rgb = [214, 178, 122];
const WHITE: Rgb = [242, 242, 238];

/** A tapered capsule between two screen points. */
function capsulePath(
  ctx: CanvasRenderingContext2D,
  a: Projected,
  b: Projected,
  ra: number,
  rb: number,
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const angle = Math.atan2(dy, dx);
  const span = Math.hypot(dx, dy);
  ctx.beginPath();
  if (span < Math.abs(ra - rb) + 0.5) {
    ctx.arc(a.x, a.y, Math.max(ra, rb), 0, Math.PI * 2);
    return;
  }
  // The tangent lines' angle from the axis.
  const tilt = Math.asin(Math.max(-1, Math.min(1, (ra - rb) / span)));
  ctx.arc(a.x, a.y, ra, angle + Math.PI / 2 + tilt, angle - Math.PI / 2 - tilt);
  ctx.arc(b.x, b.y, rb, angle - Math.PI / 2 - tilt, angle + Math.PI / 2 + tilt);
  ctx.closePath();
}

export interface FigureOptions {
  /** Pixels for the outline (≥ 1). */
  outline: number;
  /** How see-through (leaving the field): 1 opaque. */
  alpha: number;
  /** Which way the light comes from (unit, world, pointing from the light). */
  light: P3;
  /** The skeleton's size against life (as built). */
  grow?: number;
}

/** The trunk's cross-sections up the spine: where (0 hips, 1 chest), half-width, half-depth,
 * and how far the shoulders' turn has taken over from the hips'. */
type Section = readonly [at: number, across: number, deep: number, turn: number];
const PANTS: readonly Section[] = [
  [-0.17, 0.125, 0.1, 0],
  [0, 0.17, 0.125, 0],
  [0.3, 0.152, 0.11, 0.35],
];
const JERSEY: readonly Section[] = [
  [0.22, 0.156, 0.112, 0.3],
  [0.62, 0.184, 0.126, 0.85],
  [0.9, 0.206, 0.11, 1],
  [1.06, 0.12, 0.075, 1],
];

const horizontal = (a: P3): P3 => unit({ x: a.x, y: a.y, z: 0 });

/**
 * Draw one figure in an illustrated style: flat colours lit from one side, thin lines
 * inside and a bold line round the whole figure (every part's outline is laid down thick
 * first, then the parts are painted far to near over it).
 */
export function drawFigure(
  ctx: CanvasRenderingContext2D,
  basis: CameraBasis,
  skeleton: Skeleton,
  kit: Kit,
  options: FigureOptions,
) {
  const s = skeleton;
  const p = (point: P3) => project(basis, point);
  const center = p(s.pelvis);
  if (center.depth <= 1) return;
  const grow = options.grow ?? 1;
  const px = (metres: number, at: Projected) => Math.max(0.6, metres * grow * at.scale);
  const toCamera = unit(sub(basis.position, s.chest));
  // Lit sides: a part facing the light is its colour, the other side a shade darker.
  const tone = (color: Rgb, normal: P3) =>
    -dot(normal, options.light) > 0.15 ? color : shade(color, -0.16);
  const outline = css(OUTLINE, 0.92);
  const line = Math.max(0.5, options.outline * 0.72);
  const bold = Math.max(1.1, options.outline * 2.1);
  const parts: Part[] = [];
  const depthOf = (a: P3, b: P3) => p(scale(add(a, b), 0.5)).depth;
  const piped = kit.trim.some((value, index) => Math.abs(value - kit.jersey[index]!) > 24);

  const limb = (
    a: P3,
    b: P3,
    ra: number,
    rb: number,
    color: Rgb,
    side: number,
    bias = 0,
    extra?: (c: CanvasRenderingContext2D) => void,
  ) => {
    const pa = p(a);
    const pb = p(b);
    const normal = scale(s.right, side);
    const shape = (c: CanvasRenderingContext2D) => capsulePath(c, pa, pb, px(ra, pa), px(rb, pb));
    parts.push({
      depth: depthOf(a, b) + bias,
      shape,
      draw: (c) => {
        shape(c);
        c.fillStyle = css(tone(color, normal));
        c.fill();
        c.lineWidth = line;
        c.strokeStyle = outline;
        c.stroke();
        extra?.(c);
      },
    });
  };
  /** A line along the outer side of a leg: the uniform's piping. */
  const stripe = (points: P3[], width: number) => (c: CanvasRenderingContext2D) => {
    const drawn = points.map(p);
    c.beginPath();
    drawn.forEach((point, index) =>
      index ? c.lineTo(point.x, point.y) : c.moveTo(point.x, point.y),
    );
    c.lineWidth = Math.max(0.6, px(width, drawn[0]!));
    c.strokeStyle = css(kit.trim);
    c.stroke();
  };

  // Legs: pants to below the knee, then the socks (or the catcher's guards), then the shoes.
  const hipRight = horizontal(sub(s.hipR, s.hipL));
  for (const [hip, knee, ankle, toe, sign] of [
    [s.hipL, s.kneeL, s.ankleL, s.toeL, -1],
    [s.hipR, s.kneeR, s.ankleR, s.toeR, 1],
  ] as const) {
    const calf = add(knee, scale(sub(ankle, knee), 0.42));
    const outward = scale(hipRight, sign * grow);
    const showStripe = piped && dot(outward, toCamera) > -0.35 * grow;
    limb(
      hip,
      knee,
      0.088,
      0.066,
      kit.pants,
      sign,
      0,
      showStripe
        ? stripe([add(hip, scale(outward, 0.082)), add(knee, scale(outward, 0.062))], 0.016)
        : undefined,
    );
    limb(
      knee,
      calf,
      0.066,
      0.058,
      kit.gear ?? kit.pants,
      sign,
      -0.001,
      kit.gear
        ? (c) => {
            // The knee cap of the guard.
            const at = p(knee);
            c.beginPath();
            c.arc(at.x, at.y, px(0.07, at), 0, Math.PI * 2);
            c.fillStyle = css(shade(kit.gear!, 0.12));
            c.fill();
            c.lineWidth = line;
            c.strokeStyle = outline;
            c.stroke();
          }
        : showStripe
          ? stripe([add(knee, scale(outward, 0.062)), add(calf, scale(outward, 0.055))], 0.016)
          : undefined,
    );
    limb(calf, ankle, 0.058, 0.045, kit.gear ?? kit.socks, sign, -0.002);
    limb(ankle, toe, 0.054, 0.046, SHOE, sign, -0.003);
  }

  // The trunk: cross-sections up the spine, outlined as they look from the camera.
  const spine = sub(s.chest, s.pelvis);
  const spineLength = Math.hypot(spine.x, spine.y, spine.z) || 0.5 * grow;
  const axis = unit(spine);
  let across = cross(scale(toCamera, -1), axis);
  if (Math.hypot(across.x, across.y, across.z) < 1e-3) across = s.chestRight;
  across = unit(across);
  const frame = (turn: number) => {
    const mixed = add(scale(hipRight, 1 - turn), scale(s.chestRight, turn));
    const right = unit(sub(mixed, scale(axis, dot(mixed, axis))));
    return { right, ahead: cross(axis, right) };
  };
  const levelAt = (at: number) => add(s.pelvis, scale(axis, at * spineLength));
  const section = ([at, wide, deep, turn]: Section) => {
    const { right, ahead } = frame(turn);
    const half = Math.hypot(wide * dot(right, across), deep * dot(ahead, across)) * grow;
    const middle = levelAt(at);
    return {
      middle,
      half,
      left: add(middle, scale(across, -half)),
      right: add(middle, scale(across, half)),
      ahead,
      deep,
    };
  };
  const outlineOf = (sections: readonly Section[], bottom: number, top: number | null) => {
    const cuts = sections.map(section);
    return [
      p(levelAt(bottom)),
      ...cuts.map((cut) => p(cut.left)),
      ...(top === null ? [] : [p(levelAt(top))]),
      ...cuts.reverse().map((cut) => p(cut.right)),
    ];
  };
  const pantsShape = outlineOf(PANTS, -0.22, null);
  const jerseyShape = outlineOf(JERSEY, 0.2, 1.1);
  const trunkDepth = depthOf(s.pelvis, s.chest);
  const chestFrame = frame(1);
  const facingCamera = dot(chestFrame.ahead, toCamera);
  const darkSide = dot(across, options.light) > 0 ? 1 : -1;

  parts.push({
    depth: trunkDepth + 0.002,
    shape: (c) => smoothClosed(c, pantsShape),
    draw: (c) => {
      smoothClosed(c, pantsShape);
      c.fillStyle = css(kit.pants);
      c.fill();
      c.lineWidth = line;
      c.strokeStyle = outline;
      c.stroke();
    },
  });
  parts.push({
    depth: trunkDepth,
    shape: (c) => smoothClosed(c, jerseyShape),
    draw: (c) => {
      smoothClosed(c, jerseyShape);
      c.fillStyle = css(tone(kit.jersey, chestFrame.ahead));
      c.fill();
      // A shade down the side away from the light.
      c.save();
      c.clip();
      const cuts = JERSEY.map(section);
      const band = [
        ...cuts.map((cut) => p(add(cut.middle, scale(across, darkSide * cut.half * 1.3)))),
        ...[...cuts]
          .reverse()
          .map((cut) => p(add(cut.middle, scale(across, darkSide * cut.half * 0.38)))),
      ];
      smoothClosed(c, band);
      c.fillStyle = css(shade(kit.jersey, -0.22), 0.6);
      c.fill();
      c.restore();
      smoothClosed(c, jerseyShape);
      c.lineWidth = line;
      c.strokeStyle = outline;
      c.stroke();

      // The belt.
      const waist = section(JERSEY[0]!);
      const beltL = p(waist.left);
      const beltR = p(waist.right);
      c.beginPath();
      c.moveTo(beltL.x, beltL.y);
      c.lineTo(beltR.x, beltR.y);
      c.lineWidth = Math.max(1, px(0.034, beltL));
      c.strokeStyle = css(shade(kit.trim, -0.35));
      c.stroke();

      const onFront = (at: number, offset: number, lift = 0) => {
        const cut = section([at, 0.18, 0.125, at > 0.5 ? 1 : 0.5]);
        const sideways = Math.max(-0.95, Math.min(0.95, offset / 0.18));
        return add(
          add(cut.middle, scale(axis, lift * grow)),
          add(
            scale(frame(1).right, offset * grow),
            scale(cut.ahead, 0.125 * grow * Math.sqrt(1 - sideways * sideways)),
          ),
        );
      };
      if (kit.gear && facingCamera > 0.1) {
        // The catcher's or the umpire's chest protector, seen from the front.
        const plate = [
          onFront(1.0, -0.15),
          onFront(1.0, 0.15),
          onFront(0.62, 0.17),
          onFront(0.32, 0.12),
          onFront(0.28, 0),
          onFront(0.32, -0.12),
          onFront(0.62, -0.17),
        ].map(p);
        smoothClosed(c, plate);
        c.fillStyle = css(kit.gear);
        c.fill();
        c.lineWidth = line;
        c.strokeStyle = outline;
        c.stroke();
      } else if (facingCamera > 0.22 && piped) {
        // The placket's piping, and a club script across the chest (no letters: a swash).
        const placket = [onFront(1.02, 0), onFront(0.62, 0), onFront(0.26, 0)].map(p);
        c.beginPath();
        placket.forEach((point, index) =>
          index ? c.lineTo(point.x, point.y) : c.moveTo(point.x, point.y),
        );
        c.lineWidth = Math.max(0.6, px(0.012, placket[0]!));
        c.strokeStyle = css(kit.trim, 0.85);
        c.stroke();
        const size = px(0.03, placket[1]!);
        if (size >= 1.2) {
          const script = [
            onFront(0.72, -0.13, 0),
            onFront(0.72, -0.07, 0.05),
            onFront(0.72, -0.01, -0.01),
            onFront(0.72, 0.05, 0.045),
            onFront(0.72, 0.12, 0.01),
          ].map(p);
          smoothOpen(c, script);
          c.lineWidth = size;
          c.strokeStyle = css(kit.trim);
          c.stroke();
          const swash = [onFront(0.62, -0.1), onFront(0.6, 0.02, 0.0), onFront(0.65, 0.14)].map(p);
          smoothOpen(c, swash);
          c.lineWidth = size * 0.45;
          c.stroke();
        }
      }
      // The number on the back.
      if (kit.number && facingCamera < -0.35) {
        const at = p(add(levelAt(0.6), scale(chestFrame.ahead, -0.126 * grow)));
        const size = px(0.2, at);
        if (size >= 7) {
          c.font = `900 ${size.toFixed(1)}px system-ui, sans-serif`;
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.lineWidth = Math.max(1, size * 0.06);
          const light = kit.jersey[0] > 200;
          c.strokeStyle = css(light ? kit.trim : WHITE);
          c.fillStyle = css(light ? shade(kit.trim, -0.2) : WHITE);
          c.strokeText(kit.number, at.x, at.y);
          c.fillText(kit.number, at.x, at.y);
        }
      }
    },
  });

  // Arms: the sleeve, the undershirt, the hand (in a batting glove) or the glove.
  const hands = kit.headwear === 'helmet' ? mixRgb(kit.trim, WHITE, 0.45) : kit.skin;
  for (const [shoulder, elbow, hand, sign, isGlove] of [
    [s.shoulderL, s.elbowL, s.handL, -1, kit.glove === 'L'],
    [s.shoulderR, s.elbowR, s.handR, 1, kit.glove === 'R'],
  ] as const) {
    const sleeve = add(shoulder, scale(sub(elbow, shoulder), 0.5));
    limb(shoulder, sleeve, 0.076, 0.068, kit.jersey, sign, -0.004);
    limb(sleeve, elbow, 0.052, 0.048, kit.trim, sign, -0.0035);
    limb(elbow, hand, 0.048, 0.038, kit.trim, sign, -0.005);
    const ph = p(hand);
    const pe = p(elbow);
    if (isGlove) {
      const big = kit.headwear === 'catcher';
      const radius = px(big ? 0.13 : 0.106, ph);
      const run = Math.hypot(ph.x - pe.x, ph.y - pe.y) || 1;
      const along = { x: (ph.x - pe.x) / run, y: (ph.y - pe.y) / run };
      const middle = { x: ph.x + along.x * radius * 0.35, y: ph.y + along.y * radius * 0.35 };
      const angle = Math.atan2(along.y, along.x);
      const thumbSide = sign * (dot(s.chestAhead, toCamera) > 0 ? -1 : 1);
      const thumb = {
        x: middle.x - along.y * radius * 0.66 * thumbSide - along.x * radius * 0.2,
        y: middle.y + along.x * radius * 0.66 * thumbSide - along.y * radius * 0.2,
      };
      const shape = (c: CanvasRenderingContext2D) => {
        c.beginPath();
        c.ellipse(
          middle.x,
          middle.y,
          radius * (big ? 1 : 1.06),
          radius * (big ? 0.96 : 0.8),
          angle,
          0,
          Math.PI * 2,
        );
        c.moveTo(thumb.x + radius * 0.42, thumb.y);
        c.ellipse(
          thumb.x,
          thumb.y,
          radius * 0.42,
          radius * 0.27,
          angle + 0.6 * thumbSide,
          0,
          Math.PI * 2,
        );
      };
      parts.push({
        depth: ph.depth - 0.01,
        shape,
        draw: (c) => {
          shape(c);
          c.fillStyle = css(GLOVE_COLOR);
          c.fill();
          c.lineWidth = line;
          c.strokeStyle = outline;
          c.stroke();
          if (radius >= 4) {
            // The web and the pocket.
            c.beginPath();
            c.ellipse(middle.x, middle.y, radius * 0.55, radius * 0.42, angle, 0, Math.PI * 2);
            c.fillStyle = css(shade(GLOVE_COLOR, -0.22));
            c.fill();
            c.beginPath();
            c.moveTo(
              middle.x + along.x * radius * 0.7 - along.y * radius * 0.4,
              middle.y + along.y * radius * 0.7 + along.x * radius * 0.4,
            );
            c.lineTo(
              middle.x + along.x * radius * 0.7 + along.y * radius * 0.4,
              middle.y + along.y * radius * 0.7 - along.x * radius * 0.4,
            );
            c.lineWidth = Math.max(0.6, radius * 0.1);
            c.strokeStyle = css(shade(GLOVE_COLOR, -0.4));
            c.stroke();
          }
        },
      });
    } else {
      const shape = (c: CanvasRenderingContext2D) => {
        c.beginPath();
        c.arc(ph.x, ph.y, px(0.05, ph), 0, Math.PI * 2);
      };
      parts.push({
        depth: ph.depth - 0.01,
        shape,
        draw: (c) => {
          shape(c);
          c.fillStyle = css(hands);
          c.fill();
          c.lineWidth = line;
          c.strokeStyle = outline;
          c.stroke();
        },
      });
    }
  }

  // The bat.
  if (s.bat) {
    const knob = p(s.bat.knob);
    const tip = p(s.bat.tip);
    const shape = (c: CanvasRenderingContext2D) =>
      capsulePath(c, knob, tip, px(0.018, knob), px(0.034, tip));
    parts.push({
      depth: Math.min(knob.depth, tip.depth) + 0.02,
      shape,
      draw: (c) => {
        shape(c);
        c.fillStyle = css(BAT_COLOR);
        c.fill();
        c.lineWidth = line;
        c.strokeStyle = outline;
        c.stroke();
      },
    });
  }

  parts.push(
    headPart({
      basis,
      head: s.head,
      neck: s.neck,
      face: s.face,
      kit,
      grow,
      light: options.light,
      line,
      outline,
    }),
  );

  parts.sort((a, b) => b.depth - a.depth);
  ctx.save();
  ctx.globalAlpha = options.alpha;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // The bold line round the figure: every part's outline, thick, under all the paint.
  ctx.lineWidth = bold;
  ctx.strokeStyle = outline;
  for (const part of parts) {
    if (!part.shape) continue;
    part.shape(ctx);
    ctx.stroke();
  }
  for (const part of parts) part.draw(ctx);
  ctx.restore();
}

/** The figure's shadow cast along `light` onto the ground: a flattened silhouette. */
export function drawShadow(
  ctx: CanvasRenderingContext2D,
  basis: CameraBasis,
  skeleton: Skeleton,
  light: P3,
) {
  if (light.z >= -0.05) return;
  const onGround = (point: P3): P3 => {
    const k = point.z / -light.z;
    return { x: point.x + light.x * k, y: point.y + light.y * k, z: 0.02 };
  };
  const s = skeleton;
  const bone = (a: P3, b: P3, ra: number, rb: number) => {
    const pa = project(basis, onGround(a));
    const pb = project(basis, onGround(b));
    if (pa.depth <= 1 || pb.depth <= 1) return;
    capsulePath(ctx, pa, pb, Math.max(0.5, ra * pa.scale), Math.max(0.5, rb * pb.scale));
    ctx.fill();
  };
  bone(s.hipL, s.ankleL, 0.08, 0.06);
  bone(s.hipR, s.ankleR, 0.08, 0.06);
  bone(s.pelvis, s.neck, 0.15, 0.17);
  bone(s.shoulderL, s.handL, 0.06, 0.05);
  bone(s.shoulderR, s.handR, 0.06, 0.05);
  bone(s.neck, s.head, 0.11, 0.12);
  if (s.bat) bone(s.bat.knob, s.bat.tip, 0.02, 0.03);
}

/** A soft dark patch on the ground under a figure. */
export function drawContactShadow(ctx: CanvasRenderingContext2D, basis: CameraBasis, at: P2) {
  const center = project(basis, { x: at.x, y: at.y, z: 0 });
  if (center.depth <= 1) return;
  const side = project(basis, { x: at.x + 0.45, y: at.y, z: 0 });
  const back = project(basis, { x: at.x, y: at.y + 0.45, z: 0 });
  const rx = Math.max(1, Math.hypot(side.x - center.x, side.y - center.y));
  const ry = Math.max(0.6, Math.hypot(back.x - center.x, back.y - center.y));
  ctx.beginPath();
  ctx.ellipse(
    center.x,
    center.y,
    Math.max(rx, ry),
    Math.min(rx, ry) * 0.9 + 0.4,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
}
