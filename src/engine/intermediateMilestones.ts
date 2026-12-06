import { dateWhenReached } from './achievementDates';
import type { GameBoxScore } from './boxScore';
import { CENTRAL, PACIFIC } from '../data';
import { mlbMilestoneValue } from './mlb';
import { holdPoints } from './statsFormat';
import type { AccumulatedStats, Player, PlayerStats, TeamKey, Teams } from './types';

export interface IntermediateMilestoneDef {
  id: string;
  kind: 'bat' | 'pit';
  unit: string;
  thresholds: readonly number[];
  countdownWindow: number;
  read: (stats: PlayerStats) => number;
  formatLabel: (threshold: number) => string;
}

export interface CrossedIntermediateMilestone {
  id: string;
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  threshold: number;
  label: string;
  valueAfter: number;
  year: number;
  date: string;
}

export interface UpcomingMilestoneCountdown {
  id: string;
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  target: number;
  current: number;
  remaining: number;
  label: string;
  unit: string;
}

/**
 * Intermediate career landmarks that complement `MILESTONE_DEFINITIONS` in `achievements.ts`
 * without altering canonical Hall-of-Fame / Meikyukai achievement thresholds.
 */
export const INTERMEDIATE_MILESTONE_DEFS: readonly IntermediateMilestoneDef[] = [
  {
    id: 'career-hits-mid',
    kind: 'bat',
    unit: '安打',
    thresholds: [1000, 1500],
    countdownWindow: 25,
    read: (s) => (s.type === 'bat' ? s.h : 0),
    formatLabel: (n) => `通算${n}安打`,
  },
  {
    id: 'career-hr-mid',
    kind: 'bat',
    unit: '本',
    thresholds: [100, 150, 200, 250, 300, 350],
    countdownWindow: 8,
    read: (s) => (s.type === 'bat' ? s.hr : 0),
    formatLabel: (n) => `通算${n}本塁打`,
  },
  {
    id: 'career-rbi-mid',
    kind: 'bat',
    unit: '打点',
    thresholds: [500, 1000],
    countdownWindow: 20,
    read: (s) => (s.type === 'bat' ? s.rbi : 0),
    formatLabel: (n) => `通算${n}打点`,
  },
  {
    id: 'career-sb-mid',
    kind: 'bat',
    unit: '盗塁',
    thresholds: [100, 200, 250],
    countdownWindow: 8,
    read: (s) => (s.type === 'bat' ? s.sb : 0),
    formatLabel: (n) => `通算${n}盗塁`,
  },
  {
    id: 'career-games-bat',
    kind: 'bat',
    unit: '試合',
    thresholds: [1000, 1500, 2000],
    countdownWindow: 15,
    read: (s) => (s.type === 'bat' ? s.g : 0),
    formatLabel: (n) => `通算${n}試合出場`,
  },
  {
    id: 'career-wins-mid',
    kind: 'pit',
    unit: '勝',
    thresholds: [100, 150],
    countdownWindow: 4,
    read: (s) => (s.type === 'pit' ? s.w : 0),
    formatLabel: (n) => `通算${n}勝`,
  },
  {
    id: 'career-hp-mid',
    kind: 'pit',
    unit: 'HP',
    thresholds: [100, 150, 200],
    countdownWindow: 6,
    read: (s) => (s.type === 'pit' ? holdPoints(s) : 0),
    formatLabel: (n) => `通算${n}HP`,
  },
  {
    id: 'career-saves-mid',
    kind: 'pit',
    unit: 'S',
    thresholds: [100, 150, 200],
    countdownWindow: 6,
    read: (s) => (s.type === 'pit' ? s.sv : 0),
    formatLabel: (n) => `通算${n}セーブ`,
  },
  {
    id: 'career-k-mid',
    kind: 'pit',
    unit: '奪三振',
    thresholds: [1000, 1500, 2000],
    countdownWindow: 30,
    read: (s) => (s.type === 'pit' ? s.k : 0),
    formatLabel: (n) => `通算${n}奪三振`,
  },
  {
    id: 'career-games-pit',
    kind: 'pit',
    unit: '登板',
    thresholds: [500, 700],
    countdownWindow: 12,
    read: (s) => (s.type === 'pit' ? s.g : 0),
    formatLabel: (n) => `通算${n}試合登板`,
  },
];

function buildPlayerLookup(teams: Teams): Map<string, { player: Player; teamKey: TeamKey }> {
  const map = new Map<string, { player: Player; teamKey: TeamKey }>();
  for (const key of [...CENTRAL, ...PACIFIC]) {
    const team = teams[key];
    for (const p of [...team.pitchers, ...team.fielders]) {
      map.set(p.id, { player: p, teamKey: key });
    }
  }
  return map;
}

