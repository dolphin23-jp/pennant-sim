import type { GameSaveData } from './storage';

/**
 * Where a loaded save picks up. A finished season goes to the step in progress: the
 * offseason once it has begun (or once a championship without a saved bracket shows the
 * postseason is over), otherwise the postseason, saved bracket and all, so a reload never
 * replays what was already seen.
 */
export function resumeSeasonScreen(
  save: Pick<GameSaveData, 'season' | 'championHistory' | 'playerTeam'> & {
    postseason?: GameSaveData['postseason'] | null;
    offseason?: GameSaveData['offseason'] | null;
  },
): 'postseason' | 'offseason' | 'season' | 'teamSelect' {
  const year = save.season.year;
  const finished = save.season.schedule.length > 0 && save.season.schedule.every((g) => g.played);
  if (finished) {
    if (save.offseason?.year === year) return 'offseason';
    if (save.postseason?.year === year) return 'postseason';
    return save.championHistory.some((c) => c.year === year) ? 'offseason' : 'postseason';
  }
  return save.playerTeam ? 'season' : 'teamSelect';
}
