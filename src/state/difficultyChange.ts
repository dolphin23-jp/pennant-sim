/**
 * 7.3 難易度の変更: when a change takes effect, and what a change in the middle of a season
 * costs. The setting and its confirmation read the same rule.
 */
import { DIFFICULTY_RULES, type Difficulty } from '../engine/difficulty';
import type { ManagerRecord } from '../engine/management';
import type { ScheduleGame } from '../engine';

interface DifficultyChangeState {
  season: { year: number; schedule: readonly Pick<ScheduleGame, 'played'>[] };
  manager: Pick<ManagerRecord, 'history'>;
}

/** The season is under way and not yet evaluated: a change leaves it at no single difficulty. */
export function difficultyChangeIsMidSeason(state: DifficultyChangeState): boolean {
  const year = state.season.year;
  return (
    state.season.schedule.some((game) => game.played) &&
    !state.manager.history.some((season) => season.year === year)
  );
}

/** When each part of a new difficulty applies (the notice and the confirmation). */
export const DIFFICULTY_CHANGE_TIMING =
  '信頼度・解任・予算の査定は今季の終了時から、移籍交渉とスカウトの条件はすぐに、他球団の冬の練習は次のオフから新しい難易度になります。今季の目標は変わりません。';

/** What a change in the middle of a season costs (it counts for no difficulty's badge). */
export function midSeasonDifficultyCost(year: number): string {
  return `${year}年はすでに試合が始まっているため、今季は一年を通した難易度がなくなり、実績「茨の道の日本一」（「きびしい」で一年を通して日本一）の対象になりません。`;
}

/** The confirmation a change asks for in the middle of a season; null when none is needed. */
export function difficultyChangeConfirmation(
  state: DifficultyChangeState & { manager: Pick<ManagerRecord, 'history' | 'difficulty'> },
  next: Difficulty,
): { title: string; message: string } | null {
  if (state.manager.difficulty === next || !difficultyChangeIsMidSeason(state)) return null;
  return {
    title: `シーズン途中で難易度を「${DIFFICULTY_RULES[next].label}」に変えますか？`,
    message: `${midSeasonDifficultyCost(state.season.year)}${DIFFICULTY_CHANGE_TIMING}`,
  };
}
