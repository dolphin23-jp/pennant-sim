// 中期計画: the owner's three-year plan for the club, set beside the yearly goal. A results
// plan (CS, the pennant, 日本一) for a club that can contend, a 生え抜き or young core for one
// that has to build. Met in any of its three seasons, it earns trust and budget; missed by
// the last, it costs trust. A new plan follows when one ends.
import { CENTRAL, PACIFIC } from '../data';
import { difficultyRules, type Difficulty } from './difficulty';
import { teamStrength } from './draft';
import { hashSeed, seededRandom } from './random';
import { calcOVR, effectiveOVR } from './ratings';
import type { AccumulatedStats, Player, Team, TeamKey, Teams } from './types';

export type MidTermGoalKind = 'climax' | 'pennant' | 'japanSeries' | 'homegrownCore' | 'youthCore';

export type MidTermResult = 'achieved' | 'failed' | 'abandoned';

export interface MidTermGoal {
  kind: MidTermGoalKind;
  teamKey: TeamKey;
  /** The plan's first and last seasons. */
  fromYear: number;
  toYear: number;
  /** Set when the plan ends: met, missed, or cut short by the manager's dismissal. */
  result?: MidTermResult;
  settledYear?: number;
}

export const MID_TERM_YEARS = 3;

export const MID_TERM_BALANCE = {
  /**
   * 主力 of the club's own: at least this many regulars who began their careers there. A club
   * has some 16 to 24 regulars a season, about 11 of them its own: 12 is met by a little
   * under half of club-seasons, so the plan asks for a lean on the club's own players.
   */
  homegrownCoreTarget: 12,
  /** 若手の主力: regulars this young or younger. About 3 or 4 a club; 5 asks for playing
   * time given to the young (met by about a quarter of club-seasons). */
  youthCoreTarget: 5,
  youthMaxAge: 25,
  /** A regular: a position player in this many games, a starter with this many outs, or a
   * reliever in this many games. */
  regularFielderGames: 100,
  regularPitcherOuts: 300,
  regularRelieverGames: 40,
  /** The owner's response when the plan ends (scaled by the difficulty's trust scales). */
  achievedTrust: 10,
  failedTrust: -8,
  /** Added to the next budget decision when the plan is met. */
  achievedBudget: 0.02,
} as const;

export const MID_TERM_LABEL: Record<MidTermGoalKind, string> = {
  climax: '3年以内にCS進出',
  pennant: '3年以内にリーグ優勝',
  japanSeries: '3年以内に日本一',
  homegrownCore: '生え抜きを主力に',
  youthCore: '若手の主力を育てる',
};

/** What the plan asks, in one line for the notices and the manager's page. */
export function midTermDetail(goal: Pick<MidTermGoal, 'kind'>): string {
  switch (goal.kind) {
    case 'climax':
      return 'リーグ3位以内に入る';
    case 'pennant':
      return 'リーグ優勝を果たす';
    case 'japanSeries':
      return '日本シリーズを制する';
    case 'homegrownCore':
      return `生え抜きの主力を${MID_TERM_BALANCE.homegrownCoreTarget}人以上そろえる`;
    case 'youthCore':
      return `${MID_TERM_BALANCE.youthMaxAge}歳以下の主力を${MID_TERM_BALANCE.youthCoreTarget}人以上育てる`;
  }
}

const leagueOf = (team: TeamKey) => (CENTRAL.includes(team) ? CENTRAL : PACIFIC);

/** Before a season: the players likely to be its regulars, by OVR (eight fielders, five
 * starters, five relievers). */
export function likelyRegulars(team: Team): Player[] {
  const best = (players: Player[], count: number, ovr: (player: Player) => number) =>
    [...players].sort((first, second) => ovr(second) - ovr(first)).slice(0, count);
  return [
    ...best(team.fielders, 8, (player) => effectiveOVR(player, player.pos)),
    ...best(
      team.pitchers.filter((player) => player.role === '先発'),
      5,
      (player) => calcOVR(player),
    ),
    ...best(
      team.pitchers.filter((player) => player.role !== '先発'),
      5,
      (player) => calcOVR(player),
    ),
  ];
}

/**
 * 7b: whether a count plan would already be met by the roster as it stands (its likely
 * regulars within one of the target): the owner does not set a plan the club meets on
 * opening day. (Before, 生え抜きを主力に was often met in its first season: the fictional
 * history keeps most players at the club that drafted them, so a new world's rosters are
 * mostly the clubs' own.)
 */
export function countPlanAlreadyMet(
  kind: 'homegrownCore' | 'youthCore',
  team: Team,
  teamKey: TeamKey,
): boolean {
  const regulars = likelyRegulars(team);
  const count =
    kind === 'homegrownCore'
      ? regulars.filter((player) => isHomegrown(player, teamKey)).length
      : regulars.filter((player) => player.age <= MID_TERM_BALANCE.youthMaxAge).length;
  const target =
    kind === 'homegrownCore'
      ? MID_TERM_BALANCE.homegrownCoreTarget
      : MID_TERM_BALANCE.youthCoreTarget;
  return count >= target - 1;
}

