import { useEffect, useRef } from 'react';

import type { LiveFrame } from '../liveTimeline';
import type { ReplayAtBat } from '../pitchReplay';
import { replaysAt } from '../useLivePlayback';
import { cameraBasis } from './camera';
import { BroadcastDirector, momentFor, type PlayCue, type StageClock } from './director';
import { drawOverlay } from './overlay';
import { createParkScene, type ParkScene, type ParkSetup } from './parkScene';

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
  /** A sound of the play, at its moment in the picture. */
  onCue?(cue: PlayCue, frame: LiveFrame): void;
}

const MAX_PIXELS = 2_600_000;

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

    const clock = {
      key: '',
      cut: '',
      frame: -2,
      elapsed: 0,
      frameElapsed: 0,
      last: performance.now(),
      /** The play whose sounds are going, and how far into it they have gone. */
      cueFrame: -1,
      cued: -1,
    };
    // Time away from the page is not play time (the replay waits too).
    const handleVisibility = () => {
      clock.last = performance.now();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    const trail: Array<{ x: number; y: number }> = [];
    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const current = latest.current;
      const { stage } = current;
      // The replay moves on by the wall clock, so the picture does too: a slow device drops
      // frames rather than falling behind (and having the play cut off).
      const dt = Math.max(0, Math.min(1, (now - clock.last) / 1000));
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
      const replays = replaysAt(current.speed);
      const composition = current.director.compose(moment, current.frame, atBat, viewport, {
        replays,
      });
      // The play's sounds as the picture reaches them.
      if (moment.kind === 'play' && current.frame && current.onCue) {
        const playFrame = current.frame;
        if (clock.cueFrame !== playFrame.index) {
          clock.cueFrame = playFrame.index;
          clock.cued = -1;
        }
        if (moment.shown > clock.cued) {
          const cues = current.director.cues(
            playFrame,
            atBat?.batterSide ?? 'R',
            atBat?.throws ?? 'R',
          );
          for (const cue of cues)
            if (cue.shown > clock.cued && cue.shown <= moment.shown && (replays || !cue.replay))
              current.onCue(cue.cue, playFrame);
          clock.cued = moment.shown;
        }
      }
      const basis = cameraBasis(composition.camera, viewport);
      // A cut: the ball's streak starts again in the new picture.
      if (composition.cut !== clock.cut) {
        clock.cut = composition.cut;
        trail.length = 0;
      }
      scene.draw(basis);
      drawOverlay(ctx, shadowCtx, basis, composition, current.setup, trail);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', handleVisibility);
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
