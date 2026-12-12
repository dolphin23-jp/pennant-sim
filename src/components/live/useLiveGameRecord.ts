import { useMemo } from 'react';

import type {
  FormLevel,
  GameBoxScore,
  GamePlayLog,
  Player,
  ScheduleGame,
  TeamKey,
} from '../../engine';
import { calendarDaysBetween } from '../../engine/pitcherUsage';
import { useGameState } from '../../state/gameState';
import { matchupBefore, type MatchupLine } from '../../state/matchups';
import { recordedBoxScore } from '../../state/postseasonFlow';
import { recentOutingsBefore, type RecentOuting } from './decisionLines';
import { heroPodiumFor, type HeroPodium } from './heroPodium';
import { endSummary, type EndSummary } from './liveEndSummary';
import {
  lineupsFor,
  POSITION_SHORT,
  seasonBeforeGame,
  type Lineups,
  type SeasonBefore,
} from './liveLineups';
import type { LiveGame, TeamTally } from './liveTimeline';

export interface LiveGameRecord {
  /** The game's box score, when the season kept it (who played where). */
  box: GameBoxScore | null;
  lineups: Lineups;
  /** Everyone's season as it stood before the game (null when it is not known). */
  season: SeasonBefore | null;
  end: EndSummary;
  /** The box score's hits and errors, so the last out agrees with 試合詳細; null without
   * a box score. */
  finalTotals: { hits: TeamTally; errors: TeamTally } | null;
  /** 試合詳細 can open this game. */
  hasDetail: boolean;
  /** The user's next game, when the one replayed is the latest. */
  nextGame: ScheduleGame | null;
  /** The form each player brought into the game, when not 普通 (from the box score). */
  forms: Readonly<Record<string, FormLevel>>;
  /** Batting order and position by player: the box score's, else the lineups'. */
  slots: ReadonlyMap<string, { order: number; position: string | null }>;
  /** This season's meetings of a batter and a pitcher before this game; null when not
   * known (a game the ledger does not cover). */
  matchup(batterId: string, pitcherId: string): MatchupLine | null;
  /** A pitcher's outings in the three days before this game (for the 勝負所 panel). */
  recentOutings(pitcherId: string): readonly RecentOuting[];
  /** The win's hero on the お立ち台; null after a loss, a tie, or without a box score. */
  podium: HeroPodium | null;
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
  players?: ReadonlyMap<string, Player>,
): LiveGameRecord {
  const state = useGameState();
  const { gameBoxScores, gameSummaries, leagueAccumulated, recentPlayLogs, matchups, postseason } =
    state;
  const { schedule, year } = state.season;
  // A postseason game still in play keeps its box score in the bracket.
  const box: GameBoxScore | null = recordedBoxScore(state, log.gameId);
  const summary = box ?? gameSummaries[log.gameId] ?? null;

  /** This game and the user's later ones, from the schedule: their box scores and play
   * logs come off the season's totals. `complete` when every one of them has its log. */
  const later = useMemo(() => {
    const index = schedule.findIndex((scheduled) => scheduled.id === log.gameId);
    if (index < 0) return null;
    const games = schedule.slice(index).filter((scheduled) => scheduled.played);
    const own = games.filter(
      (scheduled) => scheduled.id === log.gameId || (ownTeam && involves(scheduled, ownTeam)),
    );
    const logs = own.flatMap((scheduled) =>
      recentPlayLogs[scheduled.id] ? [recentPlayLogs[scheduled.id]!] : [],
    );
    const boxes = games.flatMap((scheduled) =>
      gameBoxScores[scheduled.id] ? [gameBoxScores[scheduled.id]!] : [],
    );
    return { boxes, logs, complete: logs.length === own.length };
  }, [schedule, log.gameId, ownTeam, recentPlayLogs, gameBoxScores]);

  const season = useMemo((): SeasonBefore | null => {
    const handOf = (id: string) => players?.get(id)?.hand ?? null;
    // The season so far, less this game and the later ones: the lines as they stood.
    if (later)
      return seasonBeforeGame(leagueAccumulated, later.boxes, { logs: later.logs, handOf });
    // A postseason game: the regular season as it finished.
    if (Number(log.date.slice(0, 4)) === year) return seasonBeforeGame(leagueAccumulated, []);
    return null;
  }, [later, log.date, leagueAccumulated, year, players]);

  const matchup = useMemo(() => {
    // The ledger counts the user's regular-season games: a regular-season game takes off
    // itself and the later ones (all of which must still have their logs), a postseason
    // game takes off nothing.
    const regular = later !== null;
    const usable = Number(log.date.slice(0, 4)) === year && (!regular || later.complete);
    return (batterId: string, pitcherId: string): MatchupLine | null =>
      usable ? matchupBefore(matchups, year, batterId, pitcherId, regular ? later.logs : []) : null;
  }, [later, log.date, year, matchups]);

  const recentOutings = useMemo(() => {
    // The season's games, and the bracket's while the postseason is being played.
    const bracket = postseason
      ? Object.values(postseason.series).flatMap((series) =>
          (series?.games ?? []).map((played) => played.box),
        )
      : [];
    const found = recentOutingsBefore(
      [...Object.values(gameBoxScores), ...bracket],
      log.gameId,
      log.date,
      calendarDaysBetween,
    );
    const none: readonly RecentOuting[] = [];
    return (pitcherId: string): readonly RecentOuting[] => found.get(pitcherId) ?? none;
  }, [gameBoxScores, postseason, log.gameId, log.date]);

  const forms = useMemo(() => {
    const found: Record<string, FormLevel> = {};
    for (const line of [...(box?.batterLines ?? []), ...(box?.pitcherLines ?? [])])
      if (line.form && line.form !== 'even') found[line.playerId] = line.form;
    return found;
  }, [box]);

  const lineups = useMemo(() => lineupsFor(log, box, season), [log, box, season]);

  const slots = useMemo(() => {
    const found = new Map<string, { order: number; position: string | null }>();
    for (const side of [lineups.away, lineups.home])
      for (const batter of side.batters)
        found.set(batter.playerId, { order: batter.order, position: batter.position });
    // Substitutes take the slot they came into, at the position they played.
    for (const line of box?.batterLines ?? [])
      found.set(line.playerId, {
        order: line.battingOrder,
        position: line.position ? POSITION_SHORT[line.position] : null,
      });
    return found;
  }, [lineups, box]);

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

  const podium = useMemo(() => heroPodiumFor(box, ownTeam, players), [box, ownTeam, players]);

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

  return {
    box,
    lineups,
    season,
    end,
    finalTotals,
    hasDetail: Boolean(summary),
    nextGame,
    forms,
    slots,
    matchup,
    recentOutings,
    podium,
  };
}
