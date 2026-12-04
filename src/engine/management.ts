import { CENTRAL, FINANCE_BALANCE, PACIFIC } from '../data';
import { baseBudget, financeOf } from './contracts';
import { difficultyRules, type Difficulty } from './difficulty';
import { teamStrength } from './draft';
import type { MidTermGoal, MidTermGoalKind, MidTermResult } from './midTermPlan';
import { hashSeed, seededRandom } from './random';
import type { Team, TeamKey, Teams } from './types';

/** What the owner asks of the manager for one season, set on opening day. */
export interface SeasonExpectation {
  year: number;
  /** The worst final league rank that still meets the goal. */
  targetRank: number;
  label: string;
  /** Where the club's roster ranks in its league, which the goal is set from. */
  strengthRank: number;
}

/**
 * How far October went. 'climaxFirst' and 'climaxFinal' name the Climax Series round the
 * club went out in; 'climax' is kept for seasons recorded before the rounds were.
 */
export type PostseasonReach =
  'champion' | 'japanSeries' | 'climaxFinal' | 'climaxFirst' | 'climax' | 'none';
export type ManagerGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface ManagerSeason {
  year: number;
  targetRank: number;
  targetLabel: string;
  finalRank: number;
  postseason: PostseasonReach;
  grade: ManagerGrade;
  trustBefore: number;
  trustAfter: number;
  /** Change to next year's budget the owner granted, as a share (0.03 = +3%). */
  budgetChange: number;
  comment: string;
  /** The club managed that season. Missing on seasons recorded before clubs could change:
   * the club of the manager's first tenure. */
  teamKey?: TeamKey;
  /** The owner dismissed the manager after this season. */
  dismissed?: boolean;
  /** The three-year plan that ended with this season, and the trust its end moved (already
   * in trustAfter). */
  midTerm?: { kind: MidTermGoalKind; result: Exclude<MidTermResult, 'abandoned'>; trust: number };
  /** Where the club's payroll ranked in its league at the season's end (1 = the highest). */
  payrollRank?: number;
  /** Every regular that season began their career at the club (生え抜き). */
  homegrownOnly?: boolean;
  /** No regular that season was a foreign player. */
  foreignFree?: boolean;
  /** The difficulty the whole season was played at; missing when it changed mid-season. */
  difficulty?: Difficulty;
}

/** One club the manager has led: from the first season to the last (open while still there). */
export interface ManagerTenure {
  teamKey: TeamKey;
  fromYear: number;
  toYear?: number;
  /** The tenure ended with the owner's dismissal. */
  dismissed?: boolean;
}

/** The owner let the manager go after `year`; the clubs that offer the job, until one is taken. */
export interface ManagerDismissal {
  year: number;
  teamKey: TeamKey;
  offers: TeamKey[];
}

export interface ManagerRecord {
  /** The owner's trust in the manager, 0 to 100. */
  trust: number;
  expectation: SeasonExpectation | null;
  history: ManagerSeason[];
  /** The game's difficulty; a save from before it plays at ふつう. */
  difficulty?: Difficulty;
  /** Every club led, oldest first. Missing on saves from before clubs could change: one
   * tenure at the user's club (see managerTenures). */
  tenures?: ManagerTenure[];
  /** Set while the manager, just dismissed, has not yet taken a new job. */
  dismissal?: ManagerDismissal;
  /** The three-year plan running now; missing between one plan's end and the next one's
   * start (set with the coming season's goal), and on saves from before plans. */
  midTerm?: MidTermGoal;
  /** Plans ended, oldest first. */
  midTermHistory?: MidTermGoal[];
  /** The season the difficulty was last changed in mid-season (that season counts at none). */
  difficultyChangedYear?: number;
}

export const INITIAL_TRUST = 60;
/** The trust a new club's owner starts a dismissed manager on: a second chance, not a blank
 * cheque. */
export const REHIRE_TRUST = 50;
/** How close to the dismissal line trust has to fall for the owner to warn the manager. */
export const DISMISSAL_WARNING_MARGIN = 15;
/** How many clubs offer a dismissed manager the job. */
export const JOB_OFFER_COUNT = 3;

