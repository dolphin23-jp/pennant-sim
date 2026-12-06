import { ACTIVE_ROSTER_BALANCE, CENTRAL, PACIFIC, TINFO } from '../data';
import type { ArticleArchive } from '../narrative/protocol';
import type { TradeInquiryLog } from './tradeProposal';
import { appendNarrativeEventsSafe } from '../narrative/ledger';

import type { NarrativeEvent, NarrativeEventLedger } from '../narrative/types';
import {
  breakthroughEvents,
  pennantClinchEvents,
  seasonReviewEvents,
} from '../engine/narrativeEvents';
import { withBalancedTraining, withTrainingPoliciesOnlyAt } from '../engine/training';
import {
  aggregateTeamStats,
  assignAllActiveRosters,
  bestLineup,
  calcInterleagueStandings,
  calcOVR,
  calcStandings,
  completePostseason,
  copyFarmLedger,
  updateStreaks,
  createPostseason,
  leagueRace,
  CLUB_PLAN_LABEL,
  clubPlanFor,
  createPlayerSeasonRecords,
  completeGamesByPitcher,
  detectAchievements,
  detectFeatAchievements,
  mergeAchievements,
  refreshCareerRecordValues,
  refreshSeasonRecordValues,
  selectPostseasonHonors,
  POSTSEASON_HONOR_IDS,
  REGULAR_SEASON_HONOR_IDS,
  draftOrderFromStandings,
  generateSchedule,
  postseasonNarrativeEvents,
  postseasonBoxScores,
  postseasonOutcomes,
  postseasonResults,
  postseasonRunnerUp,
  advanceLineupPlan,
  recommendedLineup,
  resolveLineupPlan,
  runFullOffseason,
  selectSeasonHonors,
  toSummary,
  selectSeasonTitles,
  skipGamesWithPitcherPlan,
  CLIMAX_SERIES_SPOTS,
  GRADE_LABEL,
  INITIAL_TRUST,
  allStarHonorees,
  applyFirstCareerMarksToTeams,
  applyInSeasonPopularity,
  cpuAutoUpgradeFacilities,
  financeOf,
  formatManYen,
  overspendTrust,
  ownerBudgetDecision,
  payrollAllowance,
  trustStepsText,
  DEPARTMENT_SHORT_LABELS,
  FACILITY_DEPARTMENTS,
  standardCoachingStaff,
  difficultyRules,
  effectiveScoutingPower,
  userFinanceRules,
  userScoutingPower,
  payFacilityUpkeep,
  restTeamsOverWinter,
  detectCompletedMonthlyMvps,
  scheduleDateToMvpPeriod,
  foldGamesIntoMvpPeriods,
  pruneFinishedMvpPeriods,
  detectCrossedIntermediateMilestones,
  ensureAllTeamsJerseyNumbers,
  evaluateSeason,
  isDismissal,
  isDismissalRisk,
  jobOffers,
  managerTenures,
  MID_TERM_BALANCE,
  MID_TERM_LABEL,
  midTermDetail,
  midTermGoalFor,
  midTermTrustChange,
  REHIRE_TRUST,
  settleMidTermGoal,
  isHomegrown,
  isForeignPlayer,
  seasonRegulars,
  teamPayroll,
  type ManagerSeason,
  type MidTermGoal,
  firstCareerMarkLabel,
  normalizeClubFacilitiesMap,
  seasonExpectation,
  trustLabel,
  updateSeasonPopularity,
  type ManagerChoice,
  type ManagerFrequency,
  type ManagerRecord,
  type MidSeasonShift,
  type SeasonDayContext,
  type PostseasonReach,
  type PostseasonState,
  type SeasonExpectation,
  type SkipDayView,
  type SkipStop,
  monthSkipTarget,
} from '../engine';
import { describeMidSeasonShiftReason, describeMonthlyMvpBlurb } from '../presentation/prose';
import type {
  AccumulatedStats,
  AchievementEvent,
  AllStarRecord,
  ClubCoachingStaff,
  ClubFacilities,
  ClubFacilitiesMap,
  FacilityUpkeepRecord,
  GameBoxScore,
  GamePlayLog,
  GameState,
  GameSummary,
  MonthlyMvpRecord,
  MvpPeriodAggregate,
  Player,
  PlayerStats,
  RetiredJerseyRecord,
  ScheduleGame,
  SeasonHonorRecord,
  SeasonOutcome,
  SeasonTitleRecord,
  StandingRecord,
  Team,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from '../engine';
import type { FarmLedger, StreakLedger } from '../engine';
import {
  createAchievementNotices,
  createForeignDebutNotices,
  createForeignLifecycleNotices,
  createFreeAgencyNotices,
  createGameDigestNotice,
  createGameResultNotice,
  createInjuryNotices,
  createInjuryReturnNotices,
  createLineupRepairNotice,
  createLineupRestoreNotice,
  createPopularityNotices,
  createRaceNotices,
  createOffseasonDevelopmentNotices,
  createRehabNotices,
  createSkippedInSeasonDevelopmentNotices,
  mergeNotices,
  orderAdvanceNotices,
} from './notices';
import {
  announcedPaceIds,
  createCrownNotices,
  createInterleagueNotice,
  createPaceNotices,
  createPostseasonHonorNotices,
  withAnnouncedPace,
} from './recordNotices';
import { retainedBoxScores } from './boxScoreRetention';
import type { OffseasonProgress } from './offseasonProgress';
import {
  applyWinterDevelopment,
  winterDevelopmentNotices,
  type WinterDevelopment,
} from './winterDevelopment';
import { createHallOfFameVoteNotices } from './history';
import { buildSeasonPaceWatch } from './recordPace';
import { withMatchups, type MatchupLedger } from './matchups';
import { DEFAULT_TEAM_TACTICS, type TeamTactics } from '../engine/tactics';
import { allStarBreakHook, createAllStarNotices } from './allStarSeason';
import {
  createEmptyPitcherPlan,
  createEmptyRotations,
  type AnnouncedPace,
  type ChampionRecord,
  type Notice,
  type PitcherPlan,
  type SeasonState,
} from './storage';

export type GameScreen = 'welcome' | 'teamSelect' | 'season' | 'postseason' | 'offseason';

export interface RuntimeState {
  worldId: string;
  /** The seed the game's world and its random stream started from (乱数シード), shown so a
   * world can be shared or made again. Null before a game, and on saves from before it. */
  worldSeed: number | null;
  narrativeArticles: ArticleArchive;
  loading: boolean;
  loadError: string | null;
  screen: GameScreen;
  teams: Teams | null;
  playerTeam: TeamKey | null;
  viewTeam: TeamKey | null;
  season: SeasonState;
  rotN: Record<TeamKey, number>;
  /** The next game's lineup: the plan with anyone unavailable replaced. */
  lineup: Player[];
  /** The lineup the user chose (the plan): it differs from `lineup` only where a starter
   * who is hurt is kept to return (see lineupFromPlan). Empty: the lineup is the plan. */
  lineupPlan: Player[];
  /** Whether a starter back from injury takes their slot back by themselves. */
  lineupAutoRestore: boolean;
  /** おまかせ進行 hands the club's facilities and coaching staff to the front office too:
   * it invests in facilities and fills empty coaching posts as the CPU clubs do. */
  autoFrontOffice: boolean;
  pitcherPlan: PitcherPlan;
  /** 作戦方針 for the user's games; おまかせ進行 plays the standard rules instead. */
  tactics: TeamTactics;
  standings: Record<TeamKey, StandingRecord>;
  accumulated: AccumulatedStats;
  leagueAccumulated: AccumulatedStats;
  careerAccumulated: AccumulatedStats;
  leagueCareerAccumulated: AccumulatedStats;
  yearlyStats: YearlyPlayerRecords;
  retiredPlayers: Player[];
  /** Players currently in MLB (see advanceOverseasPlayers). */
  overseasPlayers: Player[];
  notices: Notice[];
  /** 8a: why the last skip stopped short (自動で止まる条件), for the result flash; null after
   * any other advance. Not saved. */
  lastSkipStop?: SkipStop | null;
  championHistory: ChampionRecord[];
  awardHistory: SeasonTitleRecord[];
  achievementHistory: AchievementEvent[];
  honorHistory: SeasonHonorRecord[];
  /** Each year's All-Star game, played once in the break (see allStarBreakHook). */
  allStarHistory: AllStarRecord[];
  narrativeEvents: NarrativeEventLedger;
  narrativeQuarantine?: unknown[];
  lastGame: GameState | null;
  selectedPlayer: Player | null;
  /** The player detail's tab to open on (選手の歩み from a notice); null opens the first. */
  selectedPlayerTab?: 'narrative' | null;
  gameSummaries: Record<string, GameSummary>;
  gameBoxScores: Record<string, GameBoxScore>;
  /** Play-by-play of the user's most recent games (kept short; not archived). */
  recentPlayLogs: Record<string, GamePlayLog>;
  /** The owner's goal for this season, trust in the manager, and past evaluations. */
  manager: ManagerRecord;
  /** Players the user follows (推し選手), by id; they may move clubs or retire. */
  favorites: string[];
  /** User's club coaching staff appointed from retired alumni (#10). */
  coachingStaff: ClubCoachingStaff;
  /** Retired jersey numbers honored across clubs (#9). */
  retiredNumbers: RetiredJerseyRecord[];
  /** Trade inquiries (打診) made today, per club; kept so a reload asks no more. */
  tradeInquiries?: TradeInquiryLog;
  /** Club front-office & infrastructure levels (scouting, farm, medical). */
  clubFacilities: ClubFacilitiesMap;
  /** Monthly MVP awards history across seasons. */
  monthlyMvpHistory: MonthlyMvpRecord[];
  /** The open monthly-MVP periods' running totals, built from every game played. */
  mvpPeriodStats?: MvpPeriodAggregate;
  /** When each club's 一軍 was last reviewed this season (see manageActiveRosters). */
  rosterReviewDates?: Partial<Record<TeamKey, string>>;
  /** This season's farm games (二軍成績), kept until the next season opens: the winter's
   * growth reads them. */
  farm?: FarmLedger | null;
  /** This season's streaks (連続試合安打, 連続無失点...), for the ongoing storylines. */
  streaks?: StreakLedger | null;
  /** 記録ペース notices announced this season, so none is announced twice. */
  announcedPace?: AnnouncedPace;
  /** This season's batter-by-pitcher plate appearances in the user's games (matchups.ts). */
  matchups?: MatchupLedger | null;
  selectedGameId: string | null;
  /** This October's postseason as far as it has been played (null before it opens and
   * once the next season starts). Saved, so a reload never replays a game. */
  postseason: PostseasonState | null;
  /** The interactive offseason's rosters, markets and decisions so far (null outside the
   * offseason). Saved after every step, so a reload resumes the same winter. */
  offseason: OffseasonProgress | null;
  /** Set to a fresh sequence number by any update that should be persisted; the autosave
   * effect saves whenever it changes. */
  autosaveSeq: number;
}

export const initialState: RuntimeState = {
  worldId: '',
  worldSeed: null,
  narrativeArticles: {},
  loading: true,
  loadError: null,
  screen: 'welcome',
  teams: null,
  playerTeam: null,
  viewTeam: null,
  season: { year: 2026, schedule: [] },
  rotN: createEmptyRotations(),
  lineup: [],
  lineupPlan: [],
  lineupAutoRestore: true,
  autoFrontOffice: true,
  pitcherPlan: createEmptyPitcherPlan(),
  tactics: { ...DEFAULT_TEAM_TACTICS },
  standings: calcStandings([]),
  accumulated: {},
  leagueAccumulated: {},
  careerAccumulated: {},
  leagueCareerAccumulated: {},
  yearlyStats: {},
  retiredPlayers: [],
  overseasPlayers: [],
  notices: [],
  championHistory: [],
  awardHistory: [],
  achievementHistory: [],
  honorHistory: [],
  allStarHistory: [],
  narrativeEvents: {},
  lastGame: null,
  selectedPlayer: null,
  gameSummaries: {},
  gameBoxScores: {},
  recentPlayLogs: {},
  manager: { trust: INITIAL_TRUST, expectation: null, history: [] },
  favorites: [],
  coachingStaff: {},
  retiredNumbers: [],
  clubFacilities: {} as ClubFacilitiesMap,
  monthlyMvpHistory: [],
  selectedGameId: null,
  postseason: null,
  offseason: null,
  autosaveSeq: 0,
};

/** Append new ledger facts inside a state update. A rejected event is quarantined (and kept
 * in the save) instead of throwing, which would abort the update and every later autosave. */
export function withNarrativeEvents(
  current: Pick<RuntimeState, 'narrativeEvents' | 'narrativeQuarantine'>,
  events: readonly NarrativeEvent[],
): Pick<RuntimeState, 'narrativeEvents' | 'narrativeQuarantine'> {
  const { ledger, rejected } = appendNarrativeEventsSafe(current.narrativeEvents, events);
  if (!rejected.length) return { narrativeEvents: ledger };
  console.warn(`${rejected.length} narrative event(s) failed validation and were quarantined.`);
  return {
    narrativeEvents: ledger,
    narrativeQuarantine: [...(current.narrativeQuarantine ?? []), ...rejected],
  };
}

export function mergeStats(base: AccumulatedStats, addition: AccumulatedStats): AccumulatedStats {
  const merged: AccumulatedStats = { ...base };
  for (const [playerId, nextLine] of Object.entries(addition)) {
    const current = merged[playerId];
    if (!current) {
      merged[playerId] = { ...nextLine } as PlayerStats;
      continue;
    }
    const output = { ...current } as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(nextLine)) {
      if (typeof value === 'number') output[key] = Number(output[key] ?? 0) + value;
      // A line opened without a name (a run or an error before the player batted) must not
      // erase the name an earlier batch already knows.
      else if (key === 'name') output[key] = value || output[key];
      else if (key === 'type') output[key] = value;
    }
    merged[playerId] = output as unknown as PlayerStats;
  }
  return merged;
}

