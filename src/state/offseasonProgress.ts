import {
  ensureAllTeamsJerseyNumbers,
  genForeignMarket,
  openOffseason,
  rosterIdsByTeam,
  userFinanceRules,
} from '../engine';
import type {
  AccumulatedStats,
  CoachRole,
  Difficulty,
  FarmStats,
  PendingCompensation,
  ClubCoachingStaff,
  ClubFacilitiesMap,
  DraftPick,
  Player,
  RetiredJerseyRecord,
  SeasonOutcome,
  TeamKey,
  Teams,
} from '../engine';
import type { NarrativeEvent } from '../narrative/types';
import type { FirstRoundBid, LotteryOutcome } from './draftBoard';
import {
  createForeignLifecycleNotices,
  createFreeAgencyNotices,
  createOffseasonDevelopmentNotices,
} from './notices';
import type { TradeOffer } from './offseason';
import type { Notice } from './storage';
import {
  applyWinterDevelopment,
  winterCoachingNotes,
  winterDevelopmentNotices,
} from './winterDevelopment';

export type OffseasonPhase = 'growth' | 'retire' | 'fa' | 'foreign' | 'trade' | 'draft';

export const OFFSEASON_PHASES: readonly OffseasonPhase[] = [
  'growth',
  'retire',
  'fa',
  'foreign',
  'trade',
  'draft',
];

/** The draft as far as it has gone, so a reload resumes it with the same lotteries. */
export interface DraftProgressSnapshot {
  round: number;
  /** Frozen 12-club draft order, so an interleague tiebreak never re-rolls across renders. */
  order?: TeamKey[];
  /** The whole class as it was announced (the board and the summary read from it). */
  initialProspects: Player[];
  prospects: Player[];
  picks: DraftPick[];
  pendingFirstRoundTeams: TeamKey[];
  bids: FirstRoundBid[];
  waves: number;
  lottery: LotteryOutcome | null;
  /** Every pick, once the last round is over (shown as the class summary). */
  finished: DraftPick[] | null;
  /** A lottery the user has still to draw (くじ引き): its result is already in the picks,
   * and the board shows the draft as it stood before it until the lot is drawn. */
  ceremony?: DraftCeremonySnapshot | null;
  /** 8b スカウト派遣: how often the user's scouts have been sent to each prospect. */
  scoutVisits?: Record<string, number>;
}

/** The lottery still to be drawn, and the board before it (counts of the picks and bids
 * made by then, the prospects then available). */
export interface DraftCeremonySnapshot {
  /** Null while the user has still to choose an envelope (`pendingDraw` holds the wave). */
  outcome: LotteryOutcome | null;
  prospectId: string | null;
  pickCount: number;
  bidCount: number;
  prospectIds: string[];
  round: number;
  /** 8b 抽選箱: the wave waiting on the envelope the user draws; nothing of it is in the
   * picks yet. */
  pendingDraw?: DraftPendingDrawSnapshot;
}

/** A first-round wave decided but for the user's own lottery: who took whom as the clubs'
 * lots fell (the user's lot is decided by the envelope the user draws). */
export interface DraftPendingDrawSnapshot {
  wave: number;
  picks: { id: string; teamKey: TeamKey }[];
  unresolvedTeams: TeamKey[];
  bids: Record<string, TeamKey[]>;
}

/** What the winter opened with: growth, the foreign review, MLB moves and pre-draft cuts. */
export interface OffseasonOpening {
  /** The user's club right after growth (the growth step names these players). */
  growthPlayers: Player[];
  /** Growth, awakening, foreign-player and FA notices for the user's club. */
  developmentNotices: Notice[];
  /** How many of the progress' first `events` the opening emitted. */
  eventCount: number;
  /** Everyone who left a roster as the winter opened; they keep a place in the records. */
  exits: Player[];
  /** Each club's players as the winter's moves begin: the CPU clubs keep the ones they add
   * this winter through the final cuts (see CpuRosterOptions.openingRosters). */
  rosters?: Partial<Record<TeamKey, string[]>>;
  /** 8b: the user's foreign players the staff did not renew, as the review left them: the
   * 契約デスク can keep them after all (resignForeignPlayer). */
  foreignReleases?: Player[];
}

