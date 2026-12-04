// 続いている物語: the threads a season carries for weeks — a club's run of wins or losses, a
// hitting streak, innings without a run, a slump, a chase for a round number — each told in a
// sentence of fact from the schedule, the streak ledger and the season's totals.
import { TINFO } from '../data';
import type { StreakLedger } from './streaks';
import type { AccumulatedStats, ScheduleGame, StandingRecord, TeamKey, Teams } from './types';

export type StorylineKind =
  'winStreak' | 'loseStreak' | 'hittingStreak' | 'scoreless' | 'slump' | 'chase';

export interface Storyline {
  id: string;
  kind: StorylineKind;
  teamKey: TeamKey;
  playerId?: string;
  /** A short headline: 巨人 7連勝, 山田 18試合連続安打. */
  title: string;
  /** One sentence of fact. */
  detail: string;
  /** How much it matters, for ordering. */
  weight: number;
}

export const STORYLINE_BALANCE = {
  teamStreak: 5,
  hittingStreak: 12,
  /** Outs: 20 innings. */
  scorelessOuts: 60,
  slumpAtBats: 20,
  /** A slump is told for a player with this many plate appearances this season. */
  slumpMinimumPa: 120,
  /** A chase is told from the season's second half, for a pace at the target, within this
   * many of it. */
  chaseMinimumTeamGames: 72,
  chaseGap: { hr: 12, sb: 12, w: 5, sv: 10 },
  fullSeasonGames: 143,
  chases: {
    hr: [30, 40, 50],
    sb: [30, 40, 50],
    w: [15, 20],
    sv: [30, 40],
  },
} as const;