/**
 * The plan the owner sets for `teamKey` from `fromYear`: by where its roster ranks in the
 * league, drawn from the club, the year and the world (the same plan on every reload). A
 * count plan the roster already meets gives way to the other count plan, or to the results
 * plan for the club's rank.
 */
export function midTermGoalFor(teams: Teams, teamKey: TeamKey, fromYear: number): MidTermGoal {
  const ranked = [...leagueOf(teamKey)].sort(
    (first, second) => teamStrength(teams[second]) - teamStrength(teams[first]),
  );
  const rank = ranked.indexOf(teamKey) + 1;
  const draw = seededRandom(hashSeed(`mid-term:${teamKey}:${fromYear}`))();
  const drawn: MidTermGoalKind =
    rank <= 2
      ? 'japanSeries'
      : rank <= 4
        ? draw < 0.6
          ? 'pennant'
          : 'homegrownCore'
        : draw < 0.5
          ? 'climax'
          : draw < 0.75
            ? 'youthCore'
            : 'homegrownCore';
  const team = teams[teamKey];
  const met = (kind: 'homegrownCore' | 'youthCore') =>
    Boolean(team) && countPlanAlreadyMet(kind, team, teamKey);
  const results: MidTermGoalKind = rank <= 4 ? 'pennant' : 'climax';
  const other = (kind: 'homegrownCore' | 'youthCore') =>
    kind === 'homegrownCore' ? 'youthCore' : 'homegrownCore';
  const kind: MidTermGoalKind =
    drawn === 'homegrownCore' || drawn === 'youthCore'
      ? !met(drawn)
        ? drawn
        : rank > 4 && !met(other(drawn))
          ? other(drawn)
          : results
      : drawn;
  return { kind, teamKey, fromYear, toYear: fromYear + MID_TERM_YEARS - 1 };
}

/**
 * Whether the player is 生え抜き at `teamKey`: drafted or first signed there, never a market
 * signing or a foreign player. A player from before origins were kept counts when nothing
 * says he came from elsewhere.
 */
export function isHomegrown(player: Player, teamKey: TeamKey): boolean {
  if (player.foreignProfile) return false;
  if (player.signedVia && player.signedVia !== '育成から支配下登録') return false;
  if (player.originTeam) return player.originTeam === teamKey;
  return player.tk === teamKey;
}

/** The club's regulars this season, from the season's totals. */
export function seasonRegulars(team: Team, stats: AccumulatedStats): Player[] {
  const balance = MID_TERM_BALANCE;
  return [...team.fielders, ...team.pitchers].filter((player) => {
    const line = stats[player.id];
    if (!line) return false;
    if (line.type === 'bat') return !player.isP && line.g >= balance.regularFielderGames;
    return line.ip3 >= balance.regularPitcherOuts || line.g >= balance.regularRelieverGames;
  });
}

/** How far a count plan has got this season (null for a results plan). */
export function midTermProgress(
  goal: Pick<MidTermGoal, 'kind' | 'teamKey'>,
  team: Team,
  stats: AccumulatedStats,
): { count: number; target: number } | null {
  if (goal.kind === 'homegrownCore')
    return {
      count: seasonRegulars(team, stats).filter((player) => isHomegrown(player, goal.teamKey))
        .length,
      target: MID_TERM_BALANCE.homegrownCoreTarget,
    };
  if (goal.kind === 'youthCore')
    return {
      count: seasonRegulars(team, stats).filter(
        (player) => player.age <= MID_TERM_BALANCE.youthMaxAge,
      ).length,
      target: MID_TERM_BALANCE.youthCoreTarget,
    };
  return null;
}

export interface MidTermSeason {
  year: number;
  finalRank: number;
  /** The club won the Japan Series. */
  champion: boolean;
}

/**
 * The plan at the end of a season: met this season, missed at its last, or still running
 * (null). A season outside the plan settles nothing.
 */
export function settleMidTermGoal(
  goal: MidTermGoal,
  season: MidTermSeason,
  team: Team,
  stats: AccumulatedStats,
): Exclude<MidTermResult, 'abandoned'> | null {
  if (goal.result || season.year < goal.fromYear || season.year > goal.toYear) return null;
  const progress = midTermProgress(goal, team, stats);
  const met =
    goal.kind === 'climax'
      ? season.finalRank <= 3
      : goal.kind === 'pennant'
        ? season.finalRank === 1
        : goal.kind === 'japanSeries'
          ? season.champion
          : Boolean(progress && progress.count >= progress.target);
  if (met) return 'achieved';
  return season.year >= goal.toYear ? 'failed' : null;
}

/** The trust the plan's end moves, at the difficulty. */
export function midTermTrustChange(
  result: Exclude<MidTermResult, 'abandoned'>,
  difficulty: Difficulty | undefined,
): number {
  const rules = difficultyRules(difficulty);
  return result === 'achieved'
    ? Math.round(MID_TERM_BALANCE.achievedTrust * rules.trustGainScale)
    : Math.round(MID_TERM_BALANCE.failedTrust * rules.trustLossScale);
}
