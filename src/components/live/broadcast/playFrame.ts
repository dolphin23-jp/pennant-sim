import {
  ballAt,
  figureAt,
  type BallFrame,
  type FigureFrame,
  type SceneEnv,
} from './broadcastScene';
import { buildSkeleton, type Skeleton } from './figures';
import type { P3 } from './fieldGeometry';
import type { PlayScript } from './playScript';

/*
 * The play at a moment as the broadcast draws it: every figure's place and pose, and the
 * ball, with the ball put in the hand or the glove that holds it. Pure, so the picture, its
 * replay and the tests (fidelity.ts) all see the same thing.
 */

export interface PlayPicture {
  figures: FigureFrame[];
  ball: BallFrame;
}

/** Which hand wears the glove: the left, but the right for a left-handed pitcher. */
export function gloveSide(actorId: string, throws: 'R' | 'L'): 'L' | 'R' {
  return actorId === 'f:投手' && throws === 'L' ? 'R' : 'L';
}

const mix3 = (a: P3, b: P3, k: number): P3 => ({
  x: a.x + (b.x - a.x) * k,
  y: a.y + (b.y - a.y) * k,
  z: a.z + (b.z - a.z) * k,
});

/** Where a figure holds the ball: the glove, or the throwing hand as it throws (taken out
 * of the glove as the arm goes back). */
export function holdingPoint(figure: FigureFrame, skeleton: Skeleton, throws: 'R' | 'L'): P3 {
  const glove = gloveSide(figure.id, throws) === 'L' ? skeleton.handL : skeleton.handR;
  const hand = gloveSide(figure.id, throws) === 'L' ? skeleton.handR : skeleton.handL;
  if (!figure.ballInHand) return glove;
  return mix3(glove, hand, figure.transfer ?? 1);
}

/** The last stretch of a flight bends into the glove waiting for it (what the fitted script
 * leaves over: a few centimetres where a reach falls short). */
const INTO_GLOVE = 0.1;

/** The play at time `t` (seconds of the play). */
export function playFrame(script: PlayScript, t: number, env: SceneEnv): PlayPicture {
  const ball = ballAt(script.ball, Math.max(0, t));
  const sceneEnv: SceneEnv = {
    ...env,
    ballGround: { x: ball.at.x, y: ball.at.y },
    ball: script.ball,
  };
  const figures = script.actors.map((actor) => figureAt(actor, t, sceneEnv));
  const skeletonOf = (figure: FigureFrame) => buildSkeleton(figure.pose, figure.at, figure.facing);
  if (ball.holder) {
    const holder = figures.find((figure) => figure.id === ball.holder);
    if (holder) ball.at = holdingPoint(holder, skeletonOf(holder), env.throws);
  } else {
    // Coming into a glove (over the last bounce too: a short hop is still on its way in).
    const index = script.ball.findIndex((segment) => segment.t0 <= t && t <= segment.t1);
    let next = index >= 0 ? script.ball[index + 1] : undefined;
    for (let ahead = index + 1; next && next.kind !== 'held' && next.kind !== 'gone'; ahead++)
      next = script.ball[ahead + 1];
    if (next?.kind === 'held' && next.t0 - t < INTO_GLOVE) {
      const catcher = figures.find((figure) => figure.id === next.by);
      if (catcher) {
        const skeleton = skeletonOf(catcher);
        const glove = gloveSide(catcher.id, env.throws) === 'L' ? skeleton.handL : skeleton.handR;
        const k = 1 - (next.t0 - t) / INTO_GLOVE;
        ball.at = mix3(ball.at, glove, k * k * (3 - 2 * k));
      }
    }
  }
  return { figures, ball };
}