export interface MentorshipSessionLog {
  mentorId: string;
  mentorName: string;
  apprenticeId: string;
  apprenticeName: string;
  summary: string;
  prose: string;
}

/** A player of the user's club who asked to be posted to MLB, and the club's answer. The
 * transfer fee (譲渡金) is the player's as they stand when the club consents (postingFee). */
export interface PostingRequest {
  player: Player;
  /** Unanswered until the user decides; an unanswered request is turned down. */
  decision?: 'posted' | 'refused';
}

export interface SkillLabSessionLog {
  playerId: string;
  playerName: string;
  label: string;
  summary: string;
  prose: string;
}

/**
 * The interactive offseason as far as it has gone: the step, the working rosters and
 * markets, and every decision already made. It replaces the season's rosters only when
 * the draft completes, and is saved after every step so a reload resumes the same winter
 * (the same growth, markets, offers and lotteries) instead of drawing a new one.
 */
export interface OffseasonProgress {
  year: number;
  phase: OffseasonPhase;
  opening: OffseasonOpening;
  teams: Teams;
  faMarket: Player[];
  foreignMarket: Player[];
  /** Players in MLB after this winter so far. */
  overseas: Player[];
  /** The user's own retirements. */
  retired: Player[];
  /** Ledger facts collected this winter; published when the offseason completes. */
  events: NarrativeEvent[];
  signed: { fa: Player[]; foreign: Player[] };
  /** The winter's trade offers once the trade step opened: open, made and called off. */
  trades: { open: TradeOffer[]; accepted: TradeOffer[]; withdrawn: TradeOffer[] };
  /** Foreign players the user let go (自由契約) on the foreign step. */
  released: Player[];
  draft: DraftProgressSnapshot | null;
  /** Offseason veteran-apprentice joint training sessions executed this winter (#2). */
  mentorshipLogs?: MentorshipSessionLog[];
  /** Offseason new-pitch / batting-form remodel sessions executed this winter (#3). */
  skillLabLogs?: SkillLabSessionLog[];
  /** Coaching staff winter boost notes (#10). */
  coachingNotes?: string[];
  /** Market players who turned the user's offer down this winter: their answer stands. */
  refused?: string[];
  /** The user's players who asked to be posted to MLB this winter. */
  postingRequests?: PostingRequest[];
  /** The user's 人的補償 protected list; absent, the default (the best 28) applies. */
  protectedIds?: string[];
  /** The user's free agents other clubs signed: a player or cash for the user to choose. */
  pendingCompensations?: PendingCompensation[];
  /** The retirement step's choices, kept until it is confirmed (a reload keeps them). */
  retirement?: RetirementChoices;
  /** 8b: the foreign players of `opening.foreignReleases` the user kept after all. */
  resignedForeign?: string[];
  /** 8b: back on the FA or foreign step from the trades, for what is left on the market:
   * leaving it returns to the trades without another round of CPU bidding. */
  marketRevisit?: boolean;
}

/** What the user has chosen on the retirement step before confirming it. A coaching post
 * or a retired number goes with a player's retirement: it takes effect when the player
 * retires, and falls away if the player is taken off the list. */
export interface RetirementChoices {
  retireIds: string[];
  releaseIds: string[];
  coachOffers: Array<{ role: CoachRole; playerId: string }>;
  jerseys: RetiredJerseyRecord[];
}

export const emptyRetirementChoices = (): RetirementChoices => ({
  retireIds: [],
  releaseIds: [],
  coachOffers: [],
  jerseys: [],
});

/**
 * The winter as it opens: the foreign review, growth, MLB moves, FA declarations and the
 * pre-draft cuts, then the foreign market, drawn in that order (the order the offseason
 * screen has always drawn them in). Done once per winter; the result is saved, so a reload
 * shows the same growth and markets.
 */
