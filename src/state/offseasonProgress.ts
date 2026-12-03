import {
  applyClubCoachingBonus,
  applyFarmFacilityOffseasonBonus,
  applyPlayingTimeBreakthroughs,
  describeBreakthroughAwakeningProse,
  describeCoachingImpactNote,
  ensureAllTeamsJerseyNumbers,
  genForeignMarket,
  openOffseason,
} from '../engine';
import type {
  AccumulatedStats,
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
}

export interface MentorshipSessionLog {
  mentorId: string;
  mentorName: string;
  apprenticeId: string;
  apprenticeName: string;
  summary: string;
  prose: string;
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
}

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
  outcome: SeasonOutcome;
  playerTeam: TeamKey;
  overseas: Player[];
  coachingStaff?: ClubCoachingStaff;
  retiredNumbers?: readonly RetiredJerseyRecord[];
  clubFacilities?: ClubFacilitiesMap;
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
  } = input;
  const events: NarrativeEvent[] = [];
  const opened = openOffseason(
    teams,
    { year, seasonStats, outcome, userTeam: playerTeam, overseas },
    { year, date: `${year}年オフ`, emit: (event) => events.push(event) },
  );
  const foreignMarket = genForeignMarket(year + 1);
  const { foreignReview, growth } = opened;

  // Apply coaching staff winter training bonus on the user's club using isolated hash RNG (#10).
  const coachedGrown = applyClubCoachingBonus(growth.teams[playerTeam], coachingStaff, year);
  const coachedPrepared = applyClubCoachingBonus(opened.teams[playerTeam], coachingStaff, year);
  const coachingNotes = coachedPrepared.summaries.map((s) => describeCoachingImpactNote(s, year));

  let evolvedGrowthTeams: Teams = { ...growth.teams, [playerTeam]: coachedGrown.team };
  let evolvedPreparedTeams: Teams = { ...opened.teams, [playerTeam]: coachedPrepared.team };

  if (clubFacilities && Object.keys(clubFacilities).length > 0) {
    evolvedGrowthTeams = applyFarmFacilityOffseasonBonus(evolvedGrowthTeams, clubFacilities, year);
    evolvedPreparedTeams = applyFarmFacilityOffseasonBonus(
      evolvedPreparedTeams,
      clubFacilities,
      year,
    );
  }

  const brkGrowth = applyPlayingTimeBreakthroughs(evolvedGrowthTeams, seasonStats, year);
  const brkPrepared = applyPlayingTimeBreakthroughs(evolvedPreparedTeams, seasonStats, year);
  evolvedGrowthTeams = brkGrowth.teams;
  evolvedPreparedTeams = brkPrepared.teams;

  const coachedTeams = ensureAllTeamsJerseyNumbers(evolvedPreparedTeams, retiredNumbers ?? []);
  const grown = evolvedGrowthTeams[playerTeam];

  const coachingNotices: Notice[] = coachingNotes.map((note, idx) => ({
    id: `coach-bonus:${year}:${playerTeam}:${idx}`,
    kind: 'growth',
    title: 'コーチ陣の冬季特別指導成果',
    body: note,
    tone: 'good',
    date: `${year}年オフ`,
    teamKey: playerTeam,
  }));

  const breakthroughNotices: Notice[] = brkPrepared.breakthroughs
    .filter((b) => b.teamKey === playerTeam)
    .map((b) => ({
      id: `breakthrough:${year}:${b.playerId}`,
      kind: 'awakening',
      title: `大覚醒！${b.playerName}がブレイクスルー！`,
      body: `${b.summary} ${describeBreakthroughAwakeningProse(b)}`,
      tone: 'good',
      date: `${year}年オフ`,
      playerId: b.playerId,
      teamKey: b.teamKey,
    }));

  const developmentNotices = [
    ...breakthroughNotices,
    ...createOffseasonDevelopmentNotices(
      foreignReview.teams[playerTeam],
      grown,
      growth.awakeEvents,
      playerTeam,
      year,
    ),
    ...coachingNotices,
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
      exits: [...foreignReview.exits, ...opened.mlb.exits, ...opened.prepared.exits].map(
        (exit) => exit.player,
      ),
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
  };
}