/** 通算2000安打 as 日米通算2000安打 when the count takes in MLB seasons. */
const nichibei = (label: string, mlbValue: number): string =>
  mlbValue > 0 ? `日米${label}` : label;

export function detectCrossedIntermediateMilestones(
  beforeTotal: AccumulatedStats,
  afterTotal: AccumulatedStats,
  teams: Teams,
  year: number,
  date: string,
  /** Every game the advance played, in order, to date each milestone to its game. */
  boxes: readonly GameBoxScore[] = [],
): CrossedIntermediateMilestone[] {
  const lookup = buildPlayerLookup(teams);
  const results: CrossedIntermediateMilestone[] = [];

  for (const [playerId, afterLine] of Object.entries(afterTotal)) {
    const found = lookup.get(playerId);
    if (!found) continue;
    const beforeLine = beforeTotal[playerId];
    for (const def of INTERMEDIATE_MILESTONE_DEFS) {
      if (def.kind !== afterLine.type) continue;
      // 7d: a player back from MLB counts the seasons there too (日米通算).
      const mlbVal = mlbMilestoneValue(found.player, def.kind, def.read);
      const prevVal = (beforeLine ? def.read(beforeLine) : 0) + mlbVal;
      const nextVal = def.read(afterLine) + mlbVal;
      if (nextVal <= prevVal) continue;
      for (const threshold of def.thresholds) {
        if (prevVal < threshold && nextVal >= threshold) {
          results.push({
            id: `${def.id}:${playerId}:${threshold}`,
            playerId,
            playerName: found.player.name,
            teamKey: found.teamKey,
            threshold,
            label: nichibei(def.formatLabel(threshold), mlbVal),
            valueAfter: nextVal,
            year,
            date:
              dateWhenReached(boxes, playerId, beforeLine, def.read, threshold - mlbVal) ?? date,
          });
        }
      }
    }
  }

  return results;
}

export function buildUpcomingCareerMilestoneWatch(
  teams: Teams,
  careerTotal: AccumulatedStats,
  playerTeam: TeamKey,
  favorites?: ReadonlySet<string>,
): UpcomingMilestoneCountdown[] {
  const watch: UpcomingMilestoneCountdown[] = [];
  const targetPlayers: Array<{ player: Player; teamKey: TeamKey }> = [];
  for (const key of [...CENTRAL, ...PACIFIC]) {
    const team = teams[key];
    for (const p of [...team.pitchers, ...team.fielders]) {
      if (key === playerTeam || favorites?.has(p.id)) {
        targetPlayers.push({ player: p, teamKey: key });
      }
    }
  }

  for (const { player, teamKey } of targetPlayers) {
    const stats = careerTotal[player.id];
    if (!stats) continue;
    for (const def of INTERMEDIATE_MILESTONE_DEFS) {
      if (def.kind !== stats.type) continue;
      const mlbVal = mlbMilestoneValue(player, def.kind, def.read);
      const current = def.read(stats) + mlbVal;
      const nextThreshold = def.thresholds.find((t) => t > current);
      if (!nextThreshold) continue;
      const remaining = nextThreshold - current;
      if (remaining > 0 && remaining <= def.countdownWindow) {
        watch.push({
          id: `${def.id}:${player.id}:${nextThreshold}`,
          playerId: player.id,
          playerName: player.name,
          teamKey,
          target: nextThreshold,
          current,
          remaining,
          label: nichibei(def.formatLabel(nextThreshold), mlbVal),
          unit: def.unit,
        });
      }
    }
  }

  return watch.sort((a, b) => a.remaining - b.remaining || b.target - a.target).slice(0, 4);
}

/** The career marks a player card shows as badges (通算2000安打達成), and the most of each
 * one game can bring (`reach`): 8a stops a skip when one is that close. */
