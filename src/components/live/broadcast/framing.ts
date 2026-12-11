import { cameraBasis, NEAR, project, type CameraBasis, type Viewport } from './camera';
import type { Composition } from './director';
import type { FigureFrame } from './broadcastScene';
import { buildSkeleton } from './figures';

/*
 * How well a picture frames its play (for the framing check and its test): whether the
 * ball in play, and whoever has it, are on the screen, and whether someone nearer the
 * camera covers the one the shot is about.
 */

export interface Framing {
  /** The ball is in play and visible, but off the screen. */
  ballOff: boolean;
  /** Someone has the ball and is off the screen. */
  holderOff: boolean;
  /** Who covers most of the shot's subject, if anyone. */
  covered: string | null;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  depth: number;
}

const JOINTS = [
  'head',
  'neck',
  'chest',
  'pelvis',
  'handL',
  'handR',
  'elbowL',
  'elbowR',
  'kneeL',
  'kneeR',
  'ankleL',
  'ankleR',
] as const;

/** A figure's box on the screen: round its body as posed (a slide is low, a stretch long). */
export function figureBox(
  basis: CameraBasis,
  figure: Pick<FigureFrame, 'at' | 'pose' | 'facing'>,
): Box | null {
  const skeleton = buildSkeleton(figure.pose, figure.at, figure.facing);
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  let depth = 0;
  for (const joint of JOINTS) {
    const point = project(basis, skeleton[joint]);
    if (point.depth <= NEAR) return null;
    left = Math.min(left, point.x);
    right = Math.max(right, point.x);
    top = Math.min(top, point.y);
    bottom = Math.max(bottom, point.y);
    depth += point.depth;
  }
  // The body's thickness round its joints.
  const pad = 0.12 * project(basis, { ...figure.at, z: 1 }).scale;
  return {
    left: left - pad,
    right: right + pad,
    top: top - pad * 1.2,
    bottom: bottom + pad * 0.4,
    depth: depth / JOINTS.length,
  };
}

const area = (box: Box) => Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

const onScreen = (basis: CameraBasis, x: number, y: number, depth: number) =>
  depth > NEAR && x >= 0 && x <= basis.width && y >= 0 && y <= basis.height;

/** The one a picture is about: whoever has the ball; on a home run's trot, the batter. */
function subjectOf(picture: Composition): FigureFrame | undefined {
  const holder = picture.ball.holder;
  if (holder) return picture.figures.find(({ figure }) => figure.id === holder)?.figure;
  if (picture.cut.endsWith(':trot'))
    return picture.figures.find(({ figure }) => figure.id === 'batter')?.figure;
  return undefined;
}

/** Who covers more than half of a subject's box from nearer the camera. */
export function coveringFigure(
  basis: CameraBasis,
  subject: Pick<FigureFrame, 'id' | 'at' | 'pose' | 'facing'>,
  figures: ReadonlyArray<Pick<FigureFrame, 'id' | 'at' | 'pose' | 'facing' | 'alpha'>>,
): string | null {
  const box = figureBox(basis, subject);
  if (!box || area(box) < 4) return null;
  for (const other of figures) {
    if (other.id === subject.id || other.alpha < 0.5) continue;
    const near = figureBox(basis, other);
    if (!near || near.depth >= box.depth - 0.3) continue;
    if (overlap(box, near) / area(box) > 0.5) return other.id;
  }
  return null;
}

export function framingOf(picture: Composition, viewport: Viewport): Framing {
  const basis = cameraBasis(picture.camera, viewport);
  const ball = project(basis, picture.ball.at);
  const ballOff =
    picture.ball.visible && !picture.ball.holder && !onScreen(basis, ball.x, ball.y, ball.depth);
  const subject = subjectOf(picture);
  let holderOff = false;
  let covered: string | null = null;
  if (subject) {
    const middle = project(basis, { ...subject.at, z: 1 });
    holderOff = picture.ball.holder !== null && !onScreen(basis, middle.x, middle.y, middle.depth);
    if (!holderOff)
      covered = coveringFigure(
        basis,
        subject,
        picture.figures.map(({ figure }) => figure),
      );
  }
  return { ballOff, holderOff, covered };
}