/** How many of the user's recent games keep their play-by-play. */
export const RECENT_PLAY_LOG_LIMIT = 10;

/** Add play logs, keeping only the newest RECENT_PLAY_LOG_LIMIT games. */
export function withPlayLogs(
  current: Record<string, GamePlayLog>,
  added: Record<string, GamePlayLog>,
): Record<string, GamePlayLog> {
  const all = Object.values({ ...current, ...added });
  const merged = all
    .filter((log) => !log.teamLabels)
    .sort((first, second) => first.date.localeCompare(second.date))
    .slice(-RECENT_PLAY_LOG_LIMIT);
  // 8a: the All-Star games (exhibitions, named by teamLabels) stay to be watched for the
  // rest of their season, whatever else is played after them.
  const year = all.reduce((latest, log) => (log.date > latest ? log.date : latest), '').slice(0, 4);
  const exhibitions = all.filter((log) => log.teamLabels && log.date.startsWith(year));
  return Object.fromEntries([...merged, ...exhibitions].map((log) => [log.gameId, log]));
}

let autosaveCounter = 0;
/** Monotonic across new games and loads, so a reset state can never reuse a saved sequence. */
export const nextAutosaveSeq = (): number => (autosaveCounter += 1);

function lastNewPlayerGameDate(
  before: SeasonState['schedule'],
  after: SeasonState['schedule'],
  playerTeam: TeamKey,
): string | null {
  const beforeById = new Map(before.map((game) => [game.id, game]));
  return (
    after
      .filter(
        (game) =>
          game.played &&
          !beforeById.get(game.id)?.played &&
          (game.homeKey === playerTeam || game.awayKey === playerTeam),
      )
      .map((game) => game.date)
      .sort((first, second) => second.localeCompare(first))[0] ?? null
  );
}

type SkipResult = ReturnType<typeof skipGamesWithPitcherPlan>;

/** The last day with a game meeting `matches`, played or not. */
const lastDateOf = (
  schedule: readonly ScheduleGame[],
  matches: (game: ScheduleGame) => boolean,
): string | null =>
  schedule.reduce<string | null>(
    (last, game) => (matches(game) && (!last || game.date > last) ? game.date : last),
    null,
  );

/** 8a: the last day of a 月間MVP period, the day its award is announced. */
const mvpPeriodEndDate = (schedule: readonly ScheduleGame[], period: string): string | null =>
  lastDateOf(schedule, (game) => scheduleDateToMvpPeriod(game.date) === period);

/** 8a: 自動で止まる条件, asked at every day boundary of a skip (see createSkipStopCheck). */
export type SkipStopAt = (day: SkipDayView) => SkipStop | null;

/** 8a: the notice a skip that stopped short leaves, so the reason stays in the list. */
const skipStopNotice = (stop: SkipStop, year: number): Notice => ({
  id: `skipstop:${year}:${stop.kind}:${stop.date}`,
  kind: 'system',
  title: `自動停止：${stop.title}`,
  body: stop.detail,
  tone: 'info',
  date: stop.date,
});

/** The calendar's between-games work for this save, the same for every way of advancing. */
function seasonDayContext(current: RuntimeState): SeasonDayContext {
  return {
    clubFacilities:
      current.clubFacilities && Object.keys(current.clubFacilities).length
        ? current.clubFacilities
        : null,
    midSeasonCheckpoints: true,
    worldId: current.worldId,
  };
}

/** When each club's 一軍 was last reviewed, carried from one advance to the next so a
 * club is reviewed weekly whether the season moves a game or a month at a time. */
const rosterReviewMap = (current: RuntimeState): Map<TeamKey, string> =>
  new Map(Object.entries(current.rosterReviewDates ?? {}) as Array<[TeamKey, string]>);

/** The user's lineup plan and the starters it keeps while hurt (see lineupFromPlan). */
export function userLineupPlan(current: RuntimeState): {
  plan: Player[];
  holds: ReturnType<typeof resolveLineupPlan>['holds'];
} {
  if (!current.teams || !current.playerTeam) return { plan: current.lineup, holds: [] };
  return resolveLineupPlan(
    current.teams[current.playerTeam],
    current.lineupPlan ?? [],
    current.lineup,
  );
}

/** Play out the schedule in bulk (the "skip" buttons). `played` hands in games already
 * simulated from `current` (おまかせ進行's month-by-month season, see AutoSeasonRun). */
