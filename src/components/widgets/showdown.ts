import { pennantRace, type ScheduleGame, type StandingRecord, type TeamKey } from '../../engine';

/**
 * 天王山: the league's first- and second-place clubs meeting late in the season with the
 * pennant still between them. Pure, so the thresholds are tested (tests/season-moments).
 *
 * A series counts when, by the current standings,
 * - it is between the club in first and the club in second,
 * - the gap between them is at most SHOWDOWN_MAX_GAP games,
 * - it falls late in the season: its next game is in August or later (SHOWDOWN_FROM_MONTH),
 *   or either club has SHOWDOWN_FROM_REMAINING or fewer games left from that game on,
 * - the race is still open (the leader has not clinched, the second club is not out).
 * It is announced (imminent) once it is under way or starts within the leader's next
 * SHOWDOWN_LOOKAHEAD_GAMES games: about the next three days.
 */
export const SHOWDOWN_FROM_MONTH = 8;
export const SHOWDOWN_FROM_REMAINING = 40;
export const SHOWDOWN_MAX_GAP = 3;
export const SHOWDOWN_LOOKAHEAD_GAMES = 3;

export interface Showdown {
  leader: TeamKey;
  second: TeamKey;
  /** Games between them now (0 when level). */
  gap: number;
  /** The series' games in order, those already played included. */
  games: ScheduleGame[];
  /** Games of the series already played. */
  played: number;
  /** The date of the series' next game. */
  nextDate: string;
  /** Under way, or starting within the leader's next SHOWDOWN_LOOKAHEAD_GAMES games. */
  imminent: boolean;
}

const involves = (game: ScheduleGame, team: TeamKey) =>
  game.homeKey === team || game.awayKey === team;

const byDate = (first: ScheduleGame, second: ScheduleGame) =>
  first.date.localeCompare(second.date) ||
  (first.doubleHeaderGame ?? 0) - (second.doubleHeaderGame ?? 0);

/** Each still-to-finish series between the league's top two that is a 天王山, by date. */
export function findShowdowns(
  schedule: readonly ScheduleGame[],
  standings: Record<TeamKey, StandingRecord>,
  league: readonly TeamKey[],
): Showdown[] {
  const ranked = [...league].sort(
    (first, second) => (standings[first]?.rank ?? 99) - (standings[second]?.rank ?? 99),
  );
  const leader = ranked[0];
  const second = ranked[1];
  if (!leader || !second) return [];
  const top = standings[leader];
  const next = standings[second];
  if (!top || !next || top.w + top.l + top.d === 0) return [];
  const gap = (top.w - next.w + next.l - top.l) / 2;
  if (gap > SHOWDOWN_MAX_GAP) return [];
  const race = pennantRace([...schedule], league);
  if (race[leader]?.clinchedPennant || race[second]?.eliminatedPennant) return [];

  const leaderGames = schedule.filter((game) => involves(game, leader)).sort(byDate);
  const upcoming = leaderGames.filter((game) => !game.played);
  const secondUpcoming = schedule.filter((game) => !game.played && involves(game, second));
  const found: Showdown[] = [];
  for (let start = 0; start < leaderGames.length;) {
    if (!involves(leaderGames[start]!, second)) {
      start += 1;
      continue;
    }
    let end = start;
    while (leaderGames[end + 1] && involves(leaderGames[end + 1]!, second)) end += 1;
    const games = leaderGames.slice(start, end + 1);
    start = end + 1;
    const nextGame = games.find((game) => !game.played);
    if (!nextGame) continue;
    const leftFrom = (games: readonly ScheduleGame[]) =>
      games.filter((game) => byDate(game, nextGame) >= 0).length;
    const late =
      Number(nextGame.date.slice(5, 7)) >= SHOWDOWN_FROM_MONTH ||
      Math.min(leftFrom(upcoming), leftFrom(secondUpcoming)) <= SHOWDOWN_FROM_REMAINING;
    if (!late) continue;
    const played = games.length - games.filter((game) => !game.played).length;
    found.push({
      leader,
      second,
      gap,
      games,
      played,
      nextDate: nextGame.date,
      imminent: played > 0 || upcoming.indexOf(nextGame) < SHOWDOWN_LOOKAHEAD_GAMES,
    });
  }
  return found;
}

/** The 天王山 to announce now, if any. */
export const imminentShowdown = (
  schedule: readonly ScheduleGame[],
  standings: Record<TeamKey, StandingRecord>,
  league: readonly TeamKey[],
): Showdown | null =>
  findShowdowns(schedule, standings, league).find((showdown) => showdown.imminent) ?? null;

/** The ids of the club's games still to play that belong to a 天王山 (the schedule's marks). */
export function showdownGameIds(
  schedule: readonly ScheduleGame[],
  standings: Record<TeamKey, StandingRecord>,
  league: readonly TeamKey[],
  team: TeamKey,
): Set<string> {
  return new Set(
    findShowdowns(schedule, standings, league)
      .filter((showdown) => showdown.leader === team || showdown.second === team)
      .flatMap((showdown) => showdown.games.filter((game) => !game.played).map((game) => game.id)),
  );
}

/** Where the banner's collision is remembered once played (useFirstView), per world and
 * series: the pair and the day the series opens. */
export const showdownSeenKey = (worldId: string, showdown: Showdown): string | null =>
  worldId
    ? `${worldId}:showdown:${showdown.games[0]!.date}:${[showdown.leader, showdown.second].sort().join('-')}`
    : null;