export function openOffseasonProgress(input: {
  teams: Teams;
  year: number;
  seasonStats: AccumulatedStats;
  /** The season's 二軍成績, for growth. */
  farmStats?: FarmStats | null;
  outcome: SeasonOutcome;
  playerTeam: TeamKey;
  overseas: Player[];
  coachingStaff?: ClubCoachingStaff;
  retiredNumbers?: readonly RetiredJerseyRecord[];
  clubFacilities?: ClubFacilitiesMap;
  /** Whether the CPU clubs train over the winter (難易度). On unless said otherwise. */
  cpuTraining?: boolean;
  /** The user's club's budget ceiling and levy at the difficulty (難易度). */
  difficulty?: Difficulty;
}): OffseasonProgress {
  const {
    teams,
    year,
    seasonStats,
    outcome,
    playerTeam,
    overseas,
    coachingStaff,
    retiredNumbers,
    clubFacilities,
    cpuTraining,
  } = input;
  const events: NarrativeEvent[] = [];
  const opened = openOffseason(
    teams,
    {
      year,
      seasonStats,
      farmStats: input.farmStats,
      outcome,
      userTeam: playerTeam,
      overseas,
      clubFinanceRules: { teamKey: playerTeam, ...userFinanceRules(input.difficulty) },
    },
    { year, date: `${year}年オフ`, emit: (event) => events.push(event) },
  );
  const foreignMarket = genForeignMarket(year + 1, opened.teams);
  const { foreignReview, growth } = opened;

  // The winter's training, on the rosters the screens show (growth) and the ones the
  // winter goes on with (opened); the same seeded draws on both.
  const winter = { year, seasonStats, playerTeam, coachingStaff, clubFacilities, cpuTraining };
  const developedGrowth = applyWinterDevelopment(growth.teams, winter);
  const developed = applyWinterDevelopment(opened.teams, winter);
  const coachingNotes = winterCoachingNotes(developed, year);
  const coachedTeams = ensureAllTeamsJerseyNumbers(developed.teams, retiredNumbers ?? []);
  const grown = developedGrowth.teams[playerTeam];
  const winterNotices = winterDevelopmentNotices(developed, winter);

  const developmentNotices = [
    ...winterNotices.breakthroughs,
    ...createOffseasonDevelopmentNotices(
      foreignReview.teams[playerTeam],
      grown,
      growth.awakeEvents,
      playerTeam,
      year,
    ),
    ...winterNotices.coaching,
    ...createForeignLifecycleNotices(foreignReview.events, playerTeam, year),
    ...createFreeAgencyNotices(events, playerTeam, year),
  ];
  return {
    year,
    phase: 'growth',
    opening: {
      growthPlayers: [...grown.fielders, ...grown.pitchers],
      developmentNotices,
      eventCount: events.length,
      // With the players who ended their careers in MLB, so the winter files them as retired.
      exits: [
        ...[...foreignReview.exits, ...opened.mlb.exits, ...opened.prepared.exits].map(
          (exit) => exit.player,
        ),
        ...opened.retiredAbroad,
      ],
      rosters: rosterIdsByTeam(coachedTeams, opened.declared),
      foreignReleases: foreignReview.exits
        .filter(
          (exit) => exit.teamKey === playerTeam && exit.reason === 'foreignRelease' && exit.renewal,
        )
        .map((exit) => exit.renewal!),
    },
    teams: coachedTeams,
    faMarket: opened.freeAgentMarket,
    foreignMarket,
    overseas: opened.overseas,
    retired: [],
    events,
    signed: { fa: [], foreign: [] },
    // Offers are asked for once, when the trade step opens (no random draw), and kept here.
    trades: { open: [], accepted: [], withdrawn: [] },
    released: [],
    draft: null,
    mentorshipLogs: [],
    skillLabLogs: [],
    coachingNotes,
    refused: [],
    postingRequests: opened.mlb.postingRequests
      .filter((request) => request.teamKey === playerTeam)
      .map((request) => ({ player: request.player })),
    pendingCompensations: [],
  };
}