export function applySkip(
  current: RuntimeState,
  mode: 'next' | 'week' | 'month' | 'season',
  manageUserRoster = false,
  played?: {
    teams: Teams;
    result: SkipResult;
    allStarRecord?: AllStarRecord | null;
    /** 8a: the All-Star games' play-by-play, to watch them. */
    allStarPlayLogs?: GamePlayLog[];
    reviews?: Map<TeamKey, string>;
    farm?: FarmLedger;
  },
  /** 采配モード: the user's calls at the 勝負所 of the user's next game. */
  userGameChoices?: readonly ManagerChoice[] | null,
  /** 采配モード: how often that game stops. */
  managerFrequency?: ManagerFrequency,
  /** 8a: 自動で止まる条件 for a week, month or season skip (see createSkipStopCheck). */
  stopAtDay?: SkipStopAt | null,
): RuntimeState {
  if (!current.teams || !current.playerTeam) return current;
  const beforeTeam = current.teams[current.playerTeam];
  const teams = played?.teams ?? { ...current.teams };
  // The All-Star game, played when this skip crosses the break (once a year). A run played
  // in parts (おまかせ) plays it inside the part that crosses the break and hands it in.
  const allStar = played ? null : allStarBreakHook(current);
  const reviews = played?.reviews ?? rosterReviewMap(current);
  const farm = played?.farm ?? copyFarmLedger(current.farm);
  const startPlan = userLineupPlan(current);
  const restoreInjured = current.lineupAutoRestore !== false;
  let result = played?.result;
  result ??= skipGamesWithPitcherPlan(
    current.season.schedule,
    teams,
    current.rotN,
    current.playerTeam,
    mode,
    current.leagueAccumulated,
    // おまかせ進行 hands the lineup and staff to the AI; manual skips play the saved ones.
    manageUserRoster ? createEmptyPitcherPlan() : current.pitcherPlan,
    current.leagueAccumulated,
    manageUserRoster,
    manageUserRoster ? null : startPlan.plan,
    manageUserRoster ? null : current.tactics,
    reviews,
    allStar?.hook ?? null,
    {
      ...seasonDayContext(current),
      farm,
      userLineupHolds: startPlan.holds,
      restoreInjured,
      ...(userGameChoices ? { userGameChoices } : {}),
      ...(userGameChoices && managerFrequency ? { managerFrequency } : {}),
      ...(stopAtDay && mode !== 'next' ? { stopAtDay } : {}),
    },
  );
  const allStarRecord = played ? (played.allStarRecord ?? null) : (allStar?.record() ?? null);
  const allStarPlayLogs = played ? (played.allStarPlayLogs ?? []) : (allStar?.playLogs() ?? []);
  // The plan the day loop carried game to game, made playable for the next game; the
  // notices list every change the run made to it.
  const carried = advanceLineupPlan(
    teams[current.playerTeam],
    result.userLineup ?? startPlan.plan,
    result.userLineup ? result.lineupHolds : startPlan.holds,
    { restoreInjured },
  );
  const repaired = {
    lineup: carried.lineup,
    plan: carried.plan,
    holds: carried.holds,
    substitutions: [...result.lineupSubstitutions, ...carried.substitutions],
    restorations: [...result.lineupRestorations, ...carried.restorations],
  };
  const accumulated = mergeStats(current.accumulated, result.distStats);
  const leagueAccumulated = mergeStats(current.leagueAccumulated, result.leagueDistStats);
  const leagueCareerAccumulated = mergeStats(
    current.leagueCareerAccumulated,
    result.leagueDistStats,
  );
  const seasonOver = result.sched.every((game) => game.played);
  const noticeDate =
    lastNewPlayerGameDate(current.season.schedule, result.sched, current.playerTeam) ??
    `${current.season.year}年`;
  const developmentNotices = [
    ...createSkippedInSeasonDevelopmentNotices(
      beforeTeam,
      teams[current.playerTeam],
      current.playerTeam,
      noticeDate,
    ),
    ...createRehabNotices(
      beforeTeam,
      teams[current.playerTeam],
      current.playerTeam,
      noticeDate,
      farm.stats,
    ),
  ];
  const gameNotices = Object.values(result.gameBoxScores)
    .map((box) => createGameResultNotice(box, current.playerTeam as TeamKey))
    .filter((notice): notice is Notice => notice !== null);
  const achievements = detectAchievements({
    year: current.season.year,
    date: noticeDate,
    teams,
    beforeSeasonStats: current.leagueAccumulated,
    afterSeasonStats: leagueAccumulated,
    beforeCareerStats: current.leagueCareerAccumulated,
    afterCareerStats: leagueCareerAccumulated,
    yearlyStats: current.yearlyStats,
    boxes: result.allGameBoxes,
  });
  // A record extended over several skips stays one entry; only new ones are announced.
  const recorded = mergeAchievements(current.achievementHistory, [
    ...detectFeatAchievements(Object.values(result.gameBoxScores), current.achievementHistory),
    ...achievements,
  ]);
  const achievementNotices = createAchievementNotices(
    recorded.added,
    current.playerTeam ?? undefined,
  );
  const standings = calcStandings(result.sched);
  const paceNotices = createPaceNotices(
    buildSeasonPaceWatch(current),
    buildSeasonPaceWatch({ ...current, standings, leagueAccumulated }),
    current.notices,
    current.season.year,
    current.playerTeam,
    current.favorites,
    noticeDate,
    announcedPaceIds(current.announcedPace, current.season.year),
  );
  const interleagueNotice = createInterleagueNotice(
    current.season.schedule,
    result.sched,
    current.season.year,
    current.playerTeam,
    // 8a: dated to the last day of 交流戦.
    lastDateOf(result.sched, (game) => Boolean(game.isInterleague)) ?? noticeDate,
  );
  // Walk-offs, shutouts, feats, milestones and records make names during the season too.
  let evolvedTeams = applyInSeasonPopularity(
    teams,
    current.season.year,
    Object.values(result.gameBoxScores),
    recorded.added,
  );

  // Every game's box, CPU games included: the saved ones are only the user's and notable games.
  const playedBoxes = result.allGameBoxes;
  // Stamp career first milestones (プロ初安打・初本塁打・初勝利・初セーブ; 来日初 and 日本復帰後初
  // for players whose career began elsewhere) on the day they happen.
  const firstMarkResult = applyFirstCareerMarksToTeams(
    evolvedTeams,
    playedBoxes,
    current.leagueCareerAccumulated,
  );
  evolvedTeams = firstMarkResult.teams;
  const firstCareerNotices: Notice[] = firstMarkResult.newMarks
    .filter((m) => m.teamKey === current.playerTeam || current.favorites.includes(m.playerId))
    .slice(0, 6)
    .map((m) => ({
      id: `firstmark:${m.playerId}:${m.mark.kind}`,
      kind: 'achievement',
      title: `祝・${m.playerName}が${firstCareerMarkLabel(m.mark)}！`,
      body: m.mark.detail,
      tone: 'good',
      date: m.mark.date,
      playerId: m.playerId,
      teamKey: m.teamKey,
    }));

  // The midseason checkpoints ran inside the day loop, on their day; here they become news.
  const midSeasonNotices: Notice[] = [];
  for (const run of result.midSeasonShifts) {
    const { checkpoint } = run;
    const label = checkpoint === 'interleague' ? '交流戦明け' : '夏場・8月末';
    const ownShifts: MidSeasonShift[] = run.shifts.filter((s) => s.teamKey === current.playerTeam);
    if (!ownShifts.length) continue;
    const lead = ownShifts[0]!;
    const leadReason = describeMidSeasonShiftReason({
      ...lead,
      checkpoint: checkpoint === 'interleague' ? 'interleague' : 'lateSummer',
    });
    const lines = ownShifts
      .slice(0, 5)
      .map((s) => `${s.playerName}（${s.summary}）`)
      .join(' ／ ');
    midSeasonNotices.push({
      id: `midseason:${current.season.year}:${checkpoint}:${current.playerTeam}`,
      kind: 'growth',
      title: `${label}の能力変動（${ownShifts.length}名）`,
      body: `${lines}${ownShifts.length > 5 ? ` ほか${ownShifts.length - 5}名` : ''}。${leadReason}`,
      tone: ownShifts.some((s) => s.deltaOvr > 0) ? 'good' : 'info',
      date: run.date,
      playerId: lead.playerId,
      teamKey: current.playerTeam ?? undefined,
    });
  }

  const allBoxScores = { ...current.gameBoxScores, ...result.gameBoxScores };
  const mvpPeriodTotals = foldGamesIntoMvpPeriods(
    current.mvpPeriodStats,
    current.season.year,
    playedBoxes,
  );
  const newMonthlyMvps = detectCompletedMonthlyMvps(
    current.season.year,
    result.sched,
    mvpPeriodTotals,
    evolvedTeams,
    current.monthlyMvpHistory ?? [],
  );
  const monthlyMvpHistory = newMonthlyMvps.length
    ? [...(current.monthlyMvpHistory ?? []), ...newMonthlyMvps]
    : (current.monthlyMvpHistory ?? []);
  const monthlyMvpNotices: Notice[] = newMonthlyMvps
    .filter((r) => r.teamKey === current.playerTeam || current.favorites.includes(r.playerId))
    .map((r) => ({
      id: `mmvp:${r.year}:${r.period}:${r.league}:${r.kind}`,
      kind: 'achievement',
      title: `祝・${r.period}月間MVP受賞：${r.playerName}`,
      body: describeMonthlyMvpBlurb(r),
      tone: 'good',
      // 8a: dated to the period's last day of games, not the day the skip ended.
      date: mvpPeriodEndDate(result.sched, r.period) ?? noticeDate,
      playerId: r.playerId,
      teamKey: r.teamKey,
    }));

  const crossedMidMilestones = detectCrossedIntermediateMilestones(
    current.leagueCareerAccumulated,
    leagueCareerAccumulated,
    evolvedTeams,
    current.season.year,
    noticeDate,
    result.allGameBoxes,
  );
  const midMilestoneNotices: Notice[] = crossedMidMilestones
    .filter((m) => m.teamKey === current.playerTeam || current.favorites.includes(m.playerId))
    .slice(0, 6)
    .map((m) => ({
      id: `midmile:${m.id}`,
      kind: 'achievement',
      title: `祝・${m.playerName}が${m.label}達成！`,
      body: `積み重ねた努力が実を結び、${m.label}（現在${m.valueAfter}）の節目に到達しました！`,
      tone: 'good',
      date: m.date,
      playerId: m.playerId,
      teamKey: m.teamKey,
    }));

  // The lineup's players as they now stand, after the midseason shifts and career marks.
  const finalRepaired =
    result.midSeasonShifts.length > 0 || firstMarkResult.newMarks.length > 0
      ? advanceLineupPlan(evolvedTeams[current.playerTeam], repaired.plan, repaired.holds, {
          restoreInjured,
        })
      : repaired;

  // The season ends on the season screen (its final standings card); the postseason opens
  // from there.
  const next: RuntimeState = {
    ...current,
    teams: evolvedTeams,
    season: { ...current.season, schedule: result.sched },
    rotN: result.rotN,
    standings,
    accumulated,
    leagueAccumulated,
    careerAccumulated: mergeStats(current.careerAccumulated, result.distStats),
    leagueCareerAccumulated,
    monthlyMvpHistory,
    mvpPeriodStats: pruneFinishedMvpPeriods(mvpPeriodTotals, result.sched),
    rosterReviewDates: Object.fromEntries(reviews),
    farm,
    streaks: updateStreaks(current.streaks, result.allGameBoxes, current.season.year),
    achievementHistory: refreshCareerRecordValues(
      refreshSeasonRecordValues(
        recorded.history,
        current.season.year,
        leagueAccumulated,
        noticeDate,
      ),
      current.season.year,
      leagueCareerAccumulated,
      noticeDate,
    ),
    ...withNarrativeEvents(current, [
      ...result.narrativeEvents,
      ...pennantClinchEvents(current.season.year, current.season.schedule, result.sched),
    ]),
    gameSummaries: { ...current.gameSummaries, ...result.gameSummaries },
    gameBoxScores: allBoxScores,
    allStarHistory: allStarRecord
      ? [...(current.allStarHistory ?? []), allStarRecord]
      : current.allStarHistory,
    recentPlayLogs: withPlayLogs(current.recentPlayLogs, {
      ...result.playLogs,
      ...Object.fromEntries(allStarPlayLogs.map((log) => [log.gameId, log])),
    }),
    matchups: withMatchups(current.matchups, current.season.year, Object.values(result.playLogs)),
    lastGame: null,
    lineup: finalRepaired.lineup,
    lineupPlan: finalRepaired.plan,
    announcedPace: withAnnouncedPace(current.announcedPace, current.season.year, paceNotices),
    // Race milestones lead; a skip's game results fold into one digest at the end.
    notices: mergeNotices(
      current.notices,
      orderAdvanceNotices({
        playerTeam: current.playerTeam,
        favorites: current.favorites,
        stop: result.stop ? skipStopNotice(result.stop, current.season.year) : null,
        race: createRaceNotices(
          leagueRace(current.season.schedule, current.playerTeam)[current.playerTeam],
          leagueRace(result.sched, current.playerTeam)[current.playerTeam],
          current.playerTeam,
          current.season.year,
          noticeDate,
          result.sched,
        ),
        lineupRepair: createLineupRepairNotice(
          repaired.substitutions,
          current.playerTeam,
          noticeDate,
        ),
        lineupRestore: createLineupRestoreNotice(
          repaired.restorations,
          current.playerTeam,
          noticeDate,
        ),
        development: [
          ...developmentNotices,
          ...midSeasonNotices,
          ...createForeignDebutNotices(
            teams[current.playerTeam],
            current.leagueAccumulated,
            leagueAccumulated,
            current.season.year,
            noticeDate,
          ),
        ],
        injuries: [
          ...createInjuryNotices(result.narrativeEvents, teams[current.playerTeam]),
          ...createInjuryReturnNotices(
            beforeTeam,
            teams[current.playerTeam],
            noticeDate,
            current.favorites,
          ),
        ],
        achievements: [
          ...monthlyMvpNotices,
          ...midMilestoneNotices,
          ...firstCareerNotices,
          ...achievementNotices,
          ...paceNotices,
        ],
        interleague: interleagueNotice,
        allStar: allStarRecord
          ? createAllStarNotices(allStarRecord, current.playerTeam, current.favorites)
          : [],
        games: gameNotices,
        digest: createGameDigestNotice(
          Object.values(result.gameBoxScores),
          current.playerTeam,
          standings,
          seasonOver,
        ),
      }),
    ),
    lastSkipStop: result.stop ?? null,
    autosaveSeq: nextAutosaveSeq(),
  };
  return next;
}

