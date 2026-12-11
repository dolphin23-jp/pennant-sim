import { useEffect, useRef } from 'react';

import type { LiveFrame } from '../liveTimeline';
import type { ReplayAtBat } from '../pitchReplay';
import { cameraBasis, project, type CameraBasis } from './camera';
import { css, type Rgb } from './colors';
import { BroadcastDirector, momentFor, type Composition, type StageClock } from './director';
import {
  buildSkeleton,
  drawContactShadow,
  drawFigure,
  drawShadow,
  type Kit,
  type Skeleton,
} from './figures';
import type { P3 } from './fieldGeometry';
import { SCENE_LIGHT, createParkScene, type ParkScene, type ParkSetup } from './parkScene';

/*
 * The animated broadcast: the park drawn in WebGL, the players, the ball and their shadows
 * on a canvas above it through the same camera. It runs on the replay's stage (which pitch,
 * which play) and its own clock between the replay's ticks, at the replay's speed, and
 * stops when the replay is paused.
 */

export interface BroadcastStageProps {
  setup: ParkSetup;
  director: BroadcastDirector;
  stage: { frame: number; pitch: number; resolved: boolean };
  frame: LiveFrame | undefined;
  atBat: ReplayAtBat | null;
  /** The replay's wait at this stage before it moves on (ms at 1×). */
  delayMs: number;
  speed: number;
  running: boolean;
  /** WebGL could not start: the viewer goes back to the drawn field. */
  onUnavailable(): void;
}

const MAX_PIXELS = 2_600_000;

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

/** Draw the overlay: shadows, the figures far to near, the ball and its trail. */
function drawOverlay(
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
    const skeleton = buildSkeleton(entry.figure.pose, entry.figure.at, entry.figure.facing, grow);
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
      .map((pose) => buildSkeleton(pose, figure.figure.at, figure.figure.facing, grow).bat)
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
  for (const { figure, skeleton } of drawn)
    drawFigure(ctx, basis, skeleton, tintKit(figure.kit, lighting), {
      outline,
      alpha: figure.figure.alpha,
      light,
      grow,
    });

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

  if (composition.dip > 0) {
    ctx.fillStyle = `rgb(0 0 0 / ${composition.dip * 0.55})`;
    ctx.fillRect(0, 0, width, height);
  }
}

export function BroadcastStage(props: BroadcastStageProps) {
  const glRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const { setup, onUnavailable } = props;

  useEffect(() => {
    const glCanvas = glRef.current;
    const overlay = overlayRef.current;
    if (!glCanvas || !overlay) return;
    const gl = glCanvas.getContext('webgl', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    const ctx = overlay.getContext('2d');
    if (!gl || !ctx) {
      onUnavailable();
      return;
    }
    let scene: ParkScene | null = createParkScene(gl, setup);
    if (!scene) {
      onUnavailable();
      return;
    }
    const shadowLayer = document.createElement('canvas');
    const shadowCtx = shadowLayer.getContext('2d');
    if (!shadowCtx) {
      scene.dispose();
      onUnavailable();
      return;
    }
    let lost = false;
    const handleLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      scene = null;
    };
    const handleRestored = () => {
      lost = false;
      scene = createParkScene(gl, setup);
      if (!scene) onUnavailable();
    };
    glCanvas.addEventListener('webglcontextlost', handleLost);
    glCanvas.addEventListener('webglcontextrestored', handleRestored);

    const clock = { key: '', frame: -2, elapsed: 0, frameElapsed: 0, last: performance.now() };
    const trail: Array<{ x: number; y: number }> = [];
    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const current = latest.current;
      const { stage } = current;
      const dt = Math.min(0.1, (now - clock.last) / 1000);
      clock.last = now;
      const key = `${stage.frame}:${stage.pitch}:${stage.resolved}`;
      if (key !== clock.key) {
        clock.key = key;
        clock.elapsed = 0;
      }
      if (stage.frame !== clock.frame) {
        clock.frame = stage.frame;
        clock.frameElapsed = 0;
        trail.length = 0;
      }
      if (current.running) {
        clock.elapsed += dt * current.speed;
        clock.frameElapsed += dt * current.speed;
      }
      // Size the canvases to the stage (device pixels, within a budget).
      const width = overlay.clientWidth;
      const height = overlay.clientHeight;
      if (width < 2 || height < 2) return;
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(MAX_PIXELS / (width * height)),
      );
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      for (const canvas of [glCanvas, overlay, shadowLayer])
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
        }
      if (lost || !scene) return;
      const stageClock: StageClock = {
        frame: stage.frame,
        pitch: stage.pitch,
        resolved: stage.resolved,
        elapsed: clock.elapsed,
        frameElapsed: clock.frameElapsed,
        delay: current.delayMs / 1000,
      };
      const atBat = current.atBat;
      const moment = momentFor(
        stageClock,
        current.frame,
        atBat?.pitches ?? [],
        atBat?.throws ?? 'R',
      );
      const viewport = { width: pixelWidth, height: pixelHeight };
      const composition = current.director.compose(moment, current.frame, atBat, viewport);
      const basis = cameraBasis(composition.camera, viewport);
      scene.draw(basis);
      drawOverlay(ctx, shadowCtx, basis, composition, current.setup, trail);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      glCanvas.removeEventListener('webglcontextlost', handleLost);
      glCanvas.removeEventListener('webglcontextrestored', handleRestored);
      scene?.dispose();
    };
  }, [setup, onUnavailable]);

  return (
    <div className="live-broadcast" aria-hidden="true">
      <canvas ref={glRef} className="live-broadcast__park" />
      <canvas ref={overlayRef} className="live-broadcast__play" />
    </div>
  );
}
