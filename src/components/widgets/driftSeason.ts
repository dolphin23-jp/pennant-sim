/**
 * What drifts across a card in each part of the year (SeasonDrift, showpiece.css): cherry
 * petals at the opening, fresh leaves into June, specks of summer light, maple and ginkgo
 * leaves in the pennant race and October, snow over the winter.
 */
export type DriftSeason = 'sakura' | 'green' | 'summer' | 'autumn' | 'snow';

/** The kind for a game day, from its month ('2026-04-03' is spring). */
export function driftSeasonFor(date: string): DriftSeason {
  const month = Number(date.slice(5, 7));
  if (month === 3 || month === 4) return 'sakura';
  if (month === 5 || month === 6) return 'green';
  if (month === 7 || month === 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'snow';
}
