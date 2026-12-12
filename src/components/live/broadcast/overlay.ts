import { project, type CameraBasis } from './camera';
import { css, mixRgb, type Rgb } from './colors';
import type { BattedBall } from './battedBall';
import type { Composition } from './director';
import { BURST_LIFE, burstsFor } from './fireworks';
import {
  bodyOf,
  drawContactShadow,
  drawFigure,
  drawShadow,
  type Kit,
  type Skeleton,
} from './figures';
import type { P3 } from './fieldGeometry';
import { SCENE_LIGHT, type ParkSetup } from './parkScene';

/*
 * The broadcast's picture above the park: the players' shadows, the players far to near,
 * the ball and its streak, and the broadcast's own effects (the impact at contact, the
 * fireworks after a home run, the replay's wipe and its tag).
 */

/** Sunlight, or the main lights at night, coming from behind the plate. */
const LIGHTS: Record<ParkSetup['sky'], P3> = {
  day: unit({ x: -0.42, y: 0.52, z: -0.74 }),
  dusk: unit({ x: -0.7, y: 0.45, z: -0.4 }),
  night: unit({ x: 0.2, y: 0.5, z: -0.84 }),
  indoor: unit({ x: 0.1, y: 0.3, z: -0.95 }),
};

function unit(p: P3): P3 {
  const size = Math.hypot(p.x, p.y, p.z) || 1;
  return { x: p.x / size, y: p.y / size, z: p.z / size };
}

const tint = (color: Rgb, light: readonly [number, number, number]): Rgb => [
  Math.min(255, color[0] * light[0]),
  Math.min(255, color[1] * light[1]),
  Math.min(255, color[2] * light[2]),
];

function tintKit(kit: Kit, light: readonly [number, number, number]): Kit {
  return {
    ...kit,
    jersey: tint(kit.jersey, light),
    trim: tint(kit.trim, light),
    pants: tint(kit.pants, light),
    socks: tint(kit.socks, light),
    cap: tint(kit.cap, light),
    skin: tint(kit.skin, light),
    gear: kit.gear ? tint(kit.gear, light) : null,
  };
}

interface Drawn {
  figure: Composition['figures'][number];
  skeleton: Skeleton;
  depth: number;
}

/** How much nearer the camera (metres) a player must be than the ball to hide it. */
const BALL_CLEARANCE = 0.45;

/** Draw the overlay: shadows, the figures far to near, the ball and its trail (among the
 * figures, at its own depth). */
