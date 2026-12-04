import { useMemo } from 'react';

import type { GameBoxScore, GamePlayLog, ScheduleGame, TeamKey } from '../../engine';
import { useGameState } from '../../state/gameState';
import { recordedBoxScore } from '../../state/postseasonFlow';
import { endSummary, type EndSummary } from './liveEndSummary';
import { lineupsFor, seasonBeforeGame, type Lineups, type SeasonBefore } from './liveLineups';
import type { LiveGame, TeamTally } from './liveTimeline';

export interface LiveGameRecord {
  lineups: Lineups;
  /** Everyone's season as it stood before the game (null when it is not known). */
  season: SeasonBefore | null;
  end: EndSummary;
  /** The box score's hits and errors, so the last out agrees with 試合詳細; null without
   * a box score. */
  finalTotals: { hits: TeamTally; errors: TeamTally } | null;
  /** 試合詳細 can open this game. */
  hasDetail: boolean;
  /** The user's next game, when the one replayed is his latest. */
  nextGame: ScheduleGame | null;
}

const involves = (game: ScheduleGame, team: TeamKey) =>
  game.homeKey === team || game.awayKey === team;

/**
 * What the viewer shows around the replay, from the saved season: the lineups before the
 * first pitch, and the result, the record and the next game after the last out.
 */
export function useLiveGameRecord(
  log: GamePlayLog,
  game: LiveGame,
  ownTeam: TeamKey | null,
): LiveGameRecord {
  const state = useGameState();
  const { gameBoxScores, gameSummaries, leagueAccumulated } = state;
  const { schedule, year } = state.season;
  // A postseason game still in play keeps its box score in the bracket.
  const box: GameBoxScore | null = recordedBoxScore(state, log.gameId);
  const summary = box ?? gameSummaries[log.gameId] ?? null;

  const season = useMemo((): SeasonBefore | null => {
    const index = schedule.findIndex((scheduled) => scheduled.id === log.gameId);
    if (index >= 0) {
      // The season so far, less this game and the later ones: the lines as they stood.
      const played = schedule
        .slice(index)
        .flatMap((scheduled) =>
          gameBoxScores[scheduled.id] ? [gameBoxScores[scheduled.id]!] : [],
        );
      return seasonBeforeGame(leagueAccumulated, played);
    }
    // A postseason game: the regular season as it finished.
    if (Number(log.date.slice(0, 4)) === year) return seasonBeforeGame(leagueAccumulated, []);
    return null;
  }, [log.gameId, log.date, schedule, gameBoxScores, leagueAccumulated, year]);

  const lineups = useMemo(() => lineupsFor(log, box, season), [log, box, season]);

  const end = useMemo(
    () => endSummary({ game, box, summary, schedule, ownTeam }),
    [game, box, summary, schedule, ownTeam],
  );

  const finalTotals = useMemo(() => {
    if (!summary) return null;
    const values = [summary.awayHits, summary.homeHits, summary.awayErrors, summary.homeErrors];
    if (!values.every((value) => Number.isFinite(value))) return null;
    return {
      hits: { away: summary.awayHits, home: summary.homeHits },
      errors: { away: summary.awayErrors, home: summary.homeErrors },
    };
  }, [summary]);

  const nextGame = useMemo(() => {
    if (!ownTeam) return null;
    const own = schedule.filter((scheduled) => involves(scheduled, ownTeam));
    // The latest by date (a postponed game keeps its place in the schedule).
    let latest: ScheduleGame | undefined;
    for (const scheduled of own)
      if (scheduled.played && (!latest || scheduled.date >= latest.date)) latest = scheduled;
    if (latest?.id !== log.gameId) return null;
    return own.find((scheduled) => !scheduled.played) ?? null;
  }, [schedule, ownTeam, log.gameId]);

  return { lineups, season, end, finalTotals, hasDetail: Boolean(summary), nextGame };
}
