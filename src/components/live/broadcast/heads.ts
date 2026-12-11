import { project, type CameraBasis, type Projected } from './camera';
import { css, mixRgb, shade, type Rgb } from './colors';
import type { P3 } from './fieldGeometry';
import type { Kit } from './figures';
import { UP, add, combine, cross, dot, hull, scale, smoothClosed, sub, unit, type Pt } from './vec';

/*
 * The heads of the figures, drawn as a sphere seen from the camera: the face's features,
 * the ears and the hair placed on it in 3D (so they turn with the head), and the cap or
 * helmet as the part of a slightly larger sphere above its band, with the brim, the
 * helmet's ear flap or the catcher's mask. Far off only the cap and the skin are drawn.
 */

export interface Part {
  depth: number;
  /** The part's outer shape: the bold line round the whole figure is drawn from these. */
  shape?: (ctx: CanvasRenderingContext2D) => void;
  draw(ctx: CanvasRenderingContext2D): void;
}

export const HEAD = 0.122;
const HAIR: Rgb = [46, 38, 34];
const EYE: Rgb = [30, 24, 24];
const MASK: Rgb = [24, 26, 30];
const EMBLEM: Rgb = [244, 242, 236];

export interface HeadOptions {
  basis: CameraBasis;
  head: P3;
  neck: P3;
  /** Which way the face looks (unit). */
  face: P3;
  kit: Kit;
  grow: number;
  /** Which way the light travels (unit). */
  light: P3;
  /** Inner line width (px). */
  line: number;
  outline: string;
}

/** How far each headwear's shell stands off the head, and its brim's reach (head radii). */
const SHELL: Record<Kit['headwear'], { size: number; brim: number; span: number }> = {
  cap: { size: 1.07, brim: 0.9, span: 0.76 },
  umpire: { size: 1.07, brim: 0.6, span: 0.7 },
  helmet: { size: 1.16, brim: 0.5, span: 0.5 },
  catcher: { size: 1.14, brim: 0, span: 0 },
};

/** The height of the headwear's lower edge round the head (θ: 0 right, π/2 the front). */
function bandHeight(headwear: Kit['headwear'], theta: number): number {
  const ahead = Math.sin(theta);
  switch (headwear) {
    case 'helmet':
      return ahead > 0 ? -0.34 + 0.64 * ahead * ahead : -0.34;
    case 'catcher':
      return 0.28 * ahead;
    default:
      return 0.2 + 0.12 * ahead;
  }
}

