import { averageText } from '../../engine/statsFormat';
import type { SplitsSoFar } from './liveLineups';

/**
 * The lines the 勝負所 panel (LiveDecisionPanel) puts beside each name: how a batter hits
 * the pitcher's hand, how a pitcher holds hitters from the batter's side, a reliever's
 * work in the days before the game, and who has the platoon edge, said in words.
 */

export type Bats = '右' | '左' | '両';
export type Throws = '右' | '左';

/** One outing in the days before the game: `daysAgo` 1 is the day before. */
export interface RecentOuting {
  daysAgo: number;
  pitches: number;
}

/** How many calendar days before the game the panel looks back. */
export const RECENT_OUTING_DAYS = 3;

/** The side a batter hits from against this pitcher (a switch hitter, the other side). */
export function battingSide(bats: Bats | null, throws: Throws | null): Throws | null {
  if (!bats) return null;
  if (bats !== '両') return bats;
  if (!throws) return null;
  return throws === '右' ? '左' : '右';
}

/** Whether the batter has the platoon edge on the pitcher (a switch hitter always does). */
export function batterEdge(bats: Bats | null, throws: Throws | null): boolean | null {
  if (!bats || !throws) return null;
  return bats === '両' || bats !== throws;
}

/** The edge said in words, from the side of the one it is shown beside. */
export function edgeText(
  edge: boolean,
  side: 'batter' | 'pitcher',
): {
  good: boolean;
  text: string;
} {
  // `edge` is the batter's: the pitcher has it the other way round.
  const good = side === 'batter' ? edge : !edge;
  return { good, text: good ? '左右有利' : '左右不利' };
}

const bucket = (line: SplitsSoFar, side: Throws) => (side === '左' ? line.vsL : line.vsR);

/** No at-bats either way yet: the season line already says so. */
const empty = (line: SplitsSoFar) => line.vsR.ab + line.vsL.ab <= 0;

/** 「対左投 .333（9打数）」: the batter against pitchers of this hand this season. */
export function batterSplitText(line: SplitsSoFar | null, throws: Throws | null): string | null {
  if (!line || !throws || empty(line)) return null;
  const split = bucket(line, throws);
  if (split.ab <= 0) return `対${throws}投 打数なし`;
  return `対${throws}投 ${averageText(split.h, split.ab)}（${split.ab}打数）`;
}

/** 「対左打者 被打率.250（40打数）」: the pitcher against batters from this side. */
export function pitcherSplitText(line: SplitsSoFar | null, side: Throws | null): string | null {
  if (!line || !side || empty(line)) return null;
  const split = bucket(line, side);
  if (split.ab <= 0) return `対${side}打者 対戦なし`;
  return `対${side}打者 被打率${averageText(split.h, split.ab)}（${split.ab}打数）`;
}

const DAY_LABEL: Record<number, string> = { 1: '前日', 2: '2日前', 3: '3日前' };

/** 「直近3日 前日18球・3日前22球」, newest first; whether the pitcher worked the day before
 * or more than once (the panel marks those). */
export function recentOutingsText(outings: readonly RecentOuting[]): {
  text: string;
  busy: boolean;
} {
  if (!outings.length) return { text: `直近${RECENT_OUTING_DAYS}日 登板なし`, busy: false };
  const sorted = [...outings].sort((first, second) => first.daysAgo - second.daysAgo);
  const parts = sorted.map(
    (outing) => `${DAY_LABEL[outing.daysAgo] ?? `${outing.daysAgo}日前`}${outing.pitches}球`,
  );
  return {
    text: `直近${RECENT_OUTING_DAYS}日 ${parts.join('・')}`,
    busy: sorted[0]!.daysAgo === 1 || sorted.length >= 2,
  };
}

/** Each pitcher's outings in the RECENT_OUTING_DAYS calendar days before `date`, from
 * the box scores (a game later than `date`, or on the same day, is not counted). */
export function recentOutingsBefore(
  boxes: Iterable<{
    gameId: string;
    date: string;
    pitcherLines: readonly { playerId: string; pitches: number }[];
  }>,
  gameId: string,
  date: string,
  daysBetween: (first: string, second: string) => number,
): Map<string, RecentOuting[]> {
  const found = new Map<string, RecentOuting[]>();
  for (const box of boxes) {
    if (box.gameId === gameId || box.date >= date) continue;
    const daysAgo = daysBetween(box.date, date);
    if (daysAgo < 1 || daysAgo > RECENT_OUTING_DAYS) continue;
    for (const line of box.pitcherLines) {
      const outings = found.get(line.playerId) ?? [];
      outings.push({ daysAgo, pitches: line.pitches });
      found.set(line.playerId, outings);
    }
  }
  return found;
}
