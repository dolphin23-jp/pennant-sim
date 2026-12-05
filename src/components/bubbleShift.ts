/**
 * How far (px) to slide a tooltip bubble, laid out centred over its term, so that it stays
 * `margin` inside a screen `viewportWidth` wide. A bubble wider than the room left starts at
 * the left margin (its max-width keeps that from happening on any real screen).
 */
export function bubbleShift(
  bubble: { left: number; right: number },
  viewportWidth: number,
  margin = 8,
): number {
  if (bubble.right - bubble.left > viewportWidth - margin * 2) return margin - bubble.left;
  if (bubble.left < margin) return margin - bubble.left;
  if (bubble.right > viewportWidth - margin) return viewportWidth - margin - bubble.right;
  return 0;
}