export const CAREER_MILESTONE_MARKS: ReadonlyArray<{
  id: string;
  unit: string;
  kind: 'bat' | 'pit';
  thresholds: readonly number[];
  read: (s: PlayerStats) => number;
  reach: number;
  formatLabel: (n: number) => string;
}> = [
  {
    id: 'career-hits',
    unit: '安打',
    kind: 'bat',
    thresholds: [1000, 1500, 2000, 2500, 3000],
    read: (s) => (s.type === 'bat' ? s.h : 0),
    reach: 2,
    formatLabel: (n) => `${n}安打`,
  },
  {
    id: 'career-hr',
    unit: '本',
    kind: 'bat',
    thresholds: [100, 150, 200, 250, 300, 400, 500],
    read: (s) => (s.type === 'bat' ? s.hr : 0),
    reach: 1,
    formatLabel: (n) => `${n}本塁打`,
  },
  {
    id: 'career-rbi',
    unit: '打点',
    kind: 'bat',
    thresholds: [500, 1000, 1500],
    read: (s) => (s.type === 'bat' ? s.rbi : 0),
    reach: 3,
    formatLabel: (n) => `${n}打点`,
  },
  {
    id: 'career-sb',
    unit: '盗塁',
    kind: 'bat',
    thresholds: [100, 200, 300],
    read: (s) => (s.type === 'bat' ? s.sb : 0),
    reach: 1,
    formatLabel: (n) => `${n}盗塁`,
  },
  {
    id: 'career-games-bat',
    unit: '試合',
    kind: 'bat',
    thresholds: [1000, 1500, 2000],
    read: (s) => (s.type === 'bat' ? s.g : 0),
    reach: 1,
    formatLabel: (n) => `${n}試合出場`,
  },
  {
    id: 'career-wins',
    unit: '勝',
    kind: 'pit',
    thresholds: [100, 150, 200],
    read: (s) => (s.type === 'pit' ? s.w : 0),
    reach: 1,
    formatLabel: (n) => `${n}勝`,
  },
  {
    id: 'career-hp',
    unit: 'HP',
    kind: 'pit',
    thresholds: [100, 150, 200, 250],
    read: (s) => (s.type === 'pit' ? holdPoints(s) : 0),
    reach: 1,
    formatLabel: (n) => `${n}HP`,
  },
  {
    id: 'career-saves',
    unit: 'S',
    kind: 'pit',
    thresholds: [100, 150, 200, 250],
    read: (s) => (s.type === 'pit' ? s.sv : 0),
    reach: 1,
    formatLabel: (n) => `${n}セーブ`,
  },
  {
    id: 'career-k',
    unit: '奪三振',
    kind: 'pit',
    thresholds: [1000, 1500, 2000],
    read: (s) => (s.type === 'pit' ? s.k : 0),
    reach: 6,
    formatLabel: (n) => `${n}奪三振`,
  },
  {
    id: 'career-games-pit',
    unit: '登板',
    kind: 'pit',
    thresholds: [500, 700],
    read: (s) => (s.type === 'pit' ? s.g : 0),
    reach: 1,
    formatLabel: (n) => `${n}登板`,
  },
];

/**
 * Badges of all highest reached intermediate or major career milestones for a player's career card.
 */
export function playerReachedMilestoneBadges(stats: PlayerStats | undefined): string[] {
  if (!stats) return [];
  const badges: string[] = [];
  for (const def of CAREER_MILESTONE_MARKS) {
    if (def.kind !== stats.type) continue;
    const val = def.read(stats);
    const highest = [...def.thresholds].reverse().find((t) => val >= t);
    if (highest) badges.push(`通算${def.formatLabel(highest)}達成`);
  }
  return badges;
}

export interface MilestoneWithinReach {
  /** Stable per player and mark, so a skip can tell one already near when it started. */
  id: string;
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  label: string;
  remaining: number;
  unit: string;
}

/**
 * 8a: career marks (CAREER_MILESTONE_MARKS, 日米 counted) that the user's club's players and
 * the favourites could reach in their next game. The career line is read as `careerStart`
 * plus what `seasonNow` added over `seasonStart`, so a skip in progress can ask it while the
 * season's stats are still its own.
 */
export function careerMilestonesWithinReach(
  teams: Teams,
  careerStart: AccumulatedStats,
  seasonStart: AccumulatedStats,
  seasonNow: AccumulatedStats,
  playerTeam: TeamKey,
  favorites?: ReadonlySet<string>,
): MilestoneWithinReach[] {
  const within: MilestoneWithinReach[] = [];
  for (const key of [...CENTRAL, ...PACIFIC]) {
    const team = teams[key];
    for (const player of [...team.pitchers, ...team.fielders]) {
      if (key !== playerTeam && !favorites?.has(player.id)) continue;
      const career = careerStart[player.id];
      const now = seasonNow[player.id];
      const type = career?.type ?? now?.type;
      if (!type) continue;
      const before = seasonStart[player.id];
      for (const mark of CAREER_MILESTONE_MARKS) {
        if (mark.kind !== type) continue;
        const read = (stats: PlayerStats | undefined) =>
          stats && stats.type === type ? mark.read(stats) : 0;
        const mlb = mlbMilestoneValue(player, mark.kind, mark.read);
        const current = read(career) + read(now) - read(before) + mlb;
        const next = mark.thresholds.find((threshold) => threshold > current);
        if (next === undefined || next - current > mark.reach) continue;
        within.push({
          id: `${mark.id}:${player.id}:${next}`,
          playerId: player.id,
          playerName: player.name,
          teamKey: key,
          label: nichibei(`通算${mark.formatLabel(next)}`, mlb),
          remaining: next - current,
          unit: mark.unit,
        });
      }
    }
  }
  return within;
}