/** Goals by where the roster ranks in its six-club league. */
const GOALS: Record<number, { targetRank: number; label: string }> = {
  1: { targetRank: 1, label: 'リーグ優勝' },
  2: { targetRank: 3, label: 'CS進出' },
  3: { targetRank: 3, label: 'CS進出' },
  4: { targetRank: 3, label: 'Aクラス入り' },
  5: { targetRank: 4, label: '4位以上' },
  6: { targetRank: 5, label: '最下位脱出' },
};

const leagueOf = (team: TeamKey) => (CENTRAL.includes(team) ? CENTRAL : PACIFIC);

/**
 * The owner's goal for the coming season, from how the roster ranks in its league; at
 * きびしい the owner asks one place higher, at やさしい one place lower.
 */
export function seasonExpectation(
  teams: Teams,
  team: TeamKey,
  year: number,
  difficulty?: Difficulty,
): SeasonExpectation {
  const ranked = [...leagueOf(team)].sort(
    (first, second) => teamStrength(teams[second]) - teamStrength(teams[first]),
  );
  const strengthRank = ranked.indexOf(team) + 1;
  const asked = Math.max(1, Math.min(6, strengthRank + difficultyRules(difficulty).goalShift));
  const goal = GOALS[asked] ?? GOALS[6]!;
  return { year, strengthRank, ...goal };
}

const GRADE_TRUST: Record<ManagerGrade, number> = { S: 15, A: 8, B: 2, C: -8, D: -15 };
const GRADE_BUDGET: Record<ManagerGrade, number> = { S: 0.04, A: 0.02, B: 0, C: -0.02, D: -0.04 };
const POSTSEASON_BONUS: Record<PostseasonReach, number> = {
  champion: 3,
  japanSeries: 2,
  climaxFinal: 0,
  climaxFirst: 0,
  climax: 0,
  none: 0,
};

/** The owner's grade: goal met or missed by how many places, and how far October went. */
export function gradeSeason(
  expectation: Pick<SeasonExpectation, 'targetRank'>,
  finalRank: number,
  postseason: PostseasonReach,
): ManagerGrade {
  const score = expectation.targetRank - finalRank + POSTSEASON_BONUS[postseason];
  if (score >= 3) return 'S';
  if (score >= 1) return 'A';
  if (score === 0) return 'B';
  if (score >= -2) return 'C';
  return 'D';
}

export function trustLabel(trust: number): string {
  if (trust >= 80) return '厚い信頼';
  if (trust >= 60) return '信頼';
  if (trust >= 40) return '様子見';
  if (trust >= 20) return '不満';
  return '解任の危機';
}

function ownerComment(
  grade: ManagerGrade,
  season: { finalRank: number; postseason: PostseasonReach },
) {
  if (season.postseason === 'champion') return '日本一、見事だった。来季も頼む。';
  if (grade === 'S') return '期待をはるかに超える一年だった。補強も惜しまない。';
  if (grade === 'A') return '目標以上の結果だ。この調子で頼む。';
  if (grade === 'B') return '目標は果たした。来季はもう一段上を。';
  if (grade === 'C') return '目標に届かなかった。来季は結果で示してほしい。';
  return season.finalRank === 6
    ? '最下位は受け入れられない。立て直しを求める。'
    : '期待を大きく裏切った。予算は削らせてもらう。';
}

/** The season's evaluation, and the owner's trust after it, at the game's difficulty. */
export function evaluateSeason(
  record: ManagerRecord,
  expectation: SeasonExpectation,
  finalRank: number,
  postseason: PostseasonReach,
): ManagerSeason {
  const rules = difficultyRules(record.difficulty);
  const grade = gradeSeason(expectation, finalRank, postseason);
  const base = GRADE_TRUST[grade];
  const moved = Math.round(base * (base >= 0 ? rules.trustGainScale : rules.trustLossScale));
  const trustAfter = Math.max(0, Math.min(100, record.trust + moved));
  const budgetChange = Math.round((GRADE_BUDGET[grade] + rules.budgetBias) * 1000) / 1000;
  return {
    year: expectation.year,
    targetRank: expectation.targetRank,
    targetLabel: expectation.label,
    finalRank,
    postseason,
    grade,
    trustBefore: record.trust,
    trustAfter,
    budgetChange,
    comment: ownerComment(grade, { finalRank, postseason }),
  };
}

