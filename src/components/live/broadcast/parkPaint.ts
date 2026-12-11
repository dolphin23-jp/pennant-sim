import { hashSeed, seededRandom } from '../../../engine/random';
import type { BallparkArchetype } from '../../../data/ballparks';
import { css, mixRgb, parseColor, shade, withLight, type Rgb } from './colors';
import { BASES, MOUND, angleOf, polar, type FenceProfile, type P2 } from './fieldGeometry';
import type { StadiumShape } from './stadium';

/*
 * The park painted from above, in metres, onto canvases the WebGL layer lays on the ground:
 * the mown grass, the dirt (a full black-soil infield, cut-outs in artificial turf, or the
 * usual arc), the chalk, the bases; and the crowd, the sky and a dome's roof. Painted once
 * per park and game, nothing taken from outside.
 */

export interface GroundLook {
  archetype: BallparkArchetype;
  grass: Rgb;
  dirt: Rgb;
  fence: FenceProfile;
  stadium: StadiumShape;
  seed: string;
}

export interface WorldRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The whole ground, and the close-ups around the plate and the mound for the pitching cut. */
export const GROUND_RECT: WorldRect = { x0: -96, y0: -32, x1: 96, y1: 160 };
export const PLATE_RECT: WorldRect = { x0: -7, y0: -7, x1: 7, y1: 7 };
export const MOUND_RECT: WorldRect = { x0: -4.5, y0: 13.94, x1: 4.5, y1: 22.94 };

/** The colours of the park: grass and dirt from the park's own, lit as under the lights. */
export function groundColors(
  archetype: BallparkArchetype,
  grassColor: string,
  dirtColor: string,
): { grass: Rgb; dirt: Rgb } {
  const grass = withLight(
    parseColor(grassColor, [27, 77, 37]),
    archetype === 'dome' ? 0.33 : 0.3,
    0.45,
  );
  const rawDirt = parseColor(dirtColor, [184, 132, 78]);
  const dirt =
    archetype === 'classicTurf' ? withLight(rawDirt, 0.2, 0.12) : withLight(rawDirt, 0.46, 0.38);
  return { grass, dirt };
}

function worldTransform(ctx: CanvasRenderingContext2D, rect: WorldRect, size: number) {
  const sx = size / (rect.x1 - rect.x0);
  const sy = size / (rect.y1 - rect.y0);
  ctx.setTransform(sx, 0, 0, -sy, -rect.x0 * sx, rect.y1 * sy);
  return sx;
}

const circle = (ctx: CanvasRenderingContext2D, center: P2, radius: number) => {
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
};