/**
 * The owner's verdict on the season just finished, once per year: the grade, the trust it
 * moves, the budget it grants or cuts for next year, and a notice with the owner's words.
 */
function managerEvaluation(
  current: RuntimeState,
  champion: TeamKey,
  runnerUp: TeamKey,
): Pick<RuntimeState, 'manager' | 'teams' | 'notices'> | null {
  const team = current.playerTeam;
  const expectation = current.manager.expectation;
  if (!team || !current.teams || !expectation || expectation.year !== current.season.year)
    return null;
  if (current.manager.history.some((season) => season.year === expectation.year)) return null;
  const finalRank = current.standings[team].rank ?? 6;
  const postseason = postseasonReach(current, team, champion, runnerUp, finalRank);
  const difficulty = current.manager.difficulty;
  // The three-year plan: met this season, missed at its last, or still running. Its end
  // moves trust (and a plan met, the budget) on top of the season's grade.
  const plan = current.manager.midTerm?.teamKey === team ? current.manager.midTerm : undefined;
  const planResult = plan
    ? settleMidTermGoal(
        plan,
        { year: expectation.year, finalRank, champion: postseason === 'champion' },
        current.teams[team],
        current.leagueAccumulated,
      )
    : null;
  const planTrust = planResult ? midTermTrustChange(planResult, difficulty) : 0;
  // 7b: a payroll that ran past the budget and reserve costs trust too.
  const payroll = teamPayroll(current.teams[team]);
  const available = payrollAllowance(current.teams[team]);
  const overspend = overspendTrust(payroll, available);
  const graded = evaluateSeason(current.manager, expectation, finalRank, postseason, {
    plan: planTrust,
    overspend,
  });
  const trustAfter = graded.trustAfter;
  const dismissed = isDismissal(trustAfter, difficulty);
  const season: ManagerSeason = {
    ...graded,
    budgetChange:
      planResult === 'achieved'
        ? Math.round((graded.budgetChange + MID_TERM_BALANCE.achievedBudget) * 1000) / 1000
        : graded.budgetChange,
    teamKey: team,
    ...seasonFacts(current, team),
    ...(dismissed ? { dismissed: true } : {}),
    ...(plan && planResult
      ? { midTerm: { kind: plan.kind, result: planResult, trust: planTrust } }
      : {}),
  };
  // A plan that ends now goes to the record; a dismissal cuts a running one short.
  const endedPlan: MidTermGoal | null = plan
    ? planResult
      ? { ...plan, result: planResult, settledYear: season.year }
      : dismissed
        ? { ...plan, result: 'abandoned', settledYear: season.year }
        : null
    : null;
  const planNotice: Notice[] =
    plan && planResult
      ? [
          {
            id: `manager:mid-term:${plan.fromYear}:${team}`,
            kind: 'race',
            title:
              planResult === 'achieved'
                ? `中期計画「${MID_TERM_LABEL[plan.kind]}」を達成`
                : `中期計画「${MID_TERM_LABEL[plan.kind]}」は未達`,
            body:
              planResult === 'achieved'
                ? `${plan.fromYear}年からの3年計画（${midTermDetail(plan)}）を${season.year}年に達成した。オーナーの信頼度${planTrust >= 0 ? '+' : ''}${planTrust}、来季予算に+${Math.round(MID_TERM_BALANCE.achievedBudget * 100)}%。来季から新しい計画が始まる。`
                : `${plan.fromYear}〜${plan.toYear}年の3年計画（${midTermDetail(plan)}）は届かなかった。オーナーの信頼度${planTrust}。来季から新しい計画が始まる。`,
            tone: planResult === 'achieved' ? 'good' : 'warn',
            date: `${season.year}年オフ`,
            teamKey: team,
          },
        ]
      : [];
  // A raise the budget's ceiling holds back goes to the reserve instead (7b).
  const decision = ownerBudgetDecision(
    current.teams[team],
    season.budgetChange,
    userFinanceRules(difficulty).budgetCeilingShare,
  );
  const granted = decision.reserveGrant;
  const budgetMoved =
    (decision.team.finance?.budget ?? 0) - (financeOf(current.teams[team]).budget ?? 0);
  const budgetText =
    season.budgetChange > 0
      ? granted > 0
        ? budgetMoved > 0
          ? `来季の予算は上限まで増額し、残りの${formatManYen(granted)}を補強資金（内部留保）に回す。`
          : `予算は上限に達しているため、増額分の${formatManYen(granted)}を補強資金（内部留保）に回す。`
        : `来季の予算は${Math.round(season.budgetChange * 100)}%増額。`
      : season.budgetChange < 0
        ? `来季の予算は${Math.round(-season.budgetChange * 100)}%削減。`
        : '';
  const overspendText = overspend
    ? ` 年俸総額が予算と内部留保を${formatManYen(Math.max(0, payroll - available))}上回り、信頼度${overspend}。`
    : '';
  const steps = trustStepsText(season);
  const tenures = managerTenures(current.manager, team, expectation.year);
  const ranks = Object.fromEntries(
    (Object.keys(current.standings) as TeamKey[]).map((key) => [key, current.standings[key].rank]),
  ) as Partial<Record<TeamKey, number>>;
  const dismissal = dismissed
    ? { year: season.year, teamKey: team, offers: jobOffers(ranks, team, season.year) }
    : undefined;
  const riskText =
    !dismissed && isDismissalRisk(season.trustAfter, difficulty)
      ? ' オーナーの忍耐は限界に近い。来季も目標を大きく割れば解任もありうる。'
      : '';
  const evaluationNotice: Notice = {
    id: `manager:${season.year}:${team}`,
    kind: 'race',
    title: `監督評価 ${season.grade}（${GRADE_LABEL[season.grade]}）`,
    body: `目標「${season.targetLabel}」に対して${season.finalRank}位。オーナー「${season.comment}」 信頼度 ${season.trustBefore}→${season.trustAfter}${steps ? `（${steps}）` : ''}。${budgetText}${overspendText}${riskText}`,
    tone: season.grade === 'C' || season.grade === 'D' || riskText ? 'warn' : 'good',
    date: `${season.year}年オフ`,
    teamKey: team,
  };
  const dismissalNotice: Notice[] = dismissal
    ? [
        {
          id: `manager:dismissed:${season.year}:${team}`,
          kind: 'race',
          title: `${TINFO[team].press}の監督を解任`,
          body: `信頼度が${season.trustAfter}まで落ち、オーナーは今季限りでの退任を通告した。${dismissal.offers.length}球団から監督就任の打診が届いている。`,
          tone: 'warn',
          date: `${season.year}年オフ`,
          teamKey: team,
        },
      ]
    : [];
  return {
    manager: {
      ...current.manager,
      trust: season.trustAfter,
      history: [
        ...current.manager.history,
        granted ? { ...season, reserveGrant: granted } : season,
      ],
      tenures: dismissal
        ? tenures.map((tenure, index) =>
            index === tenures.length - 1
              ? { ...tenure, toYear: season.year, dismissed: true }
              : tenure,
          )
        : tenures,
      ...(dismissal ? { dismissal } : {}),
      ...(endedPlan
        ? {
            midTerm: undefined,
            midTermHistory: [...(current.manager.midTermHistory ?? []), endedPlan],
          }
        : {}),
    },
    teams: { ...current.teams, [team]: decision.team },
    notices: mergeNotices(current.notices, [evaluationNotice, ...planNotice, ...dismissalNotice]),
  };
}

