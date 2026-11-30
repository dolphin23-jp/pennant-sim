import { CLIMAX_SERIES_SPOTS, type ManagerSeason, type TeamKey } from '../engine';
import type { RuntimeState } from './runtime';

type SeasonPart = Pick<
  RuntimeState,
  'season' | 'playerTeam' | 'postseason' | 'offseason' | 'championHistory'
>;

/** What the season screen offers once the user's club has played its last game. */
export type SeasonEndAction =
  /** Other clubs still have makeup games; playing them finishes the season. */
  | { kind: 'finishLeague'; remaining: number }
  | { kind: 'postseason'; label: string }
  | { kind: 'offseason'; label: string };

/** Null while the user's club still has games to play. */
export function seasonEndAction(state: SeasonPart): SeasonEndAction | null {
  const team = state.playerTeam;
  const schedule = state.season.schedule;
  if (!team || !schedule.length) return null;
  if (schedule.some((game) => !game.played && (game.homeKey === team || game.awayKey === team)))
    return null;
  const remaining = schedule.filter((game) => !game.played).length;
  if (remaining) return { kind: 'finishLeague', remaining };
  const year = state.season.year;
  if (state.offseason?.year === year) return { kind: 'offseason', label: 'オフシーズンへ戻る' };
  const crowned = state.championHistory.some((record) => record.year === year);
  const postseason = state.postseason?.year === year ? state.postseason : null;
  if (postseason) {
    const started = Object.values(postseason.series).some((series) => series?.games.length);
    return {
      kind: 'postseason',
      label: crowned
        ? 'ポストシーズンの結果'
        : started
          ? 'ポストシーズンへ戻る'
          : 'ポストシーズンへ',
    };
  }
  // A championship recorded without its bracket: October is over, the winter is next.
  if (crowned) return { kind: 'offseason', label: 'オフシーズンへ' };
  return { kind: 'postseason', label: 'ポストシーズンへ' };
}

/** The user's club when the regular season is over, for the season-end card. */
export interface SeasonEndSummary {
  year: number;
  team: TeamKey;
  rank: number;
  record: { w: number; l: number; d: number };
  /** 「リーグ優勝」「2位」 */
  place: string;
  /** Whether the club plays in the Climax Series. */
  climax: boolean;
  /** The owner's goal and whether the final place met it. */
  goal: { label: string; met: boolean } | null;
  /** The owner's verdict, once October has decided it. */
  evaluation: ManagerSeason | null;
}

export function seasonEndSummary(
  state: Pick<RuntimeState, 'season' | 'playerTeam' | 'standings' | 'manager'>,
): SeasonEndSummary | null {
  const team = state.playerTeam;
  const schedule = state.season.schedule;
  if (!team || !schedule.length || schedule.some((game) => !game.played)) return null;
  const standing = state.standings[team];
  const rank = standing?.rank ?? 6;
  const year = state.season.year;
  const expectation = state.manager.expectation?.year === year ? state.manager.expectation : null;
  return {
    year,
    team,
    rank,
    record: { w: standing?.w ?? 0, l: standing?.l ?? 0, d: standing?.d ?? 0 },
    place: rank === 1 ? 'リーグ優勝' : `${rank}位`,
    climax: rank <= CLIMAX_SERIES_SPOTS,
    goal: expectation ? { label: expectation.label, met: rank <= expectation.targetRank } : null,
    evaluation: state.manager.history.find((season) => season.year === year) ?? null,
  };
}
