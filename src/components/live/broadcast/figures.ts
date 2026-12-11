import { project, type CameraBasis, type Projected } from './camera';
import { css, mixRgb, shade, withLight, type Rgb } from './colors';
import type { P2, P3 } from './fieldGeometry';
import type { Pose, V3 } from './poses';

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
const HEAD = 0.115;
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

const add = (a: P3, b: P3): P3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: P3, b: P3): P3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (a: P3, k: number): P3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const dot = (a: P3, b: P3) => a.x * b.x + a.y * b.y + a.z * b.z;
const length = (a: P3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: P3): P3 => {
  const size = length(a) || 1;
  return { x: a.x / size, y: a.y / size, z: a.z / size };
};

/** Two-bone IK: the middle joint for a root, a target and the bone lengths, bending toward
 * `pole`. Returns the middle joint and the (reachable) end. */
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
    const grip = scale(add(handL, handR), 0.5);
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
const SHOE: Rgb = [24, 24, 28];
const GLOVE_COLOR: Rgb = [146, 92, 48];
const BAT_COLOR: Rgb = [214, 178, 122];

interface Part {
  depth: number;
  draw(ctx: CanvasRenderingContext2D): void;
}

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

/** Draw one figure. */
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
  const lightFacing = (normal: P3) => -dot(normal, options.light);
  const tone = (color: Rgb, normal: P3) => {
    const lit = lightFacing(normal);
    return lit > 0.15 ? color : shade(color, -0.16);
  };
  const outline = css(OUTLINE, 0.9);
  const lineWidth = options.outline;
  const parts: Part[] = [];
  const depthOf = (a: P3, b: P3) => p(scale(add(a, b), 0.5)).depth;

  const limb = (a: P3, b: P3, ra: number, rb: number, color: Rgb, side: number, bias = 0) => {
    const pa = p(a);
    const pb = p(b);
    const normal = scale(s.right, side);
    parts.push({
      depth: depthOf(a, b) + bias,
      draw: (c) => {
        capsulePath(c, pa, pb, px(ra, pa), px(rb, pb));
        c.fillStyle = css(tone(color, normal));
        c.fill();
        c.lineWidth = lineWidth;
        c.strokeStyle = outline;
        c.stroke();
      },
    });
  };

  // Legs: pants to below the knee, then the socks, then the shoes.
  for (const [hip, knee, ankle, toe, sign] of [
    [s.hipL, s.kneeL, s.ankleL, s.toeL, -1],
    [s.hipR, s.kneeR, s.ankleR, s.toeR, 1],
  ] as const) {
    const calf = add(knee, scale(sub(ankle, knee), 0.42));
    limb(hip, knee, 0.085, 0.068, kit.pants, sign);
    limb(knee, calf, 0.068, 0.058, kit.gear ?? kit.pants, sign, -0.001);
    limb(calf, ankle, 0.058, 0.045, kit.gear ?? kit.socks, sign, -0.002);
    limb(ankle, toe, 0.05, 0.042, SHOE, sign, -0.003);
  }

  // The trunk: a tapered block from the hips to the shoulders, as wide as it looks.
  const pPelvis = p(s.pelvis);
  const pChest = p(s.chest);
  const across = (a: P3, b: P3, at: Projected) => {
    const pa = p(a);
    const pb = p(b);
    return Math.hypot(pa.x - pb.x, pa.y - pb.y) / 2 / Math.max(1e-3, at.scale);
  };
  const chestHalf = Math.max(0.15, across(s.shoulderL, s.shoulderR, pChest) / grow + 0.02);
  const hipHalf = Math.max(0.13, across(s.hipL, s.hipR, pPelvis) / grow + 0.05);
  const facingCamera = dot(s.chestAhead, toCamera);
  const trunkDepth = depthOf(s.pelvis, s.chest);
  parts.push({
    depth: trunkDepth,
    draw: (c) => {
      // Hips and seat in the pants.
      const belt = add(s.pelvis, scale(sub(s.chest, s.pelvis), 0.22));
      const pBelt = p(belt);
      capsulePath(c, pPelvis, pBelt, px(hipHalf, pPelvis), px(hipHalf * 0.98, pBelt));
      c.fillStyle = css(kit.pants);
      c.fill();
      c.lineWidth = lineWidth;
      c.strokeStyle = outline;
      c.stroke();
      // The jersey.
      const shoulderLine = add(s.chest, scale(sub(s.pelvis, s.chest), 0.08));
      const pTop = p(shoulderLine);
      capsulePath(c, pBelt, pTop, px(hipHalf * 0.94, pBelt), px(chestHalf, pTop));
      c.fillStyle = css(tone(kit.jersey, s.chestAhead));
      c.fill();
      c.stroke();
      // A shade down the side away from the light.
      c.save();
      c.clip();
      const lit = dot(s.chestRight, options.light) > 0 ? -1 : 1;
      const edge = p(add(s.chest, scale(s.chestRight, lit * chestHalf * grow)));
      c.fillStyle = css(shade(kit.jersey, -0.22), 0.55);
      c.beginPath();
      c.arc(edge.x, edge.y, px(chestHalf * 0.9, pTop), 0, Math.PI * 2);
      c.fill();
      c.restore();
      // The belt.
      c.beginPath();
      const beltL = p(add(belt, scale(s.chestRight, -hipHalf * grow)));
      const beltR = p(add(belt, scale(s.chestRight, hipHalf * grow)));
      c.moveTo(beltL.x, beltL.y);
      c.lineTo(beltR.x, beltR.y);
      c.lineWidth = Math.max(1, px(0.035, pBelt));
      c.strokeStyle = css(shade(kit.trim, -0.35));
      c.stroke();
      // The catcher's or the umpire's chest protector, seen from the front.
      if (kit.gear && facingCamera > 0.1) {
        const top = p(add(s.chest, scale(sub(s.pelvis, s.chest), 0.05)));
        const bottom = p(add(s.chest, scale(sub(s.pelvis, s.chest), 0.62)));
        capsulePath(c, top, bottom, px(chestHalf * 0.72, top), px(hipHalf * 0.6, bottom));
        c.fillStyle = css(kit.gear);
        c.fill();
        c.lineWidth = lineWidth;
        c.strokeStyle = outline;
        c.stroke();
      }
      // The number on the back.
      if (kit.number && facingCamera < -0.35) {
        const at = p(add(s.chest, scale(sub(s.pelvis, s.chest), 0.4)));
        const size = px(0.2, at);
        if (size >= 7) {
          c.font = `900 ${size.toFixed(1)}px system-ui, sans-serif`;
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.lineWidth = Math.max(1, size * 0.12);
          c.strokeStyle = css(kit.jersey[0] > 200 ? kit.trim : [240, 240, 236]);
          c.fillStyle = css(kit.jersey[0] > 200 ? shade(kit.trim, -0.2) : [250, 250, 246]);
          c.fillText(kit.number, at.x, at.y);
        }
      }
    },
  });

  // Arms: a short sleeve, the undershirt, the hand or the glove.
  for (const [shoulder, elbow, hand, sign, isGlove] of [
    [s.shoulderL, s.elbowL, s.handL, -1, kit.glove === 'L'],
    [s.shoulderR, s.elbowR, s.handR, 1, kit.glove === 'R'],
  ] as const) {
    const sleeve = add(shoulder, scale(sub(elbow, shoulder), 0.55));
    limb(shoulder, sleeve, 0.068, 0.058, kit.jersey, sign, -0.004);
    limb(sleeve, elbow, 0.055, 0.05, kit.trim, sign, -0.004);
    limb(elbow, hand, 0.05, 0.04, kit.trim, sign, -0.005);
    const ph = p(hand);
    parts.push({
      depth: ph.depth - 0.01,
      draw: (c) => {
        c.beginPath();
        if (isGlove) {
          const r = px(0.1, ph);
          c.ellipse(ph.x, ph.y, r, r * 0.82, 0, 0, Math.PI * 2);
          c.fillStyle = css(GLOVE_COLOR);
        } else {
          c.arc(ph.x, ph.y, px(0.045, ph), 0, Math.PI * 2);
          c.fillStyle = css(kit.skin);
        }
        c.fill();
        c.lineWidth = lineWidth;
        c.strokeStyle = outline;
        c.stroke();
      },
    });
  }

  // The bat.
  if (s.bat) {
    const knob = p(s.bat.knob);
    const tip = p(s.bat.tip);
    parts.push({
      depth: Math.min(knob.depth, tip.depth) + 0.02,
      draw: (c) => {
        capsulePath(c, knob, tip, px(0.018, knob), px(0.034, tip));
        c.fillStyle = css(BAT_COLOR);
        c.fill();
        c.lineWidth = lineWidth;
        c.strokeStyle = outline;
        c.stroke();
      },
    });
  }

  // The head, the cap or helmet and its brim, the mask.
  const pHead = p(s.head);
  const faceToCamera = dot(s.face, toCamera);
  parts.push({
    depth: pHead.depth - 0.05,
    draw: (c) => {
      const r = px(HEAD, pHead);
      const brimEnd = p(
        add(s.head, add(scale(s.face, HEAD * 1.55 * grow), { x: 0, y: 0, z: 0.035 * grow })),
      );
      const brimSide = brimEnd.depth > pHead.depth;
      const crown = kit.headwear === 'helmet' || kit.headwear === 'catcher' ? 0.62 : 0.5;
      const drawBrim = () => {
        if (kit.headwear === 'catcher') return;
        const bx = (brimEnd.x - pHead.x) * 0.72 + pHead.x;
        const by = (brimEnd.y - pHead.y) * 0.72 + pHead.y - r * 0.28;
        c.beginPath();
        c.ellipse(
          bx,
          by,
          r * 0.72,
          r * 0.3,
          Math.atan2(brimEnd.y - pHead.y, brimEnd.x - pHead.x),
          0,
          Math.PI * 2,
        );
        c.fillStyle = css(shade(kit.cap, -0.12));
        c.fill();
        c.lineWidth = lineWidth;
        c.strokeStyle = outline;
        c.stroke();
      };
      if (brimSide) drawBrim();
      // Neck.
      const pNeck = p(s.neck);
      capsulePath(c, pNeck, pHead, px(0.05, pNeck), px(0.05, pHead));
      c.fillStyle = css(shade(kit.skin, -0.08));
      c.fill();
      // The head: face toward the camera, hair from behind.
      c.beginPath();
      c.arc(pHead.x, pHead.y, r, 0, Math.PI * 2);
      c.fillStyle = css(faceToCamera > -0.2 ? kit.skin : mixRgb([34, 28, 26], kit.skin, 0.15));
      c.fill();
      c.lineWidth = lineWidth;
      c.strokeStyle = outline;
      c.stroke();
      // The cap's crown over the top of the head.
      c.save();
      c.beginPath();
      c.arc(pHead.x, pHead.y, r, 0, Math.PI * 2);
      c.clip();
      c.fillStyle = css(kit.cap);
      c.fillRect(pHead.x - r * 1.2, pHead.y - r * 1.2, r * 2.4, r * 1.2 * crown * 1.6);
      if (kit.headwear === 'helmet' || kit.headwear === 'catcher') {
        // A gloss on the helmet.
        c.fillStyle = 'rgb(255 255 255 / 22%)';
        c.beginPath();
        c.ellipse(pHead.x - r * 0.3, pHead.y - r * 0.55, r * 0.38, r * 0.16, -0.4, 0, Math.PI * 2);
        c.fill();
      }
      if (kit.headwear === 'catcher' && faceToCamera > 0) {
        // The mask's bars over the face.
        c.strokeStyle = css([28, 30, 34]);
        c.lineWidth = Math.max(1, r * 0.14);
        for (const k of [0.05, 0.38, 0.7]) {
          c.beginPath();
          c.moveTo(pHead.x - r, pHead.y + r * k);
          c.lineTo(pHead.x + r, pHead.y + r * k);
          c.stroke();
        }
      } else if (faceToCamera > 0.15 && r >= 6) {
        // Under the brim, a band of shade over the eyes.
        c.fillStyle = 'rgb(0 0 0 / 22%)';
        c.fillRect(pHead.x - r, pHead.y - r * 0.1, r * 2, r * 0.32);
      }
      c.restore();
      // The cap's edge.
      c.beginPath();
      c.arc(pHead.x, pHead.y, r, 0, Math.PI * 2);
      c.lineWidth = lineWidth;
      c.strokeStyle = outline;
      c.stroke();
      if (!brimSide) drawBrim();
    },
  });

  parts.sort((a, b) => b.depth - a.depth);
  ctx.save();
  ctx.globalAlpha = options.alpha;
  ctx.lineJoin = 'round';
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