/**
 * What the season was played with, for the challenge badges: the payroll's place in the
 * league, whether the regulars were all 生え抜き or all Japanese, and the difficulty held
 * the whole season.
 */
function seasonFacts(
  current: RuntimeState,
  team: TeamKey,
): Pick<ManagerSeason, 'payrollRank' | 'homegrownOnly' | 'foreignFree' | 'difficulty'> {
  const teams = current.teams;
  if (!teams) return {};
  const league = CENTRAL.includes(team) ? CENTRAL : PACIFIC;
  const payroll = teamPayroll(teams[team]);
  const payrollRank = league.filter((key) => teamPayroll(teams[key]) > payroll).length + 1;
  const regulars = seasonRegulars(teams[team], current.leagueAccumulated);
  const steady = current.manager.difficultyChangedYear !== current.season.year;
  return {
    payrollRank,
    homegrownOnly: regulars.length > 0 && regulars.every((player) => isHomegrown(player, team)),
    foreignFree: regulars.every((player) => !isForeignPlayer(player)),
    ...(steady ? { difficulty: current.manager.difficulty ?? 'normal' } : {}),
  };
}

/**
 * The dismissed manager takes the job at `teamKey`, one of the clubs that offered it. The
 * user's club changes: the new club's owner starts on REHIRE_TRUST, the staff appointed at
 * the old club stay there, and the lineup, pitching plan and 作戦方針 start afresh. The new
 * club's goal is set when its winter ends, as every year's is.
 */
export function takeNewJob(current: RuntimeState, teamKey: TeamKey): RuntimeState {
  const dismissal = current.manager.dismissal;
  if (!current.teams || !dismissal || !dismissal.offers.includes(teamKey)) return current;
  const tenures = managerTenures(current.manager, dismissal.teamKey, dismissal.year);
  const club = current.teams[teamKey];
  const manager = { ...current.manager };
  delete manager.dismissal;
  return {
    ...current,
    playerTeam: teamKey,
    viewTeam: teamKey,
    lineup: recommendedLineup(club),
    lineupPlan: [],
    pitcherPlan: createEmptyPitcherPlan(),
    tactics: { ...DEFAULT_TEAM_TACTICS },
    coachingStaff: {},
    manager: {
      ...manager,
      trust: REHIRE_TRUST,
      tenures: [...tenures, { teamKey, fromYear: dismissal.year + 1 }],
    },
    notices: mergeNotices(current.notices, [
      {
        id: `manager:hired:${dismissal.year}:${teamKey}`,
        kind: 'race',
        title: `${TINFO[teamKey].press}の監督に就任`,
        body: `${club.n}の新監督として再出発する。オーナーの信頼度は${REHIRE_TRUST}から。来季の目標はオフの終わりに示される。`,
        tone: 'good',
        date: `${dismissal.year}年オフ`,
        teamKey,
      },
    ]),
    autosaveSeq: nextAutosaveSeq(),
  };
}

/** How far the club went in October: the round it went out in when the series are known
 * (a postseason recorded without them only knows it reached the Climax Series). */
export function postseasonReach(
  current: Pick<RuntimeState, 'postseason' | 'season'>,
  team: TeamKey,
  champion: TeamKey,
  runnerUp: TeamKey,
  finalRank: number,
): PostseasonReach {
  if (champion === team) return 'champion';
  if (runnerUp === team) return 'japanSeries';
  if (finalRank > CLIMAX_SERIES_SPOTS) return 'none';
  const state = current.postseason?.year === current.season.year ? current.postseason : null;
  if (!state) return 'climax';
  const central = CENTRAL.includes(team);
  const plays = (series: PostseasonState['series'][keyof PostseasonState['series']]) =>
    Boolean(series && (series.first === team || series.second === team));
  if (plays(state.series[central ? 'centralFinal' : 'pacificFinal'])) return 'climaxFinal';
  if (plays(state.series[central ? 'centralFirst' : 'pacificFirst'])) return 'climaxFirst';
  return 'climax';
}

/** The year's 交流戦 winner, once every interleague game has been played. */
function interleagueChampion(schedule: SeasonState['schedule']): ChampionRecord['interleague'] {
  const games = schedule.filter((game) => game.isInterleague);
  if (!games.length || games.some((game) => !game.played)) return undefined;
  const standings = calcInterleagueStandings(schedule);
  const champion = (Object.keys(standings) as TeamKey[]).find((key) => standings[key].rank === 1);
  if (!champion) return undefined;
  const { w, l, d } = standings[champion];
  return { champion, w, l, d };
}

/** Record the Japan Series champion and the postseason's facts. */
export function applyChampionship(
  current: RuntimeState,
  champion: TeamKey,
  runnerUp: TeamKey,
  events: NarrativeEvent[] = [],
  boxScores: Record<string, GameBoxScore> = {},
): RuntimeState {
  if (!current.teams) return current;
  const team = current.teams[champion];
  const lineup = bestLineup(team).map((player) => ({
    playerId: player.id,
    playerName: player.name,
    pos: player._assignedPos ?? player.pos ?? '',
    isPitcher: player.isP,
  }));
  const teamStats = aggregateTeamStats(team, current.leagueAccumulated);
  const standing = current.standings[champion];
  const record: ChampionRecord = {
    year: current.season.year,
    champion,
    runnerUp,
    keyBatters: team.fielders
      .slice()
      .sort((first, second) => calcOVR(second, second.pos) - calcOVR(first, first.pos))
      .slice(0, 2)
      .map((player) => player.name),
    keyPitchers: team.pitchers
      .slice()
      .sort((first, second) => calcOVR(second, second.pos) - calcOVR(first, first.pos))
      .slice(0, 2)
      .map((player) => player.name),
    lineup,
    teamStats,
    record: standing ? { w: standing.w, l: standing.l, d: standing.d } : undefined,
    interleague: interleagueChampion(current.season.schedule),
    series: postseasonOutcomes(current.postseason),
  };
  const evaluation = managerEvaluation(current, champion, runnerUp);
  const year = current.season.year;
  // Postseason feats count apart from the regular season's; the series MVPs are kept
  // when the year is closed (applyOffseasonCompletion replaces only regular-season honors).
  const recorded = mergeAchievements(
    current.achievementHistory,
    detectFeatAchievements(Object.values(boxScores), current.achievementHistory),
  );
  const seriesHonors = selectPostseasonHonors(year, Object.values(boxScores), champion, runnerUp);
  const noticesBefore = evaluation?.notices ?? current.notices;
  const championHistory = [
    ...current.championHistory.filter((entry) => entry.year !== current.season.year),
    record,
  ];
  // 8b: the season over, the winter's Hall of Fame vote is counted.
  const hallOfFameNotices = current.playerTeam
    ? createHallOfFameVoteNotices(
        {
          teams: current.teams,
          retiredPlayers: current.retiredPlayers,
          overseasPlayers: current.overseasPlayers,
          leagueCareerAccumulated: current.leagueCareerAccumulated,
          yearlyStats: current.yearlyStats,
          championHistory,
          awardHistory: current.awardHistory,
          honorHistory: current.honorHistory,
          narrativeEvents: current.narrativeEvents,
        },
        year,
        current.playerTeam,
      )
    : [];
  const next: RuntimeState = {
    ...current,
    ...(evaluation ?? {}),
    ...withNarrativeEvents(current, events),
    championHistory,
    achievementHistory: recorded.history,
    honorHistory: seriesHonors.length
      ? [
          ...current.honorHistory.filter(
            (honor) => honor.year !== year || !POSTSEASON_HONOR_IDS.includes(honor.honorId),
          ),
          ...seriesHonors,
        ]
      : current.honorHistory,
    notices: current.playerTeam
      ? mergeNotices(noticesBefore, [
          ...createPostseasonHonorNotices(seriesHonors, current.playerTeam, year),
          ...createAchievementNotices(recorded.added, current.playerTeam),
          ...hallOfFameNotices,
        ])
      : noticesBefore,
    gameBoxScores: { ...current.gameBoxScores, ...boxScores },
    gameSummaries: {
      ...current.gameSummaries,
      ...Object.fromEntries(Object.entries(boxScores).map(([id, box]) => [id, toSummary(box)])),
    },
    autosaveSeq: nextAutosaveSeq(),
  };
  return next;
}

