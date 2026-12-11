import { streakSignal } from './seasonSignals';

/**
 * A flame beside a run of three or more straight wins, a rain cloud beside as many losses
 * (streak-icons.webp, season-signals.css). Nothing for any other streak. aria-hidden: the
 * streak's own text already says it.
 */
export function StreakIcon({ streak }: { streak: string }) {
  const signal = streakSignal(streak);
  if (!signal) return null;
  return <span className={`streak-icon streak-icon--${signal}`} aria-hidden="true" />;
}