/** The infield dirt for each kind of park. */
function paintInfield(ctx: CanvasRenderingContext2D, look: GroundLook) {
  const dirt = css(look.dirt);
  ctx.fillStyle = dirt;
  if (look.archetype === 'dome') {
    // Artificial turf: dirt only where the bags, the plate and the mound are.
    for (const base of BASES.slice(1)) {
      circle(ctx, base, 2.7);
      ctx.fill();
    }
  } else {
    // The arc of dirt, 29 m from the pitcher's plate, out to just past the foul lines.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, -3);
    const wedge = 50;
    for (let angle = -wedge; angle <= wedge; angle += 1) {
      const point = polar(angle, 80);
      ctx.lineTo(point.x, point.y);
    }
    ctx.closePath();
    ctx.clip();
    circle(ctx, MOUND, 29);
    ctx.fill();
    ctx.restore();
    if (look.archetype === 'classicTurf') {
      // An all-dirt infield: the foul ground beside the lines and behind the plate is dirt
      // too, out to where the outfield grass begins.
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let angle = 45; angle <= 315; angle += 2) {
        const reach = angle <= 135 || angle >= 225 ? 44 : 40;
        const point = polar(angle, reach);
        ctx.lineTo(point.x, point.y);
      }
      ctx.closePath();
      ctx.fill();
    }
    if (look.archetype !== 'classicTurf') {
      // The grass inside the diamond, its corners rounded off by the bags' dirt.
      ctx.fillStyle = css(look.grass);
      const center = { x: 0, y: BASES[2].y / 2 };
      const scale = 0.84;
      ctx.beginPath();
      BASES.forEach((base, index) => {
        const point = {
          x: center.x + (base.x - center.x) * scale,
          y: center.y + (base.y - center.y) * scale,
        };
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = dirt;
      for (const base of [BASES[1], BASES[3]]) {
        circle(ctx, base, 3.2);
        ctx.fill();
      }
    }
  }
  // The plate's circle and the mound.
  ctx.fillStyle = dirt;
  circle(ctx, { x: 0, y: 0.4 }, look.archetype === 'dome' ? 4.2 : 4);
  ctx.fill();
  circle(ctx, MOUND, 2.74);
  ctx.fill();
  if (look.archetype !== 'classicTurf') {
    // The dirt lanes from the plate to first and third along the lines, on grass parks.
    ctx.strokeStyle = dirt;
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    for (const base of [BASES[1], BASES[3]]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(base.x, base.y);
      ctx.stroke();
    }
  }
}

/** The mown stripes: a diamond check aligned with the foul lines in the outfield. */
function paintMowing(ctx: CanvasRenderingContext2D, look: GroundLook) {
  ctx.save();
  ctx.rotate(Math.PI / 4);
  const cell = look.archetype === 'dome' ? 7 : 6;
  const light = css(shade(look.grass, 0.055));
  const dark = css(shade(look.grass, -0.035));
  for (let u = -200; u < 200; u += cell)
    for (let v = -200; v < 200; v += cell) {
      const index = Math.round(u / cell) + Math.round(v / cell);
      ctx.fillStyle = index % 2 === 0 ? light : dark;
      ctx.fillRect(u, v, cell, cell);
    }
  ctx.restore();
}

/** The warning track: a band of dirt inside the outfield fence. */
function paintTrack(ctx: CanvasRenderingContext2D, look: GroundLook) {
  const track = look.archetype === 'classicTurf' ? shade(look.dirt, 0.16) : shade(look.dirt, -0.1);
  ctx.fillStyle = css(track);
  ctx.beginPath();
  for (let angle = -47; angle <= 47; angle += 1) {
    const point = polar(angle, look.fence.at(angle) + 6);
    if (angle === -47) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  }
  for (let angle = 47; angle >= -47; angle -= 1) {
    const point = polar(angle, look.fence.at(angle) - 4.6);
    ctx.lineTo(point.x, point.y);
  }
  ctx.closePath();
  ctx.fill();
}

function paintChalk(ctx: CanvasRenderingContext2D, look: GroundLook, pixel: number) {
  const width = Math.max(0.11, 1.6 / pixel);
  ctx.strokeStyle = 'rgb(246 246 240 / 92%)';
  ctx.fillStyle = 'rgb(250 250 246)';
  ctx.lineWidth = width;
  ctx.lineCap = 'butt';
  // Foul lines to the poles and up the wall.
  for (const angle of [-45, 45]) {
    const pole = polar(angle, look.fence.at(angle) + 1);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(pole.x, pole.y);
    ctx.stroke();
  }
  // The batter's boxes and the catcher's box.
  for (const side of [-1, 1]) {
    ctx.strokeRect(side * 0.42 + (side < 0 ? -1.22 : 0), -0.9, 1.22, 1.83);
  }
  ctx.beginPath();
  ctx.moveTo(-0.55, -0.9);
  ctx.lineTo(-0.55, -2.9);
  ctx.lineTo(0.55, -2.9);
  ctx.lineTo(0.55, -0.9);
  ctx.stroke();
  // The coach's boxes.
  for (const side of [-1, 1]) {
    const corner = { x: side * 25.5, y: 9 };
    ctx.beginPath();
    ctx.moveTo(corner.x, corner.y);
    ctx.lineTo(corner.x + side * 1.5, corner.y + 1.5);
    ctx.lineTo(corner.x + side * 1.5 + 4.4, corner.y + 1.5 - 4.4 + 4.4);
    ctx.stroke();
  }
  // The running lane up the first-base line.
  ctx.beginPath();
  const laneStart = polar(45, 13.7);
  const laneEnd = polar(45, 27.4);
  const offset = { x: 0.64, y: -0.64 };
  ctx.moveTo(laneStart.x + offset.x, laneStart.y + offset.y);
  ctx.lineTo(laneEnd.x + offset.x, laneEnd.y + offset.y);
  ctx.stroke();
  // Home plate: a pentagon, point toward the catcher.
  ctx.beginPath();
  ctx.moveTo(0, -0.22);
  ctx.lineTo(0.22, 0);
  ctx.lineTo(0.22, 0.22);
  ctx.lineTo(-0.22, 0.22);
  ctx.lineTo(-0.22, 0);
  ctx.closePath();
  ctx.fill();
  // The bags.
  for (const base of BASES.slice(1)) {
    ctx.save();
    ctx.translate(base.x, base.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-0.19, -0.19, 0.38, 0.38);
    ctx.restore();
  }
  // The pitcher's plate.
  ctx.fillRect(-0.3, MOUND.y - 0.08, 0.6, 0.16);
  // On-deck circles.
  ctx.lineWidth = width * 0.8;
  for (const side of [-1, 1]) {
    circle(ctx, { x: side * 11, y: -7 }, 0.76);
    ctx.stroke();
  }
}

/** Grain: blades in the grass, stones and scuffs in the dirt; heavier wear round the bags. */
function paintGrain(
  ctx: CanvasRenderingContext2D,
  rect: WorldRect,
  size: number,
  look: GroundLook,
  count: number,
) {
  const random = seededRandom(hashSeed(`${look.seed}:grain:${rect.x0}`));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (let index = 0; index < count; index++) {
    const x = random() * size;
    const y = random() * size;
    const tone = random();
    ctx.fillStyle = tone < 0.5 ? 'rgb(0 0 0 / 7%)' : 'rgb(255 255 255 / 5%)';
    ctx.fillRect(x, y, 1 + random() * 1.6, 1 + random() * 1.6);
  }
  // Wear in the dirt where the play happens.
  worldTransform(ctx, rect, size);
  const wear = (center: P2, radius: number, marks: number) => {
    for (let index = 0; index < marks; index++) {
      const angle = random() * Math.PI * 2;
      const distanceFrom = Math.sqrt(random()) * radius;
      ctx.fillStyle = random() < 0.6 ? 'rgb(0 0 0 / 12%)' : 'rgb(255 240 220 / 9%)';
      ctx.beginPath();
      ctx.ellipse(
        center.x + Math.cos(angle) * distanceFrom,
        center.y + Math.sin(angle) * distanceFrom,
        0.12 + random() * 0.2,
        0.05 + random() * 0.08,
        random() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  };
  for (const base of BASES) wear(base, 2.2, 90);
  wear({ x: -0.95, y: 0.25 }, 0.8, 60);
  wear({ x: 0.95, y: 0.25 }, 0.8, 60);
  wear({ x: 0, y: MOUND.y - 0.6 }, 1.2, 90);
}

/** Paint the ground (or a close-up of it) onto a square canvas. */
export function paintGround(
  ctx: CanvasRenderingContext2D,
  size: number,
  rect: WorldRect,
  look: GroundLook,
) {
  const pixel = worldTransform(ctx, rect, size);
  ctx.fillStyle = css(look.grass);
  ctx.fillRect(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
  paintMowing(ctx, look);
  paintTrack(ctx, look);
  paintInfield(ctx, look);
  // A raked ring of lighter dirt round the plate and the mound's slope.
  ctx.fillStyle = css(shade(look.dirt, 0.06));
  circle(ctx, MOUND, 1.4);
  ctx.fill();
  paintChalk(ctx, look, pixel);
  paintGrain(ctx, rect, size, look, Math.round(size * size * 0.035));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// --- The stands, the sky and the roof ---------------------------------------------------

/** A tile of crowd: rows of seats and fans, many in the club's colour when `accent` is given. */
export function paintCrowd(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  accent: Rgb | null,
  seed: string,
) {
  const random = seededRandom(hashSeed(`crowd:${seed}`));
  const seat = accent ? shade(accent, -0.55) : [34, 38, 46];
  ctx.fillStyle = css(seat as Rgb);
  ctx.fillRect(0, 0, width, height);
  const rows = 16;
  const rowHeight = height / rows;
  const neutral: Rgb[] = [
    [228, 226, 218],
    [40, 42, 50],
    [120, 128, 140],
    [196, 170, 140],
    [70, 90, 130],
    [150, 60, 60],
    [210, 200, 120],
  ];
  for (let row = 0; row < rows; row++) {
    const y = row * rowHeight;
    ctx.fillStyle = 'rgb(0 0 0 / 28%)';
    ctx.fillRect(0, y + rowHeight * 0.82, width, rowHeight * 0.18);
    let x = random() * 6;
    while (x < width) {
      const step = rowHeight * (0.42 + random() * 0.2);
      if (random() < 0.9) {
        const shirt =
          accent && random() < 0.68
            ? shade(accent, (random() - 0.5) * 0.35)
            : neutral[Math.floor(random() * neutral.length)]!;
        const lift = random() * rowHeight * 0.12;
        ctx.fillStyle = css(shirt);
        ctx.fillRect(x, y + rowHeight * 0.38 - lift, step * 0.82, rowHeight * 0.46);
        ctx.fillStyle = css(mixRgb([60, 44, 36], [230, 196, 170], random()));
        ctx.beginPath();
        ctx.arc(x + step * 0.41, y + rowHeight * 0.26 - lift, rowHeight * 0.16, 0, Math.PI * 2);
        ctx.fill();
        // Now and then a towel or a flag held up.
        if (accent && random() < 0.05) {
          ctx.fillStyle = css(shade(accent, 0.2));
          ctx.fillRect(x - step * 0.2, y - rowHeight * 0.1 - lift, step * 1.2, rowHeight * 0.3);
        }
      }
      x += step;
    }
  }
}

export type SkyLight = 'day' | 'dusk' | 'night' | 'indoor';

/** The sky round the park: a gradient with clouds or stars and a far skyline at the bottom. */
export function paintSky(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  light: SkyLight,
  seed: string,
) {
  const random = seededRandom(hashSeed(`sky:${seed}`));
  const stops: Record<SkyLight, [string, string, string]> = {
    day: ['rgb(74 140 214)', 'rgb(150 196 232)', 'rgb(214 228 236)'],
    dusk: ['rgb(46 56 120)', 'rgb(196 110 110)', 'rgb(246 178 110)'],
    night: ['rgb(6 10 26)', 'rgb(16 24 52)', 'rgb(38 46 74)'],
    indoor: ['rgb(20 22 28)', 'rgb(30 32 40)', 'rgb(44 46 54)'],
  };
  const [top, middle, bottom] = stops[light];
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, top);
  gradient.addColorStop(0.62, middle);
  gradient.addColorStop(1, bottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  if (light === 'night') {
    for (let index = 0; index < 260; index++) {
      ctx.fillStyle = `rgb(255 255 255 / ${Math.round(20 + random() * 60)}%)`;
      ctx.fillRect(random() * width, random() * height * 0.6, 1.2, 1.2);
    }
  } else if (light !== 'indoor') {
    // Soft clouds.
    for (let index = 0; index < 26; index++) {
      const x = random() * width;
      const y = height * (0.12 + random() * 0.45);
      const w = 60 + random() * 160;
      const cloud = ctx.createRadialGradient(x, y, 0, x, y, w);
      const tint = light === 'dusk' ? '255 196 170' : '255 255 255';
      cloud.addColorStop(0, `rgb(${tint} / 34%)`);
      cloud.addColorStop(1, `rgb(${tint} / 0%)`);
      ctx.fillStyle = cloud;
      ctx.beginPath();
      ctx.ellipse(x, y, w, w * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // A far skyline along the bottom.
  const base = height * 0.97;
  ctx.fillStyle =
    light === 'day' ? 'rgb(162 182 200)' : light === 'dusk' ? 'rgb(70 60 86)' : 'rgb(12 14 24)';
  let x = 0;
  while (x < width) {
    const w = 8 + random() * 26;
    const h = 6 + random() * random() * 46;
    ctx.fillRect(x, base - h, w, h + height);
    if (light !== 'day')
      for (let window = 0; window < h / 4; window++)
        if (random() < 0.35) {
          ctx.fillStyle = 'rgb(255 214 150 / 55%)';
          ctx.fillRect(x + random() * (w - 2), base - random() * h, 1.4, 1.4);
          ctx.fillStyle = light === 'dusk' ? 'rgb(70 60 86)' : 'rgb(12 14 24)';
        }
    x += w + random() * 4;
  }
}

/** A dome's membrane roof: panels between ribs, rings of lights. */
export function paintRoof(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  glass: boolean,
) {
  const base = glass ? 'rgb(150 176 196)' : 'rgb(214 216 222)';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);
  const shadeBand = ctx.createLinearGradient(0, 0, 0, height);
  shadeBand.addColorStop(0, 'rgb(0 0 0 / 0%)');
  shadeBand.addColorStop(1, 'rgb(0 0 0 / 38%)');
  ctx.fillStyle = shadeBand;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = glass ? 'rgb(40 60 80 / 60%)' : 'rgb(120 124 134 / 80%)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= width; x += width / 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += height / 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  // A ring of lamps.
  for (let x = width / 48; x < width; x += width / 24) {
    const y = height * 0.72;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 10);
    glow.addColorStop(0, 'rgb(255 250 230 / 95%)');
    glow.addColorStop(1, 'rgb(255 250 230 / 0%)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 10, y - 10, 20, 20);
  }
}

/** The outfield wall's padding: panels of the park's colour, a yellow line along the top. */
export function paintWall(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  color: Rgb,
) {
  ctx.fillStyle = css(color);
  ctx.fillRect(0, 0, width, height);
  for (let x = 0; x < width; x += width / 8) {
    ctx.fillStyle = 'rgb(0 0 0 / 16%)';
    ctx.fillRect(x, 0, 1.5, height);
    ctx.fillStyle = 'rgb(255 255 255 / 6%)';
    ctx.fillRect(x + 1.5, 0, width / 16, height);
  }
  ctx.fillStyle = 'rgb(255 214 64)';
  ctx.fillRect(0, 0, width, height * 0.06);
  const fade = ctx.createLinearGradient(0, 0, 0, height);
  fade.addColorStop(0.6, 'rgb(0 0 0 / 0%)');
  fade.addColorStop(1, 'rgb(0 0 0 / 30%)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, height);
}

/** The low walls along the foul ground and the backstop: padded panels, tinted per park by
 * the vertex colour. */
export function paintPadding(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = 'rgb(236 236 236)';
  ctx.fillRect(0, 0, width, height);
  for (let x = 0; x < width; x += width / 4) {
    ctx.fillStyle = 'rgb(0 0 0 / 22%)';
    ctx.fillRect(x, 0, 2, height);
    const sheen = ctx.createLinearGradient(x, 0, x + width / 4, 0);
    sheen.addColorStop(0, 'rgb(255 255 255 / 10%)');
    sheen.addColorStop(1, 'rgb(0 0 0 / 8%)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x + 2, 0, width / 4 - 2, height);
  }
  ctx.fillStyle = 'rgb(255 255 255)';
  ctx.fillRect(0, 0, width, height * 0.08);
  const fade = ctx.createLinearGradient(0, 0, 0, height);
  fade.addColorStop(0.5, 'rgb(0 0 0 / 0%)');
  fade.addColorStop(1, 'rgb(0 0 0 / 35%)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, height);
}

/** The backstop's net: thin dark mesh, mostly see-through. */
export function paintNet(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'rgb(20 22 26 / 10%)';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgb(16 18 22 / 34%)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += width / 16) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += height / 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  // The cable along the top.
  ctx.fillStyle = 'rgb(16 18 22 / 70%)';
  ctx.fillRect(0, 0, width, 2);
}

/** Which way is outward from the field at a point of the wall. */
export const outwardAngle = (point: P2) => angleOf(point);