/** Archive the completed year and open the next season with the offseason's rosters. */
export function applyOffseasonCompletion(
  current: RuntimeState,
  teams: Teams,
  developmentNotices: Notice[] = [],
  events: NarrativeEvent[] = [],
  retired: Player[] = [],
  overseas: Player[] = current.overseasPlayers,
  /** おまかせ with the front office in charge: the user's club invests in its facilities
   * as the CPU clubs do. */
  frontOffice = false,
): RuntimeState {
  // Every club, the user's included, opens the season with a fresh 一軍 registration.
  // A 練習方針 stays with the user's club; players who left it this winter train balanced.
  // The winter heals every injury and rests everyone (openOffseason did this when the
  // winter opened; a winter saved before that rule opens the season rested all the same).
  const rested = restTeamsOverWinter(teams);
  const rosteredTeams = assignAllActiveRosters(
    current.playerTeam ? withTrainingPoliciesOnlyAt(rested, current.playerTeam) : rested,
  );
  if (!current.playerTeam) return current;
  // A duplicate completion callback belongs to the already committed old year.
  if (events.some((event) => event.year !== current.season.year)) return current;
  const completedYear = current.season.year;
  const activeIds = new Set(
    Object.values(rosteredTeams).flatMap((team) =>
      [...team.pitchers, ...team.fielders].map((player) => player.id),
    ),
  );
  const abroadIds = new Set(overseas.map((player) => player.id));
  const seasonRecords = current.teams
    ? createPlayerSeasonRecords(completedYear, current.teams, current.leagueAccumulated)
    : [];
  const seasonTitles = current.teams
    ? selectSeasonTitles(
        completedYear,
        current.teams,
        current.leagueAccumulated,
        Object.fromEntries(
          Object.entries(current.standings).map(([teamKey, standing]) => [teamKey, standing.g]),
        ),
      )
    : [];
  const seasonHonors = current.teams
    ? selectSeasonHonors(
        completedYear,
        current.teams,
        current.leagueAccumulated,
        current.standings,
        completeGamesByPitcher(Object.values(current.gameBoxScores), completedYear),
        current.yearlyStats,
      )
    : [];
  // The series MVPs were chosen when the postseason ended; only the regular season's
  // honors are (re)decided here.
  const keptHonors = current.honorHistory.filter(
    (record) => record.year !== completedYear || !REGULAR_SEASON_HONOR_IDS.includes(record.honorId),
  );
  const vacantHonors =
    current.teams && !seasonHonors.some((honor) => honor.honorId === 'sawamura')
      ? (['sawamura'] as const)
      : [];
  // The season just finished moves every player's popularity.
  const popularity = updateSeasonPopularity(rosteredTeams, {
    year: completedYear,
    stats: current.leagueAccumulated,
    titles: seasonTitles,
    honors: [...seasonHonors, ...keptHonors.filter((record) => record.year === completedYear)],
    achievements: current.achievementHistory.filter((event) => event.year === completedYear),
    champion: current.championHistory.find((record) => record.year === completedYear)?.champion,
    allStar: allStarHonorees(current.allStarHistory ?? [], completedYear),
  });
  const baseTeams = ensureAllTeamsJerseyNumbers(popularity.teams, current.retiredNumbers);
  const normalizedFac = normalizeClubFacilitiesMap(current.clubFacilities, baseTeams);
  // Every club keeps its facilities running first; the CPU clubs invest from what is left.
  const upkeep = payFacilityUpkeep(baseTeams, normalizedFac);
  const upkeepNotice = facilityUpkeepNotice(
    upkeep.records.find((record) => record.teamKey === current.playerTeam),
    completedYear,
  );
  const cpuFacResult = cpuAutoUpgradeFacilities(
    upkeep.teams,
    upkeep.facilitiesMap,
    frontOffice ? null : current.playerTeam,
    completedYear,
    current.worldId,
  );
  const frontOfficeNotice = frontOffice
    ? facilityInvestmentNotice(
        upkeep.facilitiesMap[current.playerTeam],
        cpuFacResult.facilitiesMap[current.playerTeam],
        current.playerTeam,
        completedYear,
      )
    : null;
  const nextTeams = cpuFacResult.teams;
  const nextFacilities = cpuFacResult.facilitiesMap;
  const year = completedYear + 1;
  // 7b: the goal leans on where the club finished the season just played too.
  const nextExpectation = seasonExpectation(
    nextTeams,
    current.playerTeam,
    year,
    current.manager.difficulty,
    current.standings[current.playerTeam]?.rank,
  );
  // A new three-year plan when none runs for the club: the first winter of a save from
  // before plans, after one ends, or at a new club.
  const runningPlan = current.manager.midTerm;
  const nextPlan =
    runningPlan?.teamKey === current.playerTeam && !runningPlan.result
      ? null
      : midTermGoalFor(nextTeams, current.playerTeam, year);
  const schedule = generateSchedule(year);
  // Opening day starts unplayed: the first advance plays it whole, like any other day.
  const next: RuntimeState = {
    ...current,
    teams: nextTeams,
    clubFacilities: nextFacilities,
    ...withNarrativeEvents(current, [
      ...events,
      ...seasonReviewEvents(
        completedYear,
        current.standings,
        current.championHistory.find((c) => c.year === completedYear)?.champion,
        {
          titles: seasonTitles,
          schedule: current.season.schedule,
          teams: current.teams ?? undefined,
          ownerReview: ownerReviewFor(current, completedYear),
        },
      ),
      ...breakthroughEvents(completedYear, seasonTitles, current.awardHistory),
    ]),
    // A player back on a roster (returning from MLB) is no longer a departed one, and one
    // playing in MLB has not retired (7d: such a player was filed with the winter's exits,
    // and shown as 引退, until coming home).
    retiredPlayers: [
      ...new Map([...current.retiredPlayers, ...retired].map((p) => [p.id, p])).values(),
    ].filter((player) => !activeIds.has(player.id) && !abroadIds.has(player.id)),
    overseasPlayers: overseas.map(withBalancedTraining),
    screen: 'season',
    // The year's postseason is in the record books now, and the winter is over.
    postseason: null,
    offseason: null,
    season: { year, schedule },
    rotN: createEmptyRotations(),
    lineup: recommendedLineup(nextTeams[current.playerTeam]),
    lineupPlan: [],
    // A new season starts from the AI's staff; last year's plan names departed pitchers.
    pitcherPlan: createEmptyPitcherPlan(),
    standings: calcStandings(schedule),
    accumulated: {},
    leagueAccumulated: {},
    farm: null,
    streaks: null,
    matchups: null,
    yearlyStats: {
      ...current.yearlyStats,
      [String(completedYear)]: seasonRecords,
    },
    awardHistory: [
      ...current.awardHistory.filter((record) => record.year !== completedYear),
      ...seasonTitles,
    ],
    honorHistory: [...keptHonors, ...seasonHonors],
    championHistory: current.championHistory.map((record) =>
      record.year === completedYear && current.teams
        ? { ...record, vacantHonors: vacantHonors.length ? [...vacantHonors] : undefined }
        : record,
    ),
    manager: {
      ...current.manager,
      expectation: nextExpectation,
      ...(nextPlan ? { midTerm: nextPlan } : {}),
    },
    notices: mergeNotices(current.notices, [
      ...createCrownNotices(seasonHonors, vacantHonors, current.playerTeam, completedYear),
      expectationNotice(nextExpectation, current.playerTeam, current.manager.trust),
      ...(nextPlan ? [midTermNotice(nextPlan)] : []),
      ...createPopularityNotices(popularity.changes, current.playerTeam, completedYear),
      ...developmentNotices,
      ...(upkeepNotice ? [upkeepNotice] : []),
      ...(frontOfficeNotice ? [frontOfficeNotice] : []),
      {
        id: `active-roster:${year}:${current.playerTeam}`,
        kind: 'system',
        title: `${year}年の開幕一軍を登録`,
        body: `投手${ACTIVE_ROSTER_BALANCE.pitchers}人・野手${ACTIVE_ROSTER_BALANCE.limit - ACTIVE_ROSTER_BALANCE.pitchers}人を一軍に登録しました。「一軍・二軍」タブで入れ替えられます。`,
        tone: 'info',
        date: `${year}年開幕`,
        teamKey: current.playerTeam,
      },
    ]),
    lastGame: null,
    autosaveSeq: nextAutosaveSeq(),
  };
  // A new season: the oldest season with every box score kept moves on by one.
  const gameBoxScores = retainedBoxScores({ ...next, year });
  return gameBoxScores === next.gameBoxScores ? next : { ...next, gameBoxScores };
}

/** What the user's club paid to keep its facilities running, and what it let slip. */
/** The front office's facility investment for the user's club under おまかせ. */
export function facilityInvestmentNotice(
  before: ClubFacilities | undefined,
  after: ClubFacilities | undefined,
  teamKey: TeamKey,
  year: number,
): Notice | null {
  if (!before || !after) return null;
  const raised = FACILITY_DEPARTMENTS.filter((dept) => after[dept] > before[dept]);
  if (!raised.length) return null;
  return {
    id: `facility-front-office:${year}:${teamKey}`,
    kind: 'system',
    title: 'フロントが球団施設を強化',
    body: `${raised
      .map((dept) => `${DEPARTMENT_SHORT_LABELS[dept]} Lv${before[dept]}→Lv${after[dept]}`)
      .join('、')}に強化しました（費用は内部留保から）。`,
    tone: 'good',
    date: `${year}年オフ`,
    teamKey,
  };
}

export function facilityUpkeepNotice(
  record: FacilityUpkeepRecord | undefined,
  year: number,
): Notice | null {
  if (!record) return null;
  const paid = `${record.paid.toLocaleString('ja-JP')}万円`;
  if (record.downgraded.length) {
    const slipped = record.downgraded
      .map((step) => `${DEPARTMENT_SHORT_LABELS[step.dept]} Lv${step.from}→Lv${step.to}`)
      .join('、');
    return {
      id: `facility-upkeep:${year}:${record.teamKey}`,
      kind: 'system',
      title: '資金不足で球団施設を縮小',
      body: `維持費をまかなえず、${slipped}に縮小しました（支払った維持費 ${paid}）。`,
      tone: 'warn',
      date: `${year}年オフ`,
      teamKey: record.teamKey,
    };
  }
  return {
    id: `facility-upkeep:${year}:${record.teamKey}`,
    kind: 'system',
    title: `球団施設の維持費 ${paid}`,
    body: `スカウト網・二軍施設・メディカルの年間維持費 ${paid}を、内部留保から優先して支払いました。`,
    tone: 'info',
    date: `${year}年オフ`,
    teamKey: record.teamKey,
  };
}

