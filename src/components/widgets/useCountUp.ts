import { useEffect, useState } from 'react';

/**
 * A figure that counts up to its value, easing out as it lands: 0 → 2000 for a 2000th hit.
 * `delayMs` waits for the plate it is engraved on to settle. With `run` false (演出を控えめに,
 * or a figure that is not a whole number) it is the value from the first frame.
 */
export function useCountUp(target: number, run: boolean, durationMs = 1100, delayMs = 0): number {
  const [shown, setShown] = useState(run ? 0 : target);
  useEffect(() => {
    if (!run) {
      setShown(target);
      return undefined;
    }
    let frame = 0;
    let start: number | null = null;
    const step = (now: number) => {
      if (start === null) start = now + delayMs;
      const t = Math.min(Math.max((now - start) / durationMs, 0), 1);
      const eased = 1 - (1 - t) ** 3;
      setShown(Math.round(target * eased));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    setShown(0);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, run, durationMs, delayMs]);
  return shown;
}