export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  shadowCtx: CanvasRenderingContext2D,
  basis: CameraBasis,
  composition: Composition,
  setup: ParkSetup,
  trail: Array<{ x: number; y: number }>,
) {
  const { width, height } = basis;
  ctx.clearRect(0, 0, width, height);
  const focusDistance = Math.hypot(
    composition.camera.target.x - basis.position.x,
    composition.camera.target.y - basis.position.y,
    composition.camera.target.z - basis.position.z,
  );
  const pxPerMetre = basis.focal / Math.max(1, focusDistance);
  // Far off, the players are drawn a little larger than life so they read.
  const grow = pxPerMetre >= 22 ? 1 : pxPerMetre <= 6 ? 1.5 : 1 + (0.5 * (22 - pxPerMetre)) / 16;
  const light = LIGHTS[setup.sky];
  const lighting = SCENE_LIGHT[setup.sky].light;

  // Night: the lamps of the towers glow.
  if (setup.sky === 'night' || setup.sky === 'dusk') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const lamp of setup.shape.towers) {
      const p = project(basis, lamp);
      if (p.depth <= 1 || p.x < -200 || p.x > width + 200 || p.y < -200 || p.y > height + 200)
        continue;
      const radius = Math.max(6, 9 * p.scale);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
      const strength = setup.sky === 'night' ? 0.55 : 0.32;
      glow.addColorStop(0, `rgb(255 248 220 / ${strength})`);
      glow.addColorStop(1, 'rgb(255 248 220 / 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    }
    ctx.restore();
  }

  const drawn: Drawn[] = [];
  for (const entry of composition.figures) {
    if (entry.figure.alpha <= 0.01) continue;
    const skeleton = bodyOf(entry.figure, grow);
    const depth = project(basis, { x: entry.figure.at.x, y: entry.figure.at.y, z: 1 }).depth;
    if (depth <= 1) continue;
    drawn.push({ figure: entry, skeleton, depth });
  }

  // Shadows: drawn solid on their own layer, laid down see-through (so overlaps don't
  // darken), with the patch of contact under each figure.
  shadowCtx.clearRect(0, 0, width, height);
  shadowCtx.fillStyle = 'black';
  for (const { skeleton } of drawn) drawShadow(shadowCtx, basis, skeleton, light);
  ctx.globalAlpha = setup.sky === 'indoor' ? 0.2 : setup.sky === 'night' ? 0.24 : 0.3;
  ctx.drawImage(shadowCtx.canvas, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgb(0 0 0 / 22%)';
  for (const { figure } of drawn) drawContactShadow(ctx, basis, figure.figure.at);

  // The ball's shadow on the ground, smaller and fainter the higher it is.
  const ball = composition.ball;
  if (ball.visible && !ball.holder) {
    const ground = project(basis, { x: ball.at.x, y: ball.at.y, z: 0.01 });
    if (ground.depth > 1) {
      const radius =
        Math.max(1.2, 0.06 * grow * ground.scale) * (1 + Math.min(1.5, ball.at.z / 12));
      ctx.fillStyle = `rgb(0 0 0 / ${Math.max(0.12, 0.42 - ball.at.z / 40)})`;
      ctx.beginPath();
      ctx.ellipse(ground.x, ground.y, radius, radius * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The dropped bat.
  if (composition.bat) {
    const knob = project(basis, composition.bat.knob);
    const tip = project(basis, composition.bat.tip);
    if (knob.depth > 1 && tip.depth > 1) {
      ctx.strokeStyle = css([196, 160, 108]);
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, 0.05 * grow * knob.scale);
      ctx.beginPath();
      ctx.moveTo(knob.x, knob.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
    }
  }

  // A fast swing leaves a smear behind the bat.
  for (const { figure } of drawn) {
    const smear = figure.figure.smear;
    if (!smear?.length) continue;
    const bats = [...smear, figure.figure.pose]
      .map((pose) => bodyOf({ ...figure.figure, pose }, grow).bat)
      .filter((bat): bat is NonNullable<typeof bat> => bat !== null)
      .map((bat) => ({ knob: project(basis, bat.knob), tip: project(basis, bat.tip) }));
    if (bats.length < 2) continue;
    const wedge = [...bats.map((bat) => bat.tip), ...[...bats].reverse().map((bat) => bat.knob)];
    const last = bats.at(-1)!;
    const first = bats[0]!;
    const sweep = ctx.createLinearGradient(first.tip.x, first.tip.y, last.tip.x, last.tip.y);
    sweep.addColorStop(0, 'rgb(255 255 255 / 0)');
    sweep.addColorStop(1, 'rgb(255 255 255 / 42%)');
    ctx.fillStyle = sweep;
    ctx.beginPath();
    wedge.forEach((point, index) =>
      index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y),
    );
    ctx.closePath();
    ctx.fill();
  }

  drawn.sort((a, b) => b.depth - a.depth);
  const outline = Math.max(0.55, Math.min(2.2, pxPerMetre * grow * 0.018));
  const drawOne = ({ figure, skeleton }: (typeof drawn)[number]) =>
    drawFigure(ctx, basis, skeleton, tintKit(figure.kit, lighting), {
      outline,
      alpha: figure.figure.alpha,
      light,
      grow,
    });
  // A player nearer the camera than the ball hides it (the ball goes behind the runner at
  // the bag, the fielder in front of the throw); the one holding it never does.
  const ballDepth = ball.visible ? project(basis, ball.at).depth : Number.NEGATIVE_INFINITY;
  const inFront = (entry: (typeof drawn)[number]) =>
    entry.figure.figure.id !== ball.holder && entry.depth < ballDepth - BALL_CLEARANCE;
  for (const entry of drawn) if (!inFront(entry)) drawOne(entry);

  // The ball, with a streak behind it when it is moving fast.
  if (ball.visible) {
    const p = project(basis, ball.at);
    if (p.depth > 1) {
      const radius = Math.max(1.9, 0.037 * grow * 1.3 * p.scale);
      if (ball.speed > 12 && trail.length > 1) {
        ctx.lineCap = 'round';
        for (let index = 1; index < trail.length; index++) {
          const a = trail[index - 1]!;
          const b = trail[index]!;
          ctx.strokeStyle = `rgb(255 255 255 / ${(0.4 * index) / trail.length})`;
          ctx.lineWidth = radius * 1.6 * (index / trail.length);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgb(252 252 248)';
      ctx.fill();
      ctx.lineWidth = Math.max(0.5, radius * 0.22);
      ctx.strokeStyle = 'rgb(40 40 40 / 55%)';
      ctx.stroke();
      if (radius > 5) {
        // The red seams.
        ctx.strokeStyle = 'rgb(200 40 40 / 80%)';
        ctx.lineWidth = Math.max(0.6, radius * 0.12);
        ctx.beginPath();
        ctx.arc(p.x - radius * 0.9, p.y, radius * 0.7, -0.9, 0.9);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x + radius * 0.9, p.y, radius * 0.7, Math.PI - 0.9, Math.PI + 0.9);
        ctx.stroke();
      }
      trail.push({ x: p.x, y: p.y });
      if (trail.length > 7) trail.shift();
    }
  } else trail.length = 0;
  for (const entry of drawn) if (inFront(entry)) drawOne(entry);

  if (composition.impact) drawImpact(ctx, basis, composition.impact, pxPerMetre);
  if (composition.fireworks) drawFireworks(ctx, basis, composition.fireworks);

  if (composition.dip > 0) {
    ctx.fillStyle = `rgb(0 0 0 / ${composition.dip * 0.55})`;
    ctx.fillRect(0, 0, width, height);
  }
  if (composition.replay) drawReplay(ctx, width, height, composition.replay);
  // Over the replay's darkened edges, but gone while a wipe goes across.
  if (composition.stats && (composition.replay?.wipe ?? null) === null)
    drawStats(ctx, width, height, composition.stats);
}

const NUMBER_FONT = `'Big Shoulders Display', 'Zen Kaku Gothic New', system-ui, sans-serif`;
const LABEL_FONT = `'Zen Kaku Gothic New', system-ui, sans-serif`;

/** The batted ball's numbers as rows of label and value (a ball on the ground has two). */
export function statRows(ball: BattedBall): Array<{ label: string; value: string; unit: string }> {
  const rows = [
    { label: '打球速度', value: Math.round(ball.exitKmh).toString(), unit: 'km/h' },
    { label: '打球角度', value: Math.round(ball.launch).toString(), unit: '°' },
  ];
  if (ball.carry !== null)
    rows.push({ label: '飛距離', value: Math.round(ball.carry).toString(), unit: 'm' });
  if (ball.hang !== null && ball.kind !== 'liner')
    rows.push({ label: '滞空時間', value: ball.hang.toFixed(1), unit: '秒' });
  return rows;
}

/** The panel of the batted ball's numbers, low on the left, sliding in as it fades up. */
function drawStats(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stats: NonNullable<Composition['stats']>,
) {
  const rows = statRows(stats.ball);
  const size = Math.max(9, Math.min(stats.big ? 21 : 17, height * (stats.big ? 0.042 : 0.034)));
  const rowHeight = size * 1.5;
  const header = size * 1.25;
  const panelWidth = size * 9.6;
  const panelHeight = header + rows.length * rowHeight + size * 0.45;
  const x = size * 0.8 - (1 - stats.alpha) * size * 1.5;
  const y = height - size * 0.8 - panelHeight;
  if (y < 0 || panelWidth > width * 0.6) return;
  const gold: Rgb = [255, 206, 92];
  ctx.save();
  ctx.globalAlpha = stats.alpha;
  ctx.fillStyle = 'rgb(10 14 26 / 84%)';
  ctx.fillRect(x, y, panelWidth, panelHeight);
  ctx.fillStyle = css(gold);
  ctx.fillRect(x, y, size * 0.22, panelHeight);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 ${(size * 0.7).toFixed(1)}px ${LABEL_FONT}`;
  ctx.fillStyle = css(gold);
  ctx.fillText('打球データ', x + size * 0.7, y + header * 0.6);
  rows.forEach((row, index) => {
    const middle = y + header + rowHeight * (index + 0.5);
    ctx.font = `500 ${(size * 0.72).toFixed(1)}px ${LABEL_FONT}`;
    ctx.fillStyle = 'rgb(214 222 238)';
    ctx.textAlign = 'left';
    ctx.fillText(row.label, x + size * 0.7, middle);
    const right = x + panelWidth - size * 0.6;
    ctx.font = `600 ${(size * 0.66).toFixed(1)}px ${LABEL_FONT}`;
    ctx.textAlign = 'right';
    const unitWidth = ctx.measureText(row.unit).width;
    ctx.fillText(row.unit, right, middle + size * 0.08);
    ctx.font = `900 ${(size * 1.08).toFixed(1)}px ${NUMBER_FONT}`;
    ctx.fillStyle = 'rgb(255 255 255)';
    ctx.fillText(row.value, right - unitWidth - size * 0.22, middle);
  });
  ctx.restore();
}

/** The flash off the bat: a white star that shrinks away. */
function drawImpact(
  ctx: CanvasRenderingContext2D,
  basis: CameraBasis,
  impact: NonNullable<Composition['impact']>,
  pxPerMetre: number,
) {
  const at = project(basis, impact.at);
  if (at.depth <= 1) return;
  const reach =
    Math.max(12, Math.min(70, 0.55 * Math.max(pxPerMetre, at.scale))) *
    (0.6 + 0.4 * impact.strength);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, reach);
  glow.addColorStop(0, `rgb(255 255 240 / ${0.9 * impact.strength})`);
  glow.addColorStop(0.35, `rgb(255 226 150 / ${0.45 * impact.strength})`);
  glow.addColorStop(1, 'rgb(255 200 120 / 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(at.x - reach, at.y - reach, reach * 2, reach * 2);
  ctx.strokeStyle = `rgb(255 255 255 / ${impact.strength})`;
  ctx.lineCap = 'round';
  for (let k = 0; k < 10; k++) {
    const angle = (k / 10) * Math.PI * 2 + 0.2;
    const long = k % 2 === 0 ? 1 : 0.6;
    ctx.lineWidth = Math.max(1, reach * 0.05);
    ctx.beginPath();
    ctx.moveTo(at.x + Math.cos(angle) * reach * 0.25, at.y + Math.sin(angle) * reach * 0.25);
    ctx.lineTo(at.x + Math.cos(angle) * reach * long, at.y + Math.sin(angle) * reach * long);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFireworks(
  ctx: CanvasRenderingContext2D,
  basis: CameraBasis,
  fireworks: NonNullable<Composition['fireworks']>,
) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const burst of burstsFor(fireworks)) {
    const since = fireworks.time - burst.launch;
    if (since < -0.6 || since > BURST_LIFE) continue;
    if (since < 0) {
      // The shell going up.
      const rise = 1 + since / 0.6;
      const head = project(basis, { ...burst.center, z: burst.center.z - (1 - rise) * 22 });
      const tail = project(basis, { ...burst.center, z: burst.center.z - (1 - rise) * 22 - 4 });
      if (head.depth <= 1) continue;
      ctx.strokeStyle = 'rgb(255 236 190 / 60%)';
      ctx.lineWidth = Math.max(1, 0.15 * head.scale);
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(head.x, head.y);
      ctx.stroke();
      continue;
    }
    const center = project(basis, burst.center);
    if (center.depth <= 1) continue;
    const fade = Math.pow(1 - since / BURST_LIFE, 1.6);
    if (since < 0.3) {
      const radius = Math.max(8, 9 * center.scale);
      const glow = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius);
      glow.addColorStop(0, `rgb(255 250 230 / ${0.7 * (1 - since / 0.3)})`);
      glow.addColorStop(1, 'rgb(255 250 230 / 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(center.x - radius, center.y - radius, radius * 2, radius * 2);
    }
    const spread = (1 - Math.exp(-1.8 * since)) / 1.8;
    const drop = 1.6 * since * since;
    const color = css(burst.color, fade);
    const trail = css(burst.color, fade * 0.35);
    for (const spark of burst.sparks) {
      const reach = spark.speed * spread;
      const point = {
        x: burst.center.x + spark.x * reach,
        y: burst.center.y + spark.y * reach,
        z: burst.center.z + spark.z * reach - drop,
      };
      const back = spark.speed * Math.max(0, spread - 0.12);
      const behind = {
        x: burst.center.x + spark.x * back,
        y: burst.center.y + spark.y * back,
        z: burst.center.z + spark.z * back - drop * 0.8,
      };
      const p = project(basis, point);
      if (p.depth <= 1) continue;
      const q = project(basis, behind);
      ctx.strokeStyle = trail;
      ctx.lineWidth = Math.max(0.8, 0.18 * p.scale);
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.3, Math.min(4.5, 0.4 * p.scale)), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** The replay's wipe (a slanted band in the batting side's colour) and its tag. */
function drawReplay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  replay: NonNullable<Composition['replay']>,
) {
  const deep = mixRgb(replay.color, [12, 16, 28], 0.55);
  const gold: Rgb = [255, 206, 92];
  if (replay.tag) {
    // Darker edges while the replay runs.
    const edge = ctx.createRadialGradient(
      width / 2,
      height / 2,
      height * 0.35,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.75,
    );
    edge.addColorStop(0, 'rgb(0 0 0 / 0)');
    edge.addColorStop(1, 'rgb(0 0 0 / 35%)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, width, height);
    const size = Math.max(11, Math.min(26, height * 0.05));
    ctx.font = `italic 900 ${size.toFixed(1)}px system-ui, sans-serif`;
    const label = 'REPLAY';
    const textWidth = ctx.measureText(label).width;
    const boxWidth = textWidth + size * 1.6;
    // Top right: the stage's chips (a cycle in the making and the like) sit top left.
    const x = width - size * 0.8 - boxWidth;
    const y = size * 0.8;
    const boxHeight = size * 1.6;
    ctx.fillStyle = css(deep, 0.88);
    ctx.beginPath();
    ctx.moveTo(x + size * 0.35, y);
    ctx.lineTo(x + boxWidth, y);
    ctx.lineTo(x + boxWidth - size * 0.35, y + boxHeight);
    ctx.lineTo(x, y + boxHeight);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = css(gold);
    ctx.fillRect(x + size * 0.1, y + boxHeight - size * 0.16, boxWidth - size * 0.4, size * 0.16);
    ctx.fillStyle = 'rgb(255 255 255)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + size * 0.75, y + boxHeight / 2);
  }
  if (replay.wipe === null) return;
  const center = (-0.7 + 2.4 * replay.wipe) * width;
  const half = 0.65 * width;
  const lean = 0.15 * width;
  const band = (from: number, to: number) => {
    ctx.beginPath();
    ctx.moveTo(from + lean, 0);
    ctx.lineTo(to + lean, 0);
    ctx.lineTo(to - lean, height);
    ctx.lineTo(from - lean, height);
    ctx.closePath();
  };
  band(center - half, center + half);
  ctx.fillStyle = css(deep);
  ctx.fill();
  const stripe = Math.max(4, width * 0.012);
  ctx.fillStyle = css(gold);
  band(center - half, center - half + stripe);
  ctx.fill();
  band(center + half - stripe, center + half);
  ctx.fill();
  ctx.fillStyle = css(replay.color, 0.5);
  band(center - half + stripe * 3, center - half + stripe * 6);
  ctx.fill();
  const size = Math.max(22, Math.min(72, height * 0.16));
  ctx.font = `italic 900 ${size.toFixed(1)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgb(255 255 255)';
  ctx.fillText('REPLAY', center, height / 2);
}