const shortDate = (date: string) => {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日`;
};

/** Each club's current run of wins or losses; a draw neither extends nor ends one. */
export function teamStreaks(
  schedule: readonly ScheduleGame[],
): Partial<Record<TeamKey, { kind: 'win' | 'lose'; count: number; since: string }>> {
  const byTeam = new Map<TeamKey, ScheduleGame[]>();
  for (const game of schedule) {
    if (!game.played || game.hs === null || game.as === null) continue;
    for (const key of [game.homeKey, game.awayKey]) {
      const list = byTeam.get(key) ?? [];
      list.push(game);
      byTeam.set(key, list);
    }
  }
  const result: Partial<Record<TeamKey, { kind: 'win' | 'lose'; count: number; since: string }>> =
    {};
  for (const [teamKey, games] of byTeam) {
    const ordered = games.sort(
      (first, second) =>
        second.date.localeCompare(first.date) ||
        (second.doubleHeaderGame ?? 0) - (first.doubleHeaderGame ?? 0),
    );
    let kind: 'win' | 'lose' | null = null;
    let count = 0;
    let since = '';
    for (const game of ordered) {
      if (game.hs === game.as) continue;
      const won = (game.homeKey === teamKey) === game.hs! > game.as!;
      const outcome = won ? 'win' : 'lose';
      if (kind && outcome !== kind) break;
      kind = outcome;
      count += 1;
      since = game.date;
    }
    if (kind && count > 0) result[teamKey] = { kind, count, since };
  }
  return result;
}

export interface StorylineInput {
  schedule: readonly ScheduleGame[];
  standings: Partial<Record<TeamKey, StandingRecord>>;
  teams: Teams;
  seasonStats: AccumulatedStats;
  streaks: StreakLedger | null | undefined;
  /** The user's club and followed players come first. */
  playerTeam?: TeamKey | null;
  favorites?: readonly string[];
}

/** The season's ongoing threads, the user's own first, then by how much they matter. */
export function buildStorylines(input: StorylineInput): Storyline[] {
  const balance = STORYLINE_BALANCE;
  const stories: Storyline[] = [];
  const onRoster = new Map<string, TeamKey>();
  for (const [teamKey, team] of Object.entries(input.teams) as Array<[TeamKey, Teams[TeamKey]]>)
    for (const player of [...team.fielders, ...team.pitchers]) onRoster.set(player.id, teamKey);

  for (const [teamKey, streak] of Object.entries(teamStreaks(input.schedule)) as Array<
    [TeamKey, { kind: 'win' | 'lose'; count: number; since: string }]
  >) {
    if (streak.count < balance.teamStreak) continue;
    const club = TINFO[teamKey];
    const win = streak.kind === 'win';
    stories.push({
      id: `team:${teamKey}:${streak.kind}`,
      kind: win ? 'winStreak' : 'loseStreak',
      teamKey,
      title: `${club.ab} ${streak.count}${win ? '連勝' : '連敗'}`,
      detail: `${shortDate(streak.since)}から${streak.count}試合続けて${win ? '勝っている' : '敗れている'}（引き分けを除く）。`,
      weight: streak.count * 10,
    });
  }

  const ledger = input.streaks;
  if (ledger) {
    for (const [playerId, entry] of Object.entries(ledger.hitting)) {
      if (entry.count < balance.hittingStreak || !onRoster.has(playerId)) continue;
      stories.push({
        id: `hit:${playerId}`,
        kind: 'hittingStreak',
        teamKey: entry.teamKey,
        playerId,
        title: `${entry.playerName} ${entry.count}試合連続安打`,
        detail: `${shortDate(entry.since)}から${entry.count}試合続けて安打を放っている。`,
        weight: entry.count * 4,
      });
    }
    for (const [playerId, entry] of Object.entries(ledger.scoreless)) {
      if (entry.count < balance.scorelessOuts || !onRoster.has(playerId)) continue;
      const innings = Math.floor(entry.count / 3);
      const thirds = entry.count % 3;
      stories.push({
        id: `scoreless:${playerId}`,
        kind: 'scoreless',
        teamKey: entry.teamKey,
        playerId,
        title: `${entry.playerName} ${innings}${thirds ? `回${thirds}/3` : 'イニング'}連続無失点`,
        detail: `${shortDate(entry.since)}の登板から失点していない。`,
        weight: innings * 2,
      });
    }
    for (const [playerId, entry] of Object.entries(ledger.hitless)) {
      if (entry.count < balance.slumpAtBats || !onRoster.has(playerId)) continue;
      const stats = input.seasonStats[playerId];
      if (stats?.type !== 'bat' || stats.pa < balance.slumpMinimumPa) continue;
      // Another club's slump is told only when it is a long one.
      const followed =
        entry.teamKey === input.playerTeam || Boolean(input.favorites?.includes(playerId));
      if (!followed && entry.count < balance.slumpAtBats * 1.5) continue;
      stories.push({
        id: `slump:${playerId}`,
        kind: 'slump',
        teamKey: entry.teamKey,
        playerId,
        title: `${entry.playerName} ${entry.count}打数安打なし`,
        detail: `${shortDate(entry.since)}の試合から安打が出ていない。`,
        weight: entry.count / 2,
      });
    }
  }

  // Round numbers within reach: a pace at the target after enough games.
  // The headline's word and the count's unit: 40本塁打へ, ここまで36本. A chase is told in the
  // season's second half, for the highest round number the pace reaches, while it is within
  // reach; one per player, the likeliest.
  const words = {
    hr: ['本塁打', '本'],
    sb: ['盗塁', '盗塁'],
    w: ['勝', '勝'],
    sv: ['セーブ', 'セーブ'],
  } as const;
  for (const [playerId, teamKey] of onRoster) {
    const stats = input.seasonStats[playerId];
    const record = input.standings[teamKey];
    if (!stats || !record || record.g < balance.chaseMinimumTeamGames) continue;
    const remaining = Math.max(0, balance.fullSeasonGames - record.g);
    if (remaining === 0) continue;
    const metrics = (stats.type === 'bat' ? ['hr', 'sb'] : ['w', 'sv']) as Array<
      keyof typeof balance.chases
    >;
    let best: Storyline | null = null;
    for (const metric of metrics) {
      const current = (stats as unknown as Record<string, number>)[metric] ?? 0;
      const pace = Math.round((current / record.g) * balance.fullSeasonGames);
      const target = [...balance.chases[metric]]
        .reverse()
        .find(
          (value) =>
            value > current && value <= pace && value - current <= balance.chaseGap[metric],
        );
      if (!target) continue;
      const [word, unit] = words[metric];
      const story: Storyline = {
        id: `chase:${playerId}:${metric}:${target}`,
        kind: 'chase',
        teamKey,
        playerId,
        title: `${stats.name} ${target}${word}へ`,
        detail: `ここまで${current}${unit}、あと${target - current}。残り${remaining}試合で${pace}${unit}ペース。`,
        weight: target / 2 + (target - current <= 3 ? 10 : 0),
      };
      if (!best || story.weight > best.weight) best = story;
    }
    if (best) stories.push(best);
  }

  const own = (story: Storyline) =>
    (story.teamKey === input.playerTeam ? 40 : 0) +
    (story.playerId && input.favorites?.includes(story.playerId) ? 30 : 0);
  return stories.sort(
    (first, second) =>
      second.weight + own(second) - (first.weight + own(first)) ||
      first.id.localeCompare(second.id),
  );
}