export function headPart(o: HeadOptions): Part {
  const { basis, kit } = o;
  const R = HEAD * o.grow;
  const p = (point: P3): Projected => project(basis, point);
  const center = p(o.head);
  const r = Math.max(0.8, R * center.scale);
  const f = o.face;
  const flat = Math.hypot(f.x, f.y);
  const rh = flat < 1e-3 ? { x: 1, y: 0, z: 0 } : unit({ x: f.y, y: -f.x, z: 0 });
  const uh = cross(rh, f);
  const toCamera = unit(sub(basis.position, o.head));
  /** A point on the head's sphere (or `k` times out): across, ahead, up. */
  const on = (a: number, b: number, c: number, k = 1) =>
    add(o.head, scale(unit(combine(rh, a, f, b, uh, c)), R * k));
  const seen = (a: number, b: number, c: number) =>
    dot(unit(combine(rh, a, f, b, uh, c)), toCamera);
  const shell = SHELL[kit.headwear];
  const capSize = shell.size;
  const bandAt = (theta: number, k = capSize) => {
    const u = bandHeight(kit.headwear, theta);
    const across = Math.sqrt(Math.max(0, 1 - u * u));
    return add(
      o.head,
      scale(combine(rh, Math.cos(theta) * across, f, Math.sin(theta) * across, uh, u), R * k),
    );
  };
  // The light's direction on the screen: the side of a round part away from it is darker.
  const lightX = dot(o.light, basis.right);
  const lightY = -dot(o.light, basis.up);
  const lightSize = Math.hypot(lightX, lightY) || 1;
  const toLight = { x: -lightX / lightSize, y: -lightY / lightSize };

  /** Fill the current clip with `dark`, then a disc toward the light with `lit`. */
  const shadeRound = (c: CanvasRenderingContext2D, at: Pt, radius: number, lit: Rgb, dark: Rgb) => {
    c.fillStyle = css(dark);
    c.fillRect(at.x - radius * 1.4, at.y - radius * 1.4, radius * 2.8, radius * 2.8);
    c.beginPath();
    c.arc(
      at.x + toLight.x * radius * 0.3,
      at.y + toLight.y * radius * 0.3,
      radius * 1.02,
      0,
      Math.PI * 2,
    );
    c.fillStyle = css(lit);
    c.fill();
  };

  // The jaw: a smaller round under the face, so a profile has a chin.
  const jaw = p(on(0, 0.62, -0.78, 0.62));
  const jawR = r * 0.6;
  const shellR = r * capSize;

  // --- The headwear's shapes on the screen.
  const crown: Pt[] = (() => {
    const points: Pt[] = [];
    // The band where it faces the camera.
    for (let k = 0; k < 24; k++) {
      const theta = (k / 24) * Math.PI * 2;
      const point = bandAt(theta);
      if (dot(unit(sub(point, o.head)), toCamera) > -0.12) points.push(p(point));
    }
    // The shell's outline above the band.
    let e1 = cross(toCamera, UP);
    if (Math.hypot(e1.x, e1.y, e1.z) < 1e-4) e1 = rh;
    e1 = unit(e1);
    const e2 = cross(e1, toCamera);
    for (let k = 0; k < 32; k++) {
      const phi = (k / 32) * Math.PI * 2;
      const direction = add(scale(e1, Math.cos(phi)), scale(e2, Math.sin(phi)));
      const height = dot(direction, uh);
      const theta = Math.atan2(dot(direction, f), dot(direction, rh));
      if (height > bandHeight(kit.headwear, theta))
        points.push(p(add(o.head, scale(direction, R * capSize))));
    }
    return hull(points);
  })();

  const brim: Pt[] = [];
  let brimFar = false;
  if (shell.brim > 0) {
    const inner: Pt[] = [];
    const outer: Pt[] = [];
    for (let k = 0; k <= 10; k++) {
      const theta = Math.PI * (0.1 + 0.8 * (k / 10));
      const ahead = Math.sin(theta);
      const u = bandHeight(kit.headwear, theta);
      const across = Math.sqrt(Math.max(0, 1 - u * u)) * capSize;
      inner.push(p(bandAt(theta, capSize * 1.01)));
      const reach = across + shell.brim * Math.pow(ahead, 1.4);
      outer.push(
        p(
          add(
            o.head,
            scale(
              combine(
                rh,
                Math.cos(theta) * reach,
                f,
                ahead * reach,
                uh,
                u * capSize - 0.12 * ahead * shell.brim,
              ),
              R,
            ),
          ),
        ),
      );
    }
    brim.push(...inner, ...outer.reverse());
    const tip = p(on(0, 1, 0, capSize + shell.brim));
    brimFar = tip.depth > center.depth;
  }
  const underside = dot(uh, toCamera) < -0.04;

  const flapSide = kit.flap === 'R' ? 1 : -1;
  const hasEar = (side: number) =>
    kit.headwear === 'cap' ||
    kit.headwear === 'umpire' ||
    (kit.headwear === 'helmet' && side !== flapSide);
  const ear = (side: number) => ({
    at: p(on(side, -0.1, -0.06, 1.0)),
    seen: seen(side, -0.1, -0.06),
  });

  const detail = r >= 4.2;

  const drawEar = (c: CanvasRenderingContext2D, side: number) => {
    const { at, seen: facing } = ear(side);
    const rx = r * (0.1 + 0.13 * Math.abs(facing));
    const ry = r * 0.27;
    c.beginPath();
    c.ellipse(at.x, at.y, rx, ry, 0, 0, Math.PI * 2);
    c.fillStyle = css(shade(kit.skin, -0.06));
    c.fill();
    c.lineWidth = o.line;
    c.strokeStyle = o.outline;
    c.stroke();
    if (r >= 10 && facing > 0.3) {
      c.beginPath();
      c.ellipse(at.x, at.y, rx * 0.5, ry * 0.55, 0, 0, Math.PI * 2);
      c.strokeStyle = css(shade(kit.skin, -0.3));
      c.lineWidth = Math.max(0.6, r * 0.035);
      c.stroke();
    }
  };

  const drawBrim = (c: CanvasRenderingContext2D) => {
    if (brim.length < 3) return;
    smoothClosed(c, brim);
    c.fillStyle = css(underside && !brimFar ? shade(kit.cap, -0.42) : shade(kit.cap, -0.1));
    c.fill();
    c.lineWidth = o.line;
    c.strokeStyle = o.outline;
    c.stroke();
  };

  const headPath = (c: CanvasRenderingContext2D) => {
    c.moveTo(center.x + r, center.y);
    c.arc(center.x, center.y, r, 0, Math.PI * 2);
    c.moveTo(jaw.x + jawR, jaw.y);
    c.arc(jaw.x, jaw.y, jawR, 0, Math.PI * 2);
  };

  /** The hair: the half of the head behind the face, inside the head's round. */
  const drawHair = (c: CanvasRenderingContext2D) => {
    const fx = dot(f, basis.right);
    const fy = -dot(f, basis.up);
    const size = Math.hypot(fx, fy);
    const front = dot(f, toCamera);
    if (size < 0.06) {
      if (front < 0) {
        c.fillStyle = css(HAIR);
        c.fillRect(center.x - r, center.y - r, r * 2, r * 2);
      }
      return;
    }
    const g = { x: fx / size, y: fy / size };
    const q = { x: -g.y, y: g.x };
    const squash = Math.abs(front);
    // A little ahead of the ears: the hairline at the temples.
    const shift = 0.12;
    const points: Pt[] = [];
    for (let k = 0; k <= 16; k++) {
      const phi = (k / 16) * Math.PI;
      points.push({
        x: center.x + r * 1.05 * (q.x * Math.cos(phi) - g.x * Math.sin(phi)),
        y: center.y + r * 1.05 * (q.y * Math.cos(phi) - g.y * Math.sin(phi)),
      });
    }
    const sideOf = front >= 0 ? -1 : 1;
    for (let k = 16; k >= 0; k--) {
      const phi = (k / 16) * Math.PI;
      const along = sideOf * squash * Math.sin(phi) + shift * size;
      points.push({
        x: center.x + r * (q.x * Math.cos(phi) + g.x * along),
        y: center.y + r * (q.y * Math.cos(phi) + g.y * along),
      });
    }
    // Short hair: none below the nape.
    const up = { x: dot(uh, basis.right), y: -dot(uh, basis.up) };
    const upSize = Math.hypot(up.x, up.y) || 1;
    up.x /= upSize;
    up.y /= upSize;
    // The hairline at the nape curves up round the sides: the hair is clipped to a large
    // round whose lowest point is the back of the head at the nape.
    const nape = p(add(add(o.head, scale(uh, -0.58 * R)), scale(f, -0.7 * R)));
    const bowl = r * 2.4;
    c.save();
    c.beginPath();
    c.arc(nape.x + up.x * bowl, nape.y + up.y * bowl, bowl, 0, Math.PI * 2);
    c.clip();
    c.beginPath();
    points.forEach((point, index) =>
      index ? c.lineTo(point.x, point.y) : c.moveTo(point.x, point.y),
    );
    c.closePath();
    c.fillStyle = css(HAIR);
    c.fill();
    c.restore();
  };

  const drawFace = (c: CanvasRenderingContext2D) => {
    const faceSeen = seen(0, 1, 0);
    if (faceSeen < -0.15 || r < 4.2) return;
    // Shade under the brim.
    if (kit.headwear !== 'catcher') {
      const band: Pt[] = [];
      for (let k = 0; k <= 8; k++) band.push(p(on(-0.98 + (1.96 * k) / 8, 0.75, 0.34)));
      for (let k = 8; k >= 0; k--) {
        const across = -0.98 + (1.96 * k) / 8;
        band.push(p(on(across, 0.85, 0.1 + 0.1 * across * across)));
      }
      c.beginPath();
      band.forEach((point, index) =>
        index ? c.lineTo(point.x, point.y) : c.moveTo(point.x, point.y),
      );
      c.closePath();
      c.fillStyle = 'rgb(40 20 10 / 13%)';
      c.fill();
    }
    // Eyes and brows.
    for (const side of [-1, 1]) {
      const facing = seen(side * 0.4, 0.88, 0.02);
      if (facing < 0.12) continue;
      const eye = p(on(side * 0.4, 0.88, 0.02));
      const width = r * 0.07 * (0.35 + 0.65 * facing);
      const height = r * (r < 8 ? 0.1 : 0.13);
      c.beginPath();
      c.ellipse(eye.x, eye.y, Math.max(0.5, width), Math.max(0.6, height), 0, 0, Math.PI * 2);
      c.fillStyle = css(EYE);
      c.fill();
      if (r >= 15) {
        c.beginPath();
        c.arc(eye.x - width * 0.3, eye.y - height * 0.35, Math.max(0.6, r * 0.022), 0, Math.PI * 2);
        c.fillStyle = 'rgb(255 255 255 / 85%)';
        c.fill();
      }
      if (r >= 7) {
        const inner = p(on(side * 0.16, 0.92, 0.27));
        const outer = p(on(side * 0.58, 0.78, 0.3));
        c.beginPath();
        c.moveTo(inner.x, inner.y);
        c.lineTo(outer.x, outer.y);
        c.lineCap = 'round';
        c.lineWidth = Math.max(0.8, r * 0.07);
        c.strokeStyle = css(HAIR);
        c.stroke();
      }
    }
    // The nose (a line across the face; a bump past the edge in profile is drawn later).
    if (r >= 8) {
      const bridge = p(on(0, 1, -0.02));
      const tip = p(on(0, 1.12, -0.22, 1.04));
      c.beginPath();
      c.moveTo(bridge.x, bridge.y);
      c.lineTo(tip.x, tip.y);
      c.lineWidth = Math.max(0.6, r * 0.05);
      c.strokeStyle = css(shade(kit.skin, -0.26));
      c.stroke();
    }
    // The mouth.
    if (r >= 6) {
      const ends = [-0.17, 0.17].filter((across) => seen(across, 0.93, -0.48) > 0.05);
      if (ends.length === 2 || (ends.length === 1 && r >= 10)) {
        const a = p(on(ends[0]!, 0.93, -0.48));
        const b = p(on(ends.length === 2 ? ends[1]! : 0, 0.98, -0.48));
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.lineWidth = Math.max(0.6, r * 0.055);
        c.strokeStyle = css(shade(kit.skin, -0.4));
        c.stroke();
      }
    }
  };

  const drawNoseInProfile = (c: CanvasRenderingContext2D) => {
    if (r < 6 || seen(0, 1, 0) < -0.1) return;
    const tip = p(on(0, 1.12, -0.22, 1.08));
    if (Math.hypot(tip.x - center.x, tip.y - center.y) <= r * 0.98) return;
    const bridge = p(on(0, 1, 0.02, 0.98));
    const base = p(on(0, 0.96, -0.36, 0.99));
    c.beginPath();
    c.moveTo(bridge.x, bridge.y);
    c.lineTo(tip.x, tip.y);
    c.lineTo(base.x, base.y);
    c.closePath();
    c.fillStyle = css(kit.skin);
    c.fill();
    c.lineWidth = o.line;
    c.strokeStyle = o.outline;
    c.stroke();
  };

  const drawShell = (c: CanvasRenderingContext2D) => {
    if (crown.length < 3) return;
    const path = () => {
      c.beginPath();
      crown.forEach((point, index) =>
        index ? c.lineTo(point.x, point.y) : c.moveTo(point.x, point.y),
      );
      c.closePath();
    };
    path();
    c.save();
    c.clip();
    shadeRound(c, center, shellR, kit.cap, shade(kit.cap, -0.2));
    if (kit.headwear === 'helmet' || kit.headwear === 'catcher') {
      // The shine on a helmet.
      c.fillStyle = 'rgb(255 255 255 / 26%)';
      c.beginPath();
      c.ellipse(
        center.x + toLight.x * shellR * 0.45,
        center.y + toLight.y * shellR * 0.45 - shellR * 0.2,
        shellR * 0.34,
        shellR * 0.15,
        -0.5,
        0,
        Math.PI * 2,
      );
      c.fill();
    } else if (r >= 9) {
      // The cap's seams and button.
      c.strokeStyle = css(shade(kit.cap, -0.3), 0.8);
      c.lineWidth = Math.max(0.6, r * 0.035);
      for (const theta of [Math.PI * 0.5 - 0.75, Math.PI * 0.5 + 0.75]) {
        const line: Pt[] = [];
        for (let k = 0; k <= 6; k++) {
          const u =
            bandHeight(kit.headwear, theta) + ((1 - bandHeight(kit.headwear, theta)) * k) / 6;
          const across = Math.sqrt(Math.max(0, 1 - u * u));
          const point = add(
            o.head,
            scale(
              combine(rh, Math.cos(theta) * across, f, Math.sin(theta) * across, uh, u),
              R * capSize,
            ),
          );
          if (dot(unit(sub(point, o.head)), toCamera) > 0) line.push(p(point));
        }
        if (line.length > 1) {
          c.beginPath();
          line.forEach((point, index) =>
            index ? c.lineTo(point.x, point.y) : c.moveTo(point.x, point.y),
          );
          c.stroke();
        }
      }
    }
    c.restore();
    path();
    c.lineWidth = o.line;
    c.strokeStyle = o.outline;
    c.stroke();
    // The emblem on the front.
    const emblemSeen = seen(0, 0.82, 0.58);
    if (r >= 6 && emblemSeen > 0.2 && kit.headwear !== 'catcher') {
      const at = p(on(0, 0.82, 0.58, capSize));
      const size = r * 0.2;
      c.beginPath();
      c.moveTo(at.x, at.y - size);
      c.lineTo(at.x + size * 0.8 * emblemSeen, at.y);
      c.lineTo(at.x, at.y + size);
      c.lineTo(at.x - size * 0.8 * emblemSeen, at.y);
      c.closePath();
      c.fillStyle = css(kit.headwear === 'umpire' ? shade(kit.cap, 0.25) : EMBLEM);
      c.fill();
    }
  };

  const drawFlap = (c: CanvasRenderingContext2D) => {
    if (kit.headwear !== 'helmet') return;
    const facing = seen(flapSide, 0.18, -0.3);
    if (facing < -0.2) return;
    const at = p(on(flapSide, 0.18, -0.3, capSize));
    c.beginPath();
    c.ellipse(at.x, at.y, r * (0.16 + 0.3 * Math.abs(facing)), r * 0.46, 0, 0, Math.PI * 2);
    c.fillStyle = css(shade(kit.cap, -0.06));
    c.fill();
    c.lineWidth = o.line;
    c.strokeStyle = o.outline;
    c.stroke();
  };

  const drawMask = (c: CanvasRenderingContext2D) => {
    if (kit.headwear !== 'catcher' || seen(0, 1, 0) < -0.2) return;
    const corners = [
      on(-0.72, 0.72, 0.42, 1.14),
      on(0.72, 0.72, 0.42, 1.14),
      on(0.56, 0.8, -0.72, 1.12),
      on(0, 0.85, -0.95, 1.1),
      on(-0.56, 0.8, -0.72, 1.12),
    ].map(p);
    smoothClosed(c, corners);
    c.fillStyle = css(MASK, 0.22);
    c.fill();
    c.lineWidth = Math.max(1, r * 0.12);
    c.strokeStyle = css(MASK);
    c.stroke();
    c.lineWidth = Math.max(0.8, r * 0.08);
    for (const u of [0.12, -0.28]) {
      const a = p(on(-0.7, 0.75, u, 1.14));
      const b = p(on(0.7, 0.75, u, 1.14));
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
    }
    const top = p(on(0, 0.85, 0.4, 1.15));
    const bottom = p(on(0, 0.85, -0.9, 1.12));
    c.beginPath();
    c.moveTo(top.x, top.y);
    c.lineTo(bottom.x, bottom.y);
    c.stroke();
  };

  return {
    depth: center.depth - 0.05,
    shape: (c) => {
      c.beginPath();
      headPath(c);
      if (crown.length > 2) {
        c.moveTo(crown[0]!.x, crown[0]!.y);
        for (const point of crown.slice(1)) c.lineTo(point.x, point.y);
        c.closePath();
      }
      if (brim.length > 2) {
        c.moveTo(brim[0]!.x, brim[0]!.y);
        for (const point of brim.slice(1)) c.lineTo(point.x, point.y);
        c.closePath();
      }
    },
    draw: (c) => {
      if (!detail) {
        // Far off: the skin and the cap's top half.
        c.beginPath();
        c.arc(center.x, center.y, r, 0, Math.PI * 2);
        c.fillStyle = css(kit.skin);
        c.fill();
        c.fillStyle = css(kit.cap);
        c.beginPath();
        c.arc(center.x, center.y, r * capSize, Math.PI, Math.PI * 2);
        c.fill();
        return;
      }
      for (const side of [-1, 1]) if (hasEar(side) && ear(side).seen < 0.3) drawEar(c, side);
      if (brimFar) drawBrim(c);
      // The neck.
      const pNeck = p(o.neck);
      const chin = p(on(0, 0.1, -0.85, 0.8));
      c.beginPath();
      c.moveTo(pNeck.x, pNeck.y);
      c.lineTo(chin.x, chin.y);
      c.lineCap = 'round';
      c.lineWidth = r * 0.95;
      c.strokeStyle = css(shade(kit.skin, -0.12));
      c.stroke();
      // The head: an outline round the head and the jaw together, then the skin.
      c.beginPath();
      headPath(c);
      c.lineWidth = o.line * 2;
      c.strokeStyle = o.outline;
      c.stroke();
      c.save();
      c.beginPath();
      headPath(c);
      c.clip();
      shadeRound(c, center, r, kit.skin, mixRgb(kit.skin, [120, 70, 60], 0.22));
      drawHair(c);
      drawFace(c);
      c.restore();
      drawNoseInProfile(c);
      for (const side of [-1, 1]) if (hasEar(side) && ear(side).seen >= 0.3) drawEar(c, side);
      drawShell(c);
      drawFlap(c);
      drawMask(c);
      if (!brimFar) drawBrim(c);
    },
  };
}