/** The owner's budget decision, kept within the league's usual budget range. */
export function applyOwnerBudget(team: Team, change: number): Team {
  if (!change) return team;
  const finance = financeOf(team);
  const base = baseBudget(team.key);
  const budget = Math.round(
    Math.min(
      base * FINANCE_BALANCE.maximumBudgetShare,
      Math.max(base * FINANCE_BALANCE.minimumBudgetShare, finance.budget * (1 + change)),
    ),
  );
  return { ...team, finance: { ...finance, budget } };
}

export const GRADE_LABEL: Record<ManagerGrade, string> = {
  S: '期待以上',
  A: '好評価',
  B: '合格',
  C: '不満',
  D: '失望',
};

/** Where October ended, as the evaluation and the year's summaries print it. */
export const POSTSEASON_REACH_LABEL: Record<PostseasonReach, string> = {
  champion: '日本一',
  japanSeries: '日本シリーズ敗退',
  climaxFinal: 'CSファイナル敗退',
  climaxFirst: 'CSファースト敗退',
  climax: 'CS進出',
  none: 'CS進出ならず',
};

/** 「リーグ優勝・CSファイナル敗退」「3位・日本一」: the final place, then how far October went. */
export function seasonResultLabel(season: Pick<ManagerSeason, 'finalRank' | 'postseason'>): string {
  const place = season.finalRank === 1 ? 'リーグ優勝' : `${season.finalRank}位`;
  return `${place}・${POSTSEASON_REACH_LABEL[season.postseason]}`;
}

/** Whether a season that leaves the owner's trust at `trust` costs the manager the job. */
export function isDismissal(trust: number, difficulty: Difficulty | undefined): boolean {
  const line = difficultyRules(difficulty).dismissalTrust;
  return line !== null && trust <= line;
}

/**
 * Whether trust is close enough to the dismissal line (or already on or under it, mid-season)
 * for the owner to say so.
 */
export function isDismissalRisk(trust: number, difficulty: Difficulty | undefined): boolean {
  const line = difficultyRules(difficulty).dismissalTrust;
  return line !== null && trust <= line + DISMISSAL_WARNING_MARGIN;
}

/**
 * The clubs the manager has led. A save from before clubs could change has none recorded:
 * one tenure at `playerTeam`, from the first season evaluated (or `startYear`).
 */
export function managerTenures(
  record: Pick<ManagerRecord, 'tenures' | 'history'>,
  playerTeam: TeamKey,
  startYear: number,
): ManagerTenure[] {
  if (record.tenures?.length) return record.tenures;
  return [{ teamKey: playerTeam, fromYear: record.history[0]?.year ?? startYear }];
}

/** Whether the manager led `teamKey` in `year`. */
export function managedIn(tenures: readonly ManagerTenure[], teamKey: TeamKey, year: number) {
  return tenures.some(
    (tenure) =>
      tenure.teamKey === teamKey &&
      year >= tenure.fromYear &&
      (tenure.toYear === undefined || year <= tenure.toYear),
  );
}

/**
 * The clubs that offer a dismissed manager the job: clubs that finished in the bottom half
 * of their league and want a rebuild, drawn from the year and the club left (the same
 * offers on every reload). The rest of the league fills the list when too few did.
 */
export function jobOffers(
  ranks: Readonly<Partial<Record<TeamKey, number>>>,
  leaving: TeamKey,
  year: number,
): TeamKey[] {
  const random = seededRandom(hashSeed(`job-offers:${year}:${leaving}`));
  const clubs = [...CENTRAL, ...PACIFIC].filter((key) => key !== leaving);
  const shuffled = clubs
    .map((key) => ({ key, draw: random() }))
    .sort((first, second) => first.draw - second.draw)
    .map((entry) => entry.key);
  const rank = (key: TeamKey) => ranks[key] ?? 6;
  const rebuilding = shuffled.filter((key) => rank(key) >= 4);
  const others = shuffled
    .filter((key) => rank(key) < 4)
    .sort((first, second) => rank(second) - rank(first));
  return [...rebuilding, ...others].slice(0, JOB_OFFER_COUNT);
}
