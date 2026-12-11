import { useCallback, useEffect, useState } from 'react';

import type {
  PostseasonSeries,
  PostseasonSeriesId,
  PostseasonState,
  TeamKey,
} from '../../../engine';
import { momentSeen, rememberMoment, seriesOpeningKey } from '../../widgets/seasonMoments';
import { seriesToOpen } from './seriesOpening';

/** A beat before the card comes up: a series won in the same step that opened the next one
 * is celebrated first (the celebration's state is set by an effect in the same commit, and
 * this wait lets `blocked` catch up before anything is shown or remembered). */
const OPENING_DELAY_MS = 350;

/**
 * The series whose opening card (SeriesOpening) is up, once per world, year and series in
 * this browser: shown the first time the screen shows the series open with no game played
 * (seriesToOpen), unless `blocked` (the live viewer, a celebration, a dialog over the screen,
 * おまかせ進行). Remembered only once it is actually shown.
 */
export function useSeriesOpening(
  state: PostseasonState,
  ownTeam: TeamKey | null,
  worldId: string,
  blocked: boolean,
): { series: PostseasonSeries | null; close(): void } {
  const [shown, setShown] = useState<PostseasonSeriesId | null>(null);
  const waiting = seriesToOpen(state, ownTeam);
  const id = waiting?.id ?? null;
  const key = id ? seriesOpeningKey(worldId, state.year, id) : null;
  useEffect(() => {
    if (!key || !id || blocked || shown || momentSeen(key)) return;
    const timer = window.setTimeout(() => {
      rememberMoment(key);
      setShown(id);
    }, OPENING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [key, id, blocked, shown]);
  const close = useCallback(() => setShown(null), []);
  return { series: (shown && state.series[shown]) || null, close };
}
