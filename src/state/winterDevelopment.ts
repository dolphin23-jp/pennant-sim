import {
  applyClubCoachingBonus,
  applyCpuWinterDevelopment,
  applyFarmFacilityOffseasonBonus,
  applyPlayingTimeBreakthroughs,
} from '../engine';
import {
  describeBreakthroughAwakeningProse,
  describeCoachingImpactNote,
} from '../presentation/prose';
import type {
  AccumulatedStats,
  BreakthroughEventRecord,
  ClubCoachingStaff,
  ClubFacilitiesMap,
  CoachingBonusSummary,
  TeamKey,
  Teams,
  WinterCampRecord,
} from '../engine';
import type { Notice } from './storage';

export interface WinterDevelopmentInput {
  year: number;
  seasonStats: AccumulatedStats;
  playerTeam: TeamKey;
  coachingStaff?: ClubCoachingStaff;
  clubFacilities?: ClubFacilitiesMap;
  /**
   * The user's 師弟自主トレ and skill lab run by the AI, as おまかせ does; the offseason
   * screen leaves them to the user.
   */
  autoCamps?: boolean;
  /** Whether the CPU clubs train over the winter (難易度; on unless said otherwise). */
  cpuTraining?: boolean;
}

export interface WinterDevelopment {
  teams: Teams;
  /** What the user's coaches did with their players. */
  coaching: CoachingBonusSummary[];
  /** Every club's playing-time breakthroughs. */
  breakthroughs: BreakthroughEventRecord[];
  /** The 師弟自主トレ and skill lab sessions run for clubs, the user's under おまかせ. */
  camps: WinterCampRecord[];
}

/**
 * The winter training that follows growth, in one place for both ways a winter is run (the
 * offseason screen and おまかせ): the user's coaching staff works with its club and every
 * CPU club's staff with its own, the CPU clubs (and the user's under おまかせ) run their
 * 師弟自主トレ and skill lab, every club's farm facility works with its young players, then
 * the players who earned the playing time break through. Each draw is seeded by the
 * player, so it is the same whichever path runs it, and on whichever copy of the rosters.
 */
export function applyWinterDevelopment(
  teams: Teams,
  input: WinterDevelopmentInput,
): WinterDevelopment {
  const { year, seasonStats, playerTeam, coachingStaff, clubFacilities, autoCamps, cpuTraining } =
    input;
  const coached = applyClubCoachingBonus(teams[playerTeam], coachingStaff, year);
  const userCoached: Teams =
    coached.team === teams[playerTeam] ? teams : { ...teams, [playerTeam]: coached.team };
  const cpu = applyCpuWinterDevelopment(userCoached, {
    year,
    playerTeam,
    campsForPlayerTeam: autoCamps,
    cpuClubs: cpuTraining ?? true,
  });
  let developed = cpu.teams;
  if (clubFacilities && Object.keys(clubFacilities).length > 0)
    developed = applyFarmFacilityOffseasonBonus(developed, clubFacilities, year);
  const broke = applyPlayingTimeBreakthroughs(developed, seasonStats, year);
  return {
    teams: broke.teams,
    coaching: coached.summaries,
    breakthroughs: broke.breakthroughs,
    camps: cpu.camps,
  };
}

/** The coaching staff's winter notes, one line each. */
export function winterCoachingNotes(development: WinterDevelopment, year: number): string[] {
  return development.coaching.map((summary) => describeCoachingImpactNote(summary, year));
}

/** The notices the winter's training gives the user: breakthroughs first, then coaching. */
export function winterDevelopmentNotices(
  development: WinterDevelopment,
  input: Pick<WinterDevelopmentInput, 'year' | 'playerTeam'>,
): { breakthroughs: Notice[]; coaching: Notice[]; camps: Notice[] } {
  const { year, playerTeam } = input;
  return {
    camps: development.camps
      .filter((camp) => camp.teamKey === playerTeam)
      .map((camp) => ({
        id: `winter-camp:${year}:${camp.kind}:${camp.playerId}`,
        kind: 'growth',
        title:
          camp.kind === 'mentorship'
            ? `${camp.mentorName}×${camp.playerName}の師弟自主トレ`
            : `${camp.playerName}が「${camp.label}」に挑戦`,
        body: `おまかせで実施しました（${camp.summary}）。`,
        tone: 'good',
        date: `${year}年オフ`,
        playerId: camp.playerId,
        teamKey: playerTeam,
      })),
    breakthroughs: development.breakthroughs
      .filter((record) => record.teamKey === playerTeam)
      .map((record) => ({
        id: `breakthrough:${year}:${record.playerId}`,
        kind: 'awakening',
        title: `大覚醒！${record.playerName}がブレイクスルー！`,
        body: `${record.summary} ${describeBreakthroughAwakeningProse(record)}`,
        tone: 'good',
        date: `${year}年オフ`,
        playerId: record.playerId,
        teamKey: record.teamKey,
      })),
    coaching: winterCoachingNotes(development, year).map((note, index) => ({
      id: `coach-bonus:${year}:${playerTeam}:${index}`,
      kind: 'growth',
      title: 'コーチ陣の冬季特別指導成果',
      body: note,
      tone: 'good',
      date: `${year}年オフ`,
      teamKey: playerTeam,
    })),
  };
}
