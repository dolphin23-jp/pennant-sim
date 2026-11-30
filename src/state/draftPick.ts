import { hasPositionAptitude } from '../engine';
import type { Player, Team } from '../engine';
import { potentialOverall } from './draftBoard';
import { playerOverall } from './offseasonView';

/**
 * 以降を自動指名 for the user's club. CPU clubs draft by their own needs (cpuDraftPick,
 * which first narrows the pool to pitchers or fielders by the roster counts their pre-draft
 * cuts plan for); the user's club makes no such cuts, so those counts would steer it at
 * random. The user's picks instead follow the two numbers the draft board shows: the best
 * blend of 総合 (ability now) and 潜在 (ability at his ceiling), with a small lean toward a
 * spot the club is thin at.
 */
export const AUTO_DRAFT_BALANCE = {
  /** Weight of 総合 in the blend; 潜在 takes the rest. */
  overallWeight: 0.5,
  /** Points added for a prospect at a thin spot (the blend is on the OVR scale). */
  needBonus: 3,
  /** Thin: fewer pitchers than this, fewer starting pitchers than this (for a starter)... */
  thinPitchers: 26,
  thinStarters: 6,
  /** ...or fewer fielders than this who can play his position. */
  thinPosition: 2,
} as const;

/** Whether the club is short of players like him. */
export function draftNeed(team: Team, prospect: Player): boolean {
  const balance = AUTO_DRAFT_BALANCE;
  if (prospect.isP)
    return (
      team.pitchers.length < balance.thinPitchers ||
      (prospect.role === '先発' &&
        team.pitchers.filter((pitcher) => pitcher.role === '先発').length < balance.thinStarters)
    );
  const position = prospect.pos;
  if (!position) return false;
  return (
    team.fielders.filter((fielder) => hasPositionAptitude(fielder, position)).length <
    balance.thinPosition
  );
}

/** The blend of 総合 and 潜在 the auto-pick ranks prospects by, plus the need lean. */
export function autoDraftScore(team: Team, prospect: Player): number {
  const balance = AUTO_DRAFT_BALANCE;
  return (
    balance.overallWeight * playerOverall(prospect) +
    (1 - balance.overallWeight) * potentialOverall(prospect) +
    (draftNeed(team, prospect) ? balance.needBonus : 0)
  );
}

/** The prospect 以降を自動指名 takes for the user's club: the highest autoDraftScore, the
 * earlier one in the pool on a tie. */
export function userAutoDraftPick(team: Team, prospects: readonly Player[]): Player | undefined {
  let best: Player | undefined;
  let bestScore = -Infinity;
  for (const prospect of prospects) {
    const score = autoDraftScore(team, prospect);
    if (score > bestScore) {
      best = prospect;
      bestScore = score;
    }
  }
  return best;
}