/** The owner's verdict on a finished season, for the season-review article. */
function ownerReviewFor(current: RuntimeState, year: number) {
  const season = current.manager.history.find((entry) => entry.year === year);
  if (!season || !current.playerTeam) return undefined;
  return {
    teamKey: current.playerTeam,
    targetLabel: season.targetLabel,
    grade: season.grade,
    gradeLabel: GRADE_LABEL[season.grade],
  };
}

/** The owner's goal for the new season, announced on opening day. */
/** The owner sets a three-year plan. */
export function midTermNotice(plan: MidTermGoal): Notice {
  return {
    id: `manager:mid-term-set:${plan.fromYear}:${plan.teamKey}`,
    kind: 'race',
    title: `中期計画「${MID_TERM_LABEL[plan.kind]}」`,
    body: `オーナーは${plan.fromYear}〜${plan.toYear}年の3年計画として「${midTermDetail(plan)}」を掲げた。期間中に一度でも果たせば信頼度と予算が上がり、届かなければ信頼度が下がる。`,
    tone: 'info',
    date: `${plan.fromYear}年開幕`,
    teamKey: plan.teamKey,
  };
}

export function expectationNotice(
  expectation: SeasonExpectation,
  playerTeam: TeamKey,
  trust: number,
): Notice {
  return {
    id: `manager:goal:${expectation.year}:${playerTeam}`,
    kind: 'race',
    title: `${expectation.year}年の目標は「${expectation.label}」`,
    body: `戦力はリーグ${expectation.strengthRank}番手${expectation.previousRank ? `、昨季は${expectation.previousRank}位` : ''}。オーナーは${expectation.targetRank === 1 ? '優勝' : `${expectation.targetRank}位以内`}を求めています（信頼度 ${trust}・${trustLabel(trust)}）。`,
    tone: 'info',
    date: `${expectation.year}年開幕`,
    teamKey: playerTeam,
  };
}

/** The winter plan the CPU chose for the user's club when it manages the offseason. */
function clubPlanNotice(
  team: Team | undefined,
  outcome: SeasonOutcome,
  year: number,
): Notice | null {
  if (!team) return null;
  const plan = clubPlanFor(team, outcome);
  if (plan.mode === 'balanced') return null;
  return {
    id: `club-plan:${year}:${team.key}`,
    kind: 'system',
    title: `今オフの編成方針：${CLUB_PLAN_LABEL[plan.mode]}`,
    body:
      plan.mode === 'rebuild'
        ? `勝率${plan.winPct.toFixed(3).replace(/^0/, '')}・主力の平均${plan.coreAge.toFixed(1)}歳。ベテランを出して若手を集めます。`
        : `勝率${plan.winPct.toFixed(3).replace(/^0/, '')}。FAで即戦力の獲得に動きます。`,
    tone: 'info',
    date: `${year}年オフ`,
    teamKey: team.key,
  };
}

/** How the season that just ended went, for club revenue and FA decisions. */
export function seasonOutcome(
  current: Pick<RuntimeState, 'standings' | 'championHistory' | 'season'>,
): SeasonOutcome {
  const record = current.championHistory.find((entry) => entry.year === current.season.year);
  return {
    standings: current.standings,
    champion: record?.champion ?? null,
    runnerUp: record?.runnerUp ?? null,
  };
}

/** The three parts of a year handed to the CPU, in order. */
export type AutoAdvancePhase = 'season' | 'postseason' | 'offseason';
export const AUTO_ADVANCE_PHASES: readonly AutoAdvancePhase[] = [
  'season',
  'postseason',
  'offseason',
];

/**
 * One whole year handed to the CPU: the rest of the regular season, the postseason, and an
 * offseason in which the user's club is managed like every other (cuts, signings, the
 * draft, mandatory retirement). Starts from wherever the year currently stands.
 */
export function advanceOneYear(current: RuntimeState): RuntimeState {
  if (!current.teams || !current.playerTeam) return { ...current };
  return AUTO_ADVANCE_PHASES.reduce(advanceYearPhase, current);
}

/**
 * One part of advanceOneYear. Running the three in order is advanceOneYear itself, so the
 * app can paint its progress between them without changing a single draw.
 */
export function advanceYearPhase(current: RuntimeState, phase: AutoAdvancePhase): RuntimeState {
  if (!current.teams || !current.playerTeam) return { ...current };
  if (phase === 'season') {
    if (current.season.schedule.every((game) => game.played)) return current;
    let run = startAutoSeason(current);
    while (!autoSeasonDone(run)) run = playAutoSeasonMonth(run);
    return finishAutoSeason(run);
  }
  if (phase === 'postseason') return autoPostseason(current);
  // A dismissed manager chooses the next club before the winter: おまかせ stops here.
  if (current.manager.dismissal) return { ...current };
  return autoOffseason(current, current.playerTeam);
}

/**
 * A skip played in parts, so the app can paint between them: the 「全試合」 and 「1か月」
 * buttons and おまかせ進行's season. It draws exactly what the one skip it stands for
 * (applySkip(start, mode, manageUserRoster)) draws: every part plays on the same rosters
 * with the same 一軍 review dates, day context and carried lineup, every game sees the
 * season as it stands before it (the start plus every part played), and the results are
 * put together and applied once at the end, as one skip's would be.
 *
 * A part is a week (5 of the user's games, no more than the run has left) or, for おまかせ's
 * season, to the end of a month: a skip of n of the user's games stops at the end of the day
 * of its n-th game, so every part ends at a day the whole would pass through, and the last
 * part, like the whole, plays out the season when it reaches the user's last game. 8a: a
 * run's stop conditions are asked at each day boundary of each part, the first included, so
 * the parts stop where the whole would.
 */
export interface SkipRun {
  start: RuntimeState;
  mode: 'month' | 'season';
  /** How much one part plays: a week, or (a season only) a month. */
  part: 'week' | 'month';
  /** おまかせ進行: the AI manages the user's club too (lineup, staff, 一軍). */
  manageUserRoster: boolean;
  /** The user's games the skip plays, or null when it plays out the season (a season skip,
   * or a month skip that reaches the user's last game, as in skipGames). */
  target: number | null;
  teams: Teams;
  reviews: Map<TeamKey, string>;
  /** The season's farm games, the start's plus every part's. */
  farm: FarmLedger;
  /** The season's stats before the next part: the start plus every part played. */
  seasonSoFar: AccumulatedStats;
  result: SkipResult;
  /** This year's All-Star game, played inside the part that crosses the break (once). */
  allStar: { break: NonNullable<ReturnType<typeof allStarBreakHook>>; played: boolean } | null;
  /** 8a: 自動で止まる条件; a part that meets one ends the run there (result.stop). */
  stopAtDay: SkipStopAt | null;
}

const userGamesLeft = (schedule: readonly ScheduleGame[], team: TeamKey): number =>
  schedule.filter((game) => !game.played && (game.homeKey === team || game.awayKey === team))
    .length;

export function startSkipRun(
  current: RuntimeState,
  mode: 'month' | 'season',
  manageUserRoster = false,
  part: 'week' | 'month' = 'week',
  stopAtDay: SkipStopAt | null = null,
): SkipRun {
  const allStar = allStarBreakHook(current);
  const team = current.playerTeam as TeamKey;
  const left = userGamesLeft(current.season.schedule, team);
  const month = monthSkipTarget(current.season.schedule, team);
  return {
    start: current,
    mode,
    // A month is played in weeks: a month-sized part could run past its end.
    part: mode === 'month' ? 'week' : part,
    manageUserRoster,
    target: mode === 'month' && left > month ? month : null,
    stopAtDay,
    teams: { ...(current.teams as Teams) },
    reviews: rosterReviewMap(current),
    farm: copyFarmLedger(current.farm),
    allStar: allStar ? { break: allStar, played: false } : null,
    seasonSoFar: current.leagueAccumulated,
    result: {
      sched: current.season.schedule,
      rotN: current.rotN,
      distStats: {},
      leagueDistStats: {},
      gameSummaries: {},
      gameBoxScores: {},
      allGameBoxes: [],
      narrativeEvents: [],
      playLogs: {},
      midSeasonShifts: [],
      // A manual skip carries the user's plan from part to part, as from game to game.
      userLineup: manageUserRoster ? null : userLineupPlan(current).plan,
      lineupHolds: userLineupPlan(current).holds,
      lineupSubstitutions: [],
      lineupRestorations: [],
      stop: null,
    },
  };
}

export function skipRunDone(run: SkipRun): boolean {
  const { sched } = run.result;
  if (run.result.stop || sched.every((game) => game.played)) return true;
  if (run.target === null) return false;
  const team = run.start.playerTeam as TeamKey;
  const played = userGamesLeft(run.start.season.schedule, team) - userGamesLeft(sched, team);
  return played >= run.target;
}

/** The date of the next game the run will play, for its progress line. */
export const skipRunNextDate = (run: SkipRun): string | null =>
  run.result.sched.find((game) => !game.played)?.date ?? null;

/** How far a run has got: the user's games played of those it plays, and the next date. */
export interface SkipProgress {
  mode: 'month' | 'season';
  played: number;
  total: number;
  date: string | null;
  /** The games are played; the autosave is being written before the screen is free. */
  saving?: boolean;
}

export function skipRunProgress(run: SkipRun): SkipProgress {
  const team = run.start.playerTeam as TeamKey;
  const before = userGamesLeft(run.start.season.schedule, team);
  return {
    mode: run.mode,
    played: before - userGamesLeft(run.result.sched, team),
    total: run.target ?? before,
    date: skipRunNextDate(run),
  };
}

