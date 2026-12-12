import {
  ballAt,
  figureAt,
  throwsOf,
  type BallFrame,
  type FigureFrame,
  type SceneEnv,
} from './broadcastScene';
import { bodyOf, type Skeleton } from './figures';
import type { P3 } from './fieldGeometry';
import type { Actor, PlayScript } from './playScript';

/*
 * The play at a moment as the broadcast draws it: every figure's place and pose, and the
 * ball, with the ball put in the hand or the glove that holds it. Pure, so the picture, its
 * replay and the tests (fidelity.ts) all see the same thing.
 */

export interface PlayPicture {
  figures: FigureFrame[];
  ball: BallFrame;
}

/** Which hand wears the glove: the left, but the right for a left-hander (`throws`: the
 * pitcher's arm; the other fielders' their own). */
export function gloveSide(
  actor: Pick<Actor, 'role' | 'slot' | 'style'> | undefined,
  throws: 'R' | 'L',
): 'L' | 'R' {
  return throwsOf(actor, throws) === 'L' ? 'R' : 'L';
}

const mix3 = (a: P3, b: P3, k: number): P3 => ({
  x: a.x + (b.x - a.x) * k,
  y: a.y + (b.y - a.y) * k,
  z: a.z + (b.z - a.z) * k,
});

/** Where a figure holds the ball: the glove, or the throwing hand as it throws (taken out
 * of the glove as the arm goes back). */
export function holdingPoint(figure: FigureFrame, skeleton: Skeleton, side: 'L' | 'R'): P3 {
  const glove = side === 'L' ? skeleton.handL : skeleton.handR;
  const hand = side === 'L' ? skeleton.handR : skeleton.handL;
  if (!figure.ballInHand) return glove;
  return mix3(glove, hand, figure.transfer ?? 1);
}

/** How far from the tagger a runner can be tagged (metres). */
const TAG_REACH = 2.8;

/** The last stretch of a flight bends into the glove waiting for it (what the fitted script
 * leaves over: a few centimetres where a reach falls short). */
const INTO_GLOVE = 0.1;

const smoothStep = (k: number) => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};

/**
 * A tag goes where the runner is: the glove down to the foot coming into the bag (the one
 * nearer), reached for as the tag begins and drawn back after it.
 */
function reachForTags(
  script: PlayScript,
  figures: FigureFrame[],
  t: number,
  throws: 'R' | 'L',
  skeletonOf: (figure: FigureFrame) => Skeleton,
) {
  script.actors.forEach((actor, index) => {
    const move = actor.moves.find(
      (candidate) =>
        candidate.action === 'tag' && t > candidate.t0 - 0.2 && t < candidate.t1 + 0.25,
    );
    if (!move) return;
    const tagger = figures[index]!;
    let runner: FigureFrame | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const [other, figure] of figures.entries()) {
      const role = script.actors[other]!.role;
      if (role !== 'runner' && role !== 'batter') continue;
      const gap = Math.hypot(figure.at.x - tagger.at.x, figure.at.y - tagger.at.y);
      if (gap < TAG_REACH && gap < nearest) {
        runner = figure;
        nearest = gap;
      }
    }
    if (!runner) return;
    const body = skeletonOf(runner);
    const near = (p: P3) => Math.hypot(p.x - tagger.at.x, p.y - tagger.at.y);
    // The nearer foot, going over from one to the other as they pass (not in a jump).
    const toward = smoothStep((near(body.toeL) - near(body.toeR)) / 0.3 + 0.5);
    const foot = mix3(body.toeL, body.toeR, toward);
    const ahead = tagger.facing;
    const right = { x: ahead.y, y: -ahead.x };
    const rel = { x: foot.x - tagger.at.x, y: foot.y - tagger.at.y };
    const target = {
      u: rel.x * right.x + rel.y * right.y,
      v: rel.x * ahead.x + rel.y * ahead.y,
      w: Math.max(0.1, foot.z + 0.06),
    };
    // Reached for as the tag begins, drawn back after it, and let go as the runner gets
    // out of reach.
    const k =
      smoothStep((t - (move.t0 - 0.2)) / 0.22) *
      (1 - smoothStep((t - move.t1) / 0.25)) *
      (1 - smoothStep((nearest - (TAG_REACH - 0.8)) / 0.8));
    const key = gloveSide(actor, throws) === 'L' ? 'handL' : 'handR';
    const hand = tagger.pose[key];
    tagger.pose = {
      ...tagger.pose,
      [key]: {
        u: hand.u + (target.u - hand.u) * k,
        v: hand.v + (target.v - hand.v) * k,
        w: hand.w + (target.w - hand.w) * k,
      },
    };
  });
}

/** The play at time `t` (seconds of the play). */
export function playFrame(script: PlayScript, t: number, env: SceneEnv): PlayPicture {
  const ball = ballAt(script.ball, Math.max(0, t));
  const sceneEnv: SceneEnv = {
    ...env,
    ballGround: { x: ball.at.x, y: ball.at.y },
    ball: script.ball,
  };
  const figures = script.actors.map((actor) => figureAt(actor, t, sceneEnv));
  const actorOf = (id: string) => script.actors.find((actor) => actor.id === id);
  const skeletonOf = (figure: FigureFrame) => bodyOf(figure);
  reachForTags(script, figures, t, env.throws, skeletonOf);
  if (ball.holder) {
    const holder = figures.find((figure) => figure.id === ball.holder);
    if (holder)
      ball.at = holdingPoint(holder, skeletonOf(holder), gloveSide(actorOf(holder.id), env.throws));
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
        const glove =
          gloveSide(actorOf(catcher.id), env.throws) === 'L' ? skeleton.handL : skeleton.handR;
        const k = 1 - (next.t0 - t) / INTO_GLOVE;
        ball.at = mix3(ball.at, glove, k * k * (3 - 2 * k));
      }
    }
  }
  return { figures, ball };
}
