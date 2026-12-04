// The winter training every club runs, not only the user's: a coaching staff working with
// the roster, veteran-apprentice camps (師弟自主トレ) and the skill lab. The user's club does
// these by hand on the offseason screen; a CPU club, or the user's club under おまかせ, has
// them done here by the same rules and the same limits. Every draw is seeded by the club,
// the player and the year, so the main game RNG is untouched and the result is the same on
// whichever copy of the rosters it runs.
import { CENTRAL, PACIFIC, PLAYER_DEVELOPMENT_BALANCE } from '../data';
import { applyClubCoachingBonus, COACH_ROLE_LABELS } from './coachingStaff';
import {
  applyMentorshipPair,
  eligibleApprentices,
  eligibleMentors,
  MAX_MENTORSHIP_PAIRS_PER_OFFSEASON,
} from './mentorship';
import { hashSeed, seededRandom } from './random';
import { calcOVR } from './ratings';
import {
  applySkillLabChallenge,
  availableSkillLabOptions,
  MAX_SKILL_LAB_USES_PER_OFFSEASON,
  skillLabBlock,
  skillLabWidensPotential,
  type SkillLabOption,
} from './skillLab';
import type {
  ClubCoachingStaff,
  CoachAppointment,
  CoachRole,
  Player,
  PlayerParams,
  Team,
  TeamKey,
  Teams,
} from './types';

/** The standard staff's level: a club's own coaches, neither an alumnus star nor none. */
export const STANDARD_COACH_BOOST_LEVEL = 2;

const STANDARD_COACHES: Record<
  CoachRole,
  Pick<CoachAppointment, 'specialtyLabel' | 'focusParams' | 'description'>
> = {
  batting: {
    specialtyLabel: '打撃全般指導',
    focusParams: ['cf', 'cb', 'pw', 'dc'],
    description: '打線全体の基礎を満遍なく底上げします。',
  },
  pitching: {
    specialtyLabel: '投手全般指導',
    focusParams: ['ctrl', 'nobi', 'stam'],
    description: '制球・球威・スタミナを満遍なく底上げします。',
  },
  farm: {
    specialtyLabel: '二軍若手育成',
    focusParams: ['cf', 'df', 'sp', 'pw'],
    description: '23歳以下の若手の基礎を底上げします。',
  },
};

/** The coaching staff a CPU club works with over the winter. */
export function standardCoachingStaff(team: Team, year: number): ClubCoachingStaff {
  const appointment = (role: CoachRole): CoachAppointment => ({
    role,
    playerId: `staff:${team.key}:${role}`,
    name: COACH_ROLE_LABELS[role],
    appointedYear: year,
    boostLevel: STANDARD_COACH_BOOST_LEVEL,
    ...STANDARD_COACHES[role],
  });
  return {
    batting: appointment('batting'),
    pitching: appointment('pitching'),
    farm: appointment('farm'),
  };
}

export interface WinterCampRecord {
  kind: 'mentorship' | 'skillLab';
  teamKey: TeamKey;
  playerId: string;
  playerName: string;
  /** The mentor's name, for a 師弟自主トレ. */
  mentorName?: string;
  /** The skill lab menu taken. */
  label?: string;
  summary: string;
}

const overallOf = (player: Player): number => calcOVR(player, player.isP ? undefined : player.pos);

const PITCHER_KEYS: Array<keyof PlayerParams> = ['vel', 'ctrl', 'stam', 'nobi', 'fld'];
const FIELDER_KEYS: Array<keyof PlayerParams> = ['cf', 'cb', 'pw', 'dc', 'sp', 'df', 'arm'];

/** How far the player is from the potential, summed over the side's ratings. */
function roomToGrow(player: Player): number {
  const maxRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  return (player.isP ? PITCHER_KEYS : FIELDER_KEYS).reduce((total, key) => {
    const current = Number(player.p[key] ?? 0);
    const ceiling = Math.min(maxRating, Number(player.pot?.[key] ?? current));
    return total + Math.max(0, ceiling - current);
  }, 0);
}

function replacePlayer(team: Team, player: Player): Team {
  return player.isP
    ? { ...team, pitchers: team.pitchers.map((p) => (p.id === player.id ? player : p)) }
    : { ...team, fielders: team.fielders.map((p) => (p.id === player.id ? player : p)) };
}

/**
 * The club's 師弟自主トレ: its best veterans, each with the apprentice who has the most
 * left to grow, a pitcher pair and a fielder pair where it can.
 */
export function autoMentorshipPairs(
  team: Team,
  year: number,
  limit = MAX_MENTORSHIP_PAIRS_PER_OFFSEASON,
): Array<{ mentor: Player; apprentice: Player }> {
  const mentors = eligibleMentors(team);
  // The best mentor of each side first, then the rest by OVR.
  const leaders = [mentors.find((p) => p.isP), mentors.find((p) => !p.isP)]
    .filter((p): p is Player => Boolean(p))
    .sort((a, b) => overallOf(b) - overallOf(a));
  const order = [...leaders, ...mentors.filter((p) => !leaders.includes(p))];
  const pairs: Array<{ mentor: Player; apprentice: Player }> = [];
  const taken = new Set<string>();
  for (const mentor of order) {
    if (pairs.length >= limit) break;
    const apprentice = eligibleApprentices(team, mentor, year)
      .filter((p) => !taken.has(p.id))
      .sort((a, b) => roomToGrow(b) - roomToGrow(a) || a.age - b.age)[0];
    if (!apprentice) continue;
    taken.add(apprentice.id);
    pairs.push({ mentor, apprentice });
  }
  return pairs;
}

