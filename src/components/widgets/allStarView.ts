import { TINFO } from '../../data';
import {
  addDays,
  allStarBreak,
  allStarVenues,
  type AllStarBreak,
  type AllStarRecord,
  type Player,
  type ScheduleGame,
  type Teams,
} from '../../engine';

/** 「46万1159票」, as the vote counts are announced. */
export function votesText(votes: number): string {
  if (votes < 10_000) return `${votes.toLocaleString('ja-JP')}票`;
  const rest = votes % 10_000;
  return `${Math.floor(votes / 10_000)}万${rest ? rest : ''}票`;
}

/** 「46.1万」 for a tight list. */
export const votesShort = (votes: number): string =>
  votes >= 10_000 ? `${(votes / 10_000).toFixed(1)}万` : votes.toLocaleString('ja-JP');

export const monthDay = (date: string): string => {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日`;
};

/** 「7月21日・22日」: the two game days. */
export function allStarDatesText(days: AllStarBreak): string {
  const [first, second] = days.gameDates;
  const sameMonth = first.slice(5, 7) === second.slice(5, 7);
  return `${monthDay(first)}・${sameMonth ? `${Number(second.slice(8, 10))}日` : monthDay(second)}`;
}

/** 「第1戦は東京ヤクルトスワローズ、第2戦は千葉ロッテマリーンズの本拠地」 */
export function allStarVenuesText(year: number): string {
  const [first, second] = allStarVenues(year);
  return `第1戦は${TINFO[first!.venue].n}、第2戦は${TINFO[second!.venue].n}の本拠地`;
}

export type AllStarPhase =
  | { phase: 'before'; days: AllStarBreak }
  | { phase: 'after'; days: AllStarBreak | null; record: AllStarRecord };

/** Days before the games from which the dashboard shows the fan vote, and after them
 * until it shows the results. */
const SHOWN_BEFORE = 30;
const SHOWN_AFTER = 35;

/**
 * Where the season stands for the dashboard's All-Star card: the fan vote in the weeks
 * before the break, the results in the weeks after it, nothing otherwise (a season already
 * past the break without a game, from an older save, shows nothing).
 */
export function allStarPhase(
  season: { year: number; schedule: ScheduleGame[] },
  history: readonly AllStarRecord[],
): AllStarPhase | null {
  const days = allStarBreak(season.schedule);
  const record = history.find((entry) => entry.year === season.year) ?? null;
  const next = season.schedule.find((game) => !game.played);
  const today = next?.date ?? season.schedule[season.schedule.length - 1]?.date;
  if (!today) return null;
  if (record) {
    const end = record.games[record.games.length - 1]?.date ?? days?.gameDates[1];
    return end && today <= addDays(end, SHOWN_AFTER) ? { phase: 'after', days, record } : null;
  }
  if (!days) return null;
  const pastBreak = season.schedule.some((game) => game.played && game.date >= days.gameDates[0]);
  if (pastBreak || today < addDays(days.gameDates[0], -SHOWN_BEFORE)) return null;
  return { phase: 'before', days };
}

/** Games each club has played so far, for the fan vote's playing-time bar. */
export const teamGamesPlayed = (schedule: readonly ScheduleGame[]): number =>
  (schedule.filter((game) => game.played).length * 2) / 12;

/** A player wherever he is now: on a roster, retired or abroad. */
export function findPlayer(
  playerId: string,
  teams: Teams | null,
  elsewhere: readonly Player[],
): Player | null {
  for (const team of Object.values(teams ?? {}))
    for (const player of [...team.fielders, ...team.pitchers])
      if (player.id === playerId) return player;
  return elsewhere.find((player) => player.id === playerId) ?? null;
}