export function playSkipPart(run: SkipRun): SkipRun {
  const { start, result, manageUserRoster } = run;
  const { allStar } = run;
  // Each part starts its own skip, so the break hook is handed in only until it has run.
  const allStarHook =
    allStar && !allStar.played
      ? {
          ...allStar.break.hook,
          run: (input: Parameters<typeof allStar.break.hook.run>[0]) => {
            allStar.played = true;
            allStar.break.hook.run(input);
          },
        }
      : null;
  const part = skipGamesWithPitcherPlan(
    result.sched,
    run.teams,
    result.rotN,
    start.playerTeam as TeamKey,
    run.part,
    start.leagueAccumulated,
    // As applySkip: おまかせ進行 hands the lineup and staff to the AI.
    manageUserRoster ? createEmptyPitcherPlan() : start.pitcherPlan,
    run.seasonSoFar,
    manageUserRoster,
    manageUserRoster ? null : result.userLineup,
    manageUserRoster ? null : start.tactics,
    run.reviews,
    allStarHook,
    {
      ...seasonDayContext(start),
      farm: run.farm,
      userLineupHolds: result.lineupHolds,
      restoreInjured: start.lineupAutoRestore !== false,
      // A part plays no more of the user's games than the run has left, so it ends where
      // the run would; and asks the run's stop conditions at each of its days.
      ...(run.target !== null ? { userGameLimit: run.target - skipRunProgress(run).played } : {}),
      ...(run.stopAtDay ? { stopAtDay: run.stopAtDay } : {}),
    },
  );
  return {
    ...run,
    seasonSoFar: mergeStats(run.seasonSoFar, part.leagueDistStats),
    result: {
      sched: part.sched,
      rotN: part.rotN,
      distStats: mergeStats(result.distStats, part.distStats),
      leagueDistStats: mergeStats(result.leagueDistStats, part.leagueDistStats),
      gameSummaries: { ...result.gameSummaries, ...part.gameSummaries },
      gameBoxScores: { ...result.gameBoxScores, ...part.gameBoxScores },
      allGameBoxes: [...result.allGameBoxes, ...part.allGameBoxes],
      narrativeEvents: [...result.narrativeEvents, ...part.narrativeEvents],
      playLogs: { ...result.playLogs, ...part.playLogs },
      midSeasonShifts: [...result.midSeasonShifts, ...part.midSeasonShifts],
      userLineup: manageUserRoster ? null : part.userLineup,
      lineupHolds: part.lineupHolds,
      lineupSubstitutions: [...result.lineupSubstitutions, ...part.lineupSubstitutions],
      lineupRestorations: [...result.lineupRestorations, ...part.lineupRestorations],
      stop: part.stop,
    },
  };
}

/** The parts played so far, applied to `run.start` as one skip. */
export function finishSkipRun(run: SkipRun): RuntimeState {
  return applySkip(run.start, run.mode, run.manageUserRoster, {
    teams: run.teams,
    result: run.result,
    allStarRecord: run.allStar?.break.record() ?? null,
    allStarPlayLogs: run.allStar?.break.playLogs() ?? [],
    reviews: run.reviews,
    farm: run.farm,
  });
}

/** Whether `current` still holds everything `run` was played from, so finishing the run
 * on it gives what one skip from it would. */
export const skipRunStillApplies = (current: RuntimeState, run: SkipRun): boolean => {
  const { start } = run;
  return (
    current.season === start.season &&
    current.teams === start.teams &&
    current.rotN === start.rotN &&
    current.leagueAccumulated === start.leagueAccumulated &&
    current.playerTeam === start.playerTeam &&
    // A manual skip plays the saved lineup, 作戦方針 and staff plan.
    (run.manageUserRoster ||
      (current.lineup === start.lineup &&
        current.lineupPlan === start.lineupPlan &&
        current.lineupAutoRestore === start.lineupAutoRestore &&
        current.tactics === start.tactics &&
        current.pitcherPlan === start.pitcherPlan))
  );
};

/**
 * おまかせ進行's regular season: the rest of it handed to the CPU, a month per part
 * (applySkip(current, 'season', true) in parts; see SkipRun).
 */
export type AutoSeasonRun = SkipRun;
export const startAutoSeason = (current: RuntimeState): AutoSeasonRun =>
  startSkipRun(current, 'season', true, 'month');
export const autoSeasonDone = skipRunDone;
export const autoSeasonNextDate = skipRunNextDate;
export const playAutoSeasonMonth = playSkipPart;
export const finishAutoSeason = finishSkipRun;

/** The rest of the postseason, played by the CPU from wherever it stands. */
function autoPostseason(state: RuntimeState): RuntimeState {
  const year = state.season.year;
  if (state.championHistory.some((record) => record.year === year)) return state;
  const teams = { ...(state.teams as Teams) };
  const opened =
    state.postseason?.year === year
      ? state.postseason
      : createPostseason({ standings: state.standings, schedule: state.season.schedule, year });
  const played = completePostseason(opened, teams, { accumulated: state.leagueAccumulated });
  const results = postseasonResults(played.state);
  if (!results) return state;
  return applyChampionship(
    { ...state, teams, postseason: played.state },
    results.japanSeries.winner,
    postseasonRunnerUp(results),
    postseasonNarrativeEvents(results),
    postseasonBoxScores(results),
  );
}

/**
 * The whole offseason with the user's club managed like the others, run the way the
 * offseason screen runs it: the winter's training on the opened rosters before the
 * markets, a second, shorter CPU trade round, and a draft in which every club bids on what
 * its own scouts see and the class meets the pro game (新人の適応) once it is in.
 */
function autoOffseason(state: RuntimeState, playerTeam: TeamKey): RuntimeState {
  const year = state.season.year;
  const teams = state.teams as Teams;
  const events: NarrativeEvent[] = [];
  const frontOffice = state.autoFrontOffice !== false;
  const winter = {
    year,
    seasonStats: state.leagueAccumulated,
    playerTeam,
    // With the front office in charge, an empty coaching post is filled by the club's own
    // staff coach for the winter, as at every CPU club; appointed coaches stay.
    coachingStaff: frontOffice
      ? { ...standardCoachingStaff(teams[playerTeam], year), ...state.coachingStaff }
      : state.coachingStaff,
    clubFacilities: state.clubFacilities,
    // おまかせ runs the user's 師弟自主トレ and skill lab as a CPU club runs its own.
    autoCamps: true,
    cpuTraining: difficultyRules(state.manager.difficulty).cpuWinterTraining,
  };
  const facilities = normalizeClubFacilitiesMap(state.clubFacilities, teams);
  const scoutingByTeam = Object.fromEntries(
    (Object.keys(teams) as TeamKey[]).map((key) => [
      key,
      key === playerTeam
        ? userScoutingPower(
            effectiveScoutingPower(teams[key], facilities[key]),
            state.manager.difficulty,
          )
        : effectiveScoutingPower(teams[key], facilities[key]),
    ]),
  ) as Partial<Record<TeamKey, number>>;
  const developed: { value?: WinterDevelopment } = {};
  const offseason = runFullOffseason(
    teams,
    {
      year,
      seasonStats: state.leagueAccumulated,
      farmStats: state.farm?.stats,
      draftOrder: draftOrderFromStandings(
        state.standings,
        calcInterleagueStandings(state.season.schedule),
      ),
      userTeam: playerTeam,
      outcome: seasonOutcome(state),
      overseas: state.overseasPlayers,
      clubFinanceRules: { teamKey: playerTeam, ...userFinanceRules(state.manager.difficulty) },
      develop: (opened) => {
        developed.value = applyWinterDevelopment(opened, winter);
        return developed.value.teams;
      },
      lateTradeRounds: 3,
      draft: { scoutingByTeam, year, adaptRookies: true },
    },
    { year, date: `${year}年オフ`, emit: (event) => events.push(event) },
  );
  // The development notices compare the club before and after the winter's growth and
  // training, as the offseason screen's do.
  const grown = applyWinterDevelopment(offseason.growth.teams, winter).teams[playerTeam];
  const winterNotices = developed.value
    ? winterDevelopmentNotices(developed.value, winter)
    : { breakthroughs: [], coaching: [], camps: [] };
  const developmentNotices = [
    ...winterNotices.breakthroughs,
    ...createOffseasonDevelopmentNotices(
      offseason.foreignReview.teams[playerTeam],
      grown,
      offseason.growth.awakeEvents,
      playerTeam,
      year,
    ),
    ...winterNotices.coaching,
    ...winterNotices.camps,
    ...createForeignLifecycleNotices(offseason.foreignReview.events, playerTeam, year),
    ...createFreeAgencyNotices(events, playerTeam, year),
    ...offseason.postingRefusals
      .filter((request) => request.teamKey === playerTeam)
      .map((request): Notice => ({
        id: `posting-refused:${year}:${request.player.id}`,
        kind: 'system',
        title: `${request.player.name}のポスティング申請を認めませんでした`,
        body: 'おまかせ進行中のため、球団は移籍を認めず残留させました。本人は不満を抱えたまま、来季を調子が上がらない状態で迎えます。',
        tone: 'warn',
        date: `${year}年オフ`,
        playerId: request.player.id,
        teamKey: playerTeam,
      })),
    clubPlanNotice(state.teams?.[playerTeam], seasonOutcome(state), year),
  ].filter((notice): notice is Notice => notice !== null);
  return applyOffseasonCompletion(
    state,
    offseason.teams,
    developmentNotices,
    events,
    [...offseason.exits.map((exit) => exit.player), ...offseason.retiredAbroad],
    offseason.overseas,
    frontOffice,
  );
}

export interface AdvanceProgress {
  /** Years finished so far. */
  done: number;
  total: number;
  /** The year being played and the part of it, while a year is in progress. */
  year?: number;
  phase?: AutoAdvancePhase;
  /** The month the regular season has reached. */
  month?: number;
  /** The years are played; the autosave is being written before the screen is free. */
  saving?: boolean;
}