function chooseSkillLabOption(player: Player, year: number, teamKey: TeamKey): SkillLabOption {
  const options = availableSkillLabOptions(player);
  const rng = seededRandom(hashSeed(`cpu-skilllab:v1:${year}:${teamKey}:${player.id}`));
  const byKind = (kind: SkillLabOption['kind']) => options.filter((o) => o.kind === kind);
  if (player.isP) {
    const sharpen = byKind('sharpenPitch')[0];
    const newPitches = byKind('newPitch');
    const fewPitches = (player.p.pitches ?? []).length <= 3;
    if (newPitches.length && (fewPitches || !sharpen || rng() < 0.4))
      return newPitches[Math.floor(rng() * newPitches.length)]!;
    return sharpen ?? options[0]!;
  }
  const pw = Number(player.p.pw ?? 50);
  const contact = Math.max(Number(player.p.cf ?? 50), Number(player.p.cb ?? 50));
  const eye = Number(player.p.dc ?? 50);
  const preferred =
    pw >= contact ? 'powerRemodel' : eye + 8 < contact ? 'eyeRemodel' : 'contactRemodel';
  return byKind(preferred)[0] ?? options[Math.floor(rng() * options.length)]!;
}

/**
 * The club's skill lab sessions: its best young players while a remodel still widens the
 * potential, one menu each by the player's profile.
 */
export function autoSkillLabPlan(
  team: Team,
  year: number,
  limit = MAX_SKILL_LAB_USES_PER_OFFSEASON,
): Array<{ player: Player; optionId: string }> {
  return [...team.pitchers, ...team.fielders]
    .filter((player) => skillLabWidensPotential(player) && !skillLabBlock(player, year))
    .sort((a, b) => overallOf(b) - overallOf(a) || a.age - b.age)
    .slice(0, limit)
    .map((player) => ({ player, optionId: chooseSkillLabOption(player, year, team.key).id }));
}

/** The club's 師弟自主トレ and skill lab, as the user would run them on the offseason screen. */
export function applyAutoWinterCamps(
  team: Team,
  year: number,
): { team: Team; camps: WinterCampRecord[] } {
  let next = team;
  const camps: WinterCampRecord[] = [];
  for (const { mentor, apprentice } of autoMentorshipPairs(next, year)) {
    const result = applyMentorshipPair(mentor, apprentice, year);
    if (!result) continue;
    next = replacePlayer(next, result.apprentice);
    camps.push({
      kind: 'mentorship',
      teamKey: team.key,
      playerId: apprentice.id,
      playerName: apprentice.name,
      mentorName: mentor.name,
      summary: result.entry.summary,
    });
  }
  for (const { player, optionId } of autoSkillLabPlan(next, year)) {
    const current =
      [...next.pitchers, ...next.fielders].find((entry) => entry.id === player.id) ?? player;
    const result = applySkillLabChallenge(current, optionId, year);
    if (!result) continue;
    next = replacePlayer(next, result.player);
    camps.push({
      kind: 'skillLab',
      teamKey: team.key,
      playerId: player.id,
      playerName: player.name,
      label: result.entry.label,
      summary: result.entry.summary,
    });
  }
  return { team: next, camps };
}

/**
 * Every CPU club's winter training: the standard coaching staff, then the 師弟自主トレ and
 * the skill lab. The user's club keeps its own staff (applied by the caller) and runs its
 * camps by hand, unless `campsForPlayerTeam` hands them to the AI (おまかせ).
 */
export function applyCpuWinterDevelopment(
  teams: Teams,
  options: {
    year: number;
    playerTeam: TeamKey | null;
    campsForPlayerTeam?: boolean;
    /**
     * Whether the CPU clubs train at all. Off at やさしい: the rival clubs then keep only
     * what the season and their farm give them. The user's own おまかせ camps still run.
     */
    cpuClubs?: boolean;
  },
): { teams: Teams; camps: WinterCampRecord[] } {
  const { year, playerTeam, campsForPlayerTeam = false, cpuClubs = true } = options;
  let next: Teams = teams;
  const camps: WinterCampRecord[] = [];
  for (const key of [...CENTRAL, ...PACIFIC]) {
    let team = next[key];
    if (!team) continue;
    const isUser = key === playerTeam;
    if (!isUser && !cpuClubs) continue;
    if (!isUser) team = applyClubCoachingBonus(team, standardCoachingStaff(team, year), year).team;
    if (!isUser || campsForPlayerTeam) {
      const camped = applyAutoWinterCamps(team, year);
      team = camped.team;
      camps.push(...camped.camps);
    }
    if (team !== next[key]) next = { ...next, [key]: team };
  }
  return { teams: next, camps };
}
