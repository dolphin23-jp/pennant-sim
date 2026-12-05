/**
 * When a downward swipe closes 選手詳細. Before, any finger that moved 90px down did, which
 * made pulling a long page (the debug editor) back up close it, edits and all. Now it is a
 * close only when it starts on the header or the tabs, or with the content at the very top;
 * never on the edit tab, and never when it starts on a slider or a step button.
 */
export interface SwipeStart {
  x: number;
  y: number;
  mayClose: boolean;
}

/** How far down (px) a swipe must go to close. */
export const CLOSE_SWIPE_DISTANCE = 90;

export function swipeStart(
  x: number,
  y: number,
  where: {
    onEditTab: boolean;
    /** Started on the header or the tab row. */
    fromHeader: boolean;
    /** The content was scrolled to the top as it started. */
    atTop: boolean;
    /** Started on a control that takes drags of its own (a slider, a step button). */
    onControl: boolean;
  },
): SwipeStart {
  const mayClose = !where.onEditTab && !where.onControl && (where.fromHeader || where.atTop);
  return { x, y, mayClose };
}

export function isCloseSwipe(start: SwipeStart | null, x: number, y: number): boolean {
  if (!start?.mayClose) return false;
  const deltaX = x - start.x;
  const deltaY = y - start.y;
  return deltaY > CLOSE_SWIPE_DISTANCE && Math.abs(deltaY) > Math.abs(deltaX);
}
