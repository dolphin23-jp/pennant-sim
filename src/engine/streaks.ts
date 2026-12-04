// 連続記録: the streaks a season carries from game to game — hits in consecutive games, at-bats
// without a hit, innings without a run — read from every played game's box score, in order.
// The ledger depends only on the games, so every way of advancing the season keeps the same one.
import type { GameBoxScore } from './boxScore';
import type { TeamKey } from './types';

export interface StreakEntry {
  playerName: string;
  teamKey: TeamKey;
  /** Games (hitting), at-bats (hitless) or outs (scoreless) so far. */
  count: number;
  /** The date of the streak's first game. */
  since: string;
  /** The date of its latest game. */
  last: string;
}

export interface StreakLedger {
  year: number;
  /** Consecutive games with a hit; a game with no at-bat (walks, sacrifices) neither extends
   * nor ends one (NPB's rule). */
  hitting: Record<string, StreakEntry>;
  /** Consecutive at-bats without a hit, from the game after the last hit. */
  hitless: Record<string, StreakEntry>;
  /** Consecutive outs recorded without allowing a run; an appearance with a run ends it. */
  scoreless: Record<string, StreakEntry>;
}

export const emptyStreakLedger = (year: number): StreakLedger => ({
  year,
  hitting: {},
  hitless: {},
  scoreless: {},
});

const isPostseason = (gameId: string) => gameId.startsWith('postseason:');

/** The ledger after `boxes` (the regular season's newly played games). A new year starts a
 * new ledger; postseason games are not counted. */
export function updateStreaks(
  ledger: StreakLedger | null | undefined,
  boxes: readonly GameBoxScore[],
  year: number,
): StreakLedger {
  const next: StreakLedger =
    ledger && ledger.year === year
      ? {
          year,
          hitting: { ...ledger.hitting },
          hitless: { ...ledger.hitless },
          scoreless: { ...ledger.scoreless },
        }
      : emptyStreakLedger(year);
  const ordered = boxes
    .filter((box) => box.seasonYear === year && !isPostseason(box.gameId))
    .sort(
      (first, second) =>
        first.date.localeCompare(second.date) || first.gameId.localeCompare(second.gameId),
    );
  const extend = (
    book: Record<string, StreakEntry>,
    id: string,
    name: string,
    teamKey: TeamKey,
    by: number,
    date: string,
  ) => {
    const current = book[id];
    book[id] = {
      playerName: name,
      teamKey,
      count: (current?.count ?? 0) + by,
      since: current?.since ?? date,
      last: date,
    };
  };
  for (const box of ordered) {
    for (const line of box.batterLines) {
      if (line.h > 0) {
        extend(next.hitting, line.playerId, line.name, line.teamKey, 1, box.date);
        delete next.hitless[line.playerId];
      } else if (line.ab > 0) {
        delete next.hitting[line.playerId];
        extend(next.hitless, line.playerId, line.name, line.teamKey, line.ab, box.date);
      }
    }
    for (const line of box.pitcherLines) {
      if (line.r > 0) delete next.scoreless[line.playerId];
      else if (line.ip3 > 0)
        extend(next.scoreless, line.playerId, line.name, line.teamKey, line.ip3, box.date);
    }
  }
  return next;
}
