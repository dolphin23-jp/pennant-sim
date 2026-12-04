import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { AT_BAT_BALANCE, CENTRAL, PACIFIC, PITCHER_USAGE_BALANCE } from '../src/data';
import {
  accumulateStatsAll,
  applyAutoWinterCamps,
  applyClubCoachingBonus,
  applyFarmFacilityOffseasonBonus,
  applyPlayingTimeBreakthroughs,
  emptyFarmLedger,
  manageActiveRosters,
  playFarmDay,
  calcInterleagueStandings,
  calcOVR,
  calcStandings,
  cpuAutoUpgradeFacilities,
  draftOrderFromStandings,
  configureRandom,
  countForeignPlayers,
  effectiveOVR,
  generateSchedule,
  isForeignPlayer,
  financeOf,
  FACILITY_DEPARTMENTS,
  facilityUpgradeCost,
  facilityUpkeep,
  initAllClubFacilities,
  initSettledWorld,
  payFacilityUpkeep,
  postseasonRunnerUp,
  resetRandom,
  runFullOffseason,
  runPostseason,
  standardCoachingStaff,
  teamPayroll,
  upgradeClubFacility,
  simulateGame,
  type AccumulatedStats,
  type ClubCoachingStaff,
  type ClubFacilitiesMap,
  type DraftPick,
  type PitcherStats,
  type Player,
  type PlayerStats,
  type RosterExit,
  type ScheduleGame,
  type TeamKey,
  type Teams,
} from '../src/engine/index';
import { applyWinterDevelopment } from '../src/state/winterDevelopment';
import { evaluateNpbScoringTargets, NPB_SCORING_TARGETS } from './npb-targets.mjs';
import { babip, earnedRunAverage, eraUnderTwoCount } from './season-metrics';

const DEFAULT_START_YEAR = 2026;
const DEFAULT_YEARS = 25;
// One world is not a sample: league power and the star tail depend heavily on which players
// a world happens to grow, so the default run covers several worlds (the first is the
// historical single-seed default).
const DEFAULT_SEEDS: readonly number[] = [20260724, 202, 505, 808];
const DEFAULT_OUTPUT = 'baseline/franchise-drift.json';
const DRAFT_ROUNDS = 6;
// Tail counts are small whole numbers (a league averaging 0.5 40-HR hitters has none in most
// seasons), so they are judged on rolling means rather than season by season.
const ROLLING_WINDOW_YEARS = 5;
// The club run as the user's: managed by the same AI as the rest, and in the game winter
// developed as greedily as a user can (see greedyUserStaff and greedyUserUpgrades).
const USER_TEAM: TeamKey = 'giants';

/**
 * How the winter's training is run. 'game': as the game runs it, every CPU club with its
 * standard coaching staff, 師弟自主トレ and skill lab, every club's facilities kept up from
 * its own money, and the user's club as greedy as a user can be (the best coaches, every
 * camp, every facility upgrade it can afford). 'user-only': the same greedy user's club,
 * with the CPU clubs neither training nor paying upkeep, as the game ran before every
 * club trained alike; it measures how much the user's winter was worth then. 'off':
 * growth alone, as the diagnostic ran before the winter training was measured.
 */
export type WinterMode = 'game' | 'user-only' | 'off';
const WINTER_MODES: readonly WinterMode[] = ['game', 'user-only', 'off'];

type RosterCaps = Record<TeamKey, { pitchers: number; fielders: number; total: number }>;

export interface CliOptions {
  startYear: number;
  years: number;
  seeds: number[];
  output: string;
  winter: WinterMode;
}

interface FranchiseRunOptions {
  startYear: number;
  years: number;
  seed: number;
  winter: WinterMode;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function parsePositiveInteger(value: string, flagName: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0)
    throw new Error(`${flagName} must be a positive integer.`);
  return parsed;
}

function parseSeedList(value: string, flagName: string): number[] {
  const seeds = value.split(',').map((part) => parsePositiveInteger(part.trim(), flagName));
  if (new Set(seeds).size !== seeds.length) throw new Error(`${flagName} lists a seed twice.`);
  return seeds;
}

export function parseArguments(argv: string[]): CliOptions {
  const options: CliOptions = {
    startYear: DEFAULT_START_YEAR,
    years: DEFAULT_YEARS,
    seeds: [...DEFAULT_SEEDS],
    output: DEFAULT_OUTPUT,
    winter: 'game',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const next = argv[index + 1];
    if (argument === '--start-year') {
      if (!next) throw new Error(`${argument} requires a value.`);
      options.startYear = parsePositiveInteger(next, argument);
      index += 1;
    } else if (argument === '--years' || argument === '-n') {
      if (!next) throw new Error(`${argument} requires a value.`);
      options.years = parsePositiveInteger(next, argument);
      index += 1;
    } else if (argument === '--seed') {
      // Kept for a quick single-world run.
      if (!next) throw new Error(`${argument} requires a value.`);
      options.seeds = [parsePositiveInteger(next, argument)];
      index += 1;
    } else if (argument === '--seeds') {
      if (!next) throw new Error(`${argument} requires a value.`);
      options.seeds = parseSeedList(next, argument);
      index += 1;
    } else if (argument === '--winter') {
      const mode = WINTER_MODES.find((candidate) => candidate === next);
      if (!mode) throw new Error(`${argument} must be one of ${WINTER_MODES.join(', ')}.`);
      options.winter = mode;
      index += 1;
    } else if (argument === '--output' || argument === '-o') {
      if (!next) throw new Error(`${argument} requires a value.`);
      options.output = next;
      index += 1;
    } else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

const round = (value: number, digits = 3): number => Number(value.toFixed(digits));
const ratio = (numerator: number, denominator: number): number =>
  denominator > 0 ? numerator / denominator : 0;
const average = (values: number[]): number =>
  values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;

function standardDeviation(values: number[]): number {
  if (!values.length) return 0;
  const mean = average(values);
  return Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length);
}

function playerOvr(player: Player): number {
  return player.isP ? calcOVR(player) : effectiveOVR(player, player.pos);
}

const PITCHER_POTENTIAL_KEYS = ['vel', 'ctrl', 'stam', 'nobi', 'fld'] as const;
const FIELDER_POTENTIAL_KEYS = ['cf', 'cb', 'pw', 'dc', 'sp', 'df', 'arm'] as const;

/** The mean of a player's potential ratings: the ceiling the winter training works toward. */
function playerPotential(player: Player): number {
  const keys = player.isP ? PITCHER_POTENTIAL_KEYS : FIELDER_POTENTIAL_KEYS;
  return average(keys.map((key) => Number(player.pot?.[key] ?? player.p[key] ?? 0)));
}

function teamKeys(teams: Teams): TeamKey[] {
  return Object.keys(teams) as TeamKey[];
}

function initialRosterCaps(teams: Teams): RosterCaps {
  return Object.fromEntries(
    teamKeys(teams).map((teamKey) => {
      const team = teams[teamKey];
      return [
        teamKey,
        {
          pitchers: team.pitchers.length,
          fielders: team.fielders.length,
          total: team.pitchers.length + team.fielders.length,
        },
      ];
    }),
  ) as RosterCaps;
}

function rosterSnapshot(teams: Teams) {
  const rows = teamKeys(teams).map((teamKey) => {
    const team = teams[teamKey];
    const pitcherOvrs = team.pitchers.map(playerOvr);
    const fielderOvrs = team.fielders.map(playerOvr);
    const players = [...team.pitchers, ...team.fielders];
    return {
      teamKey,
      players: players.length,
      pitchers: team.pitchers.length,
      fielders: team.fielders.length,
      averageAge: round(average(players.map((player) => player.age)), 2),
      averageOvr: round(average([...pitcherOvrs, ...fielderOvrs]), 3),
      pitcherOvr: round(average(pitcherOvrs), 3),
      fielderOvr: round(average(fielderOvrs), 3),
      foreignPlayers: countForeignPlayers(team),
    };
  });
  const pitchers = teamKeys(teams).flatMap((teamKey) => teams[teamKey].pitchers);
  const fielders = teamKeys(teams).flatMap((teamKey) => teams[teamKey].fielders);
  const players = [...pitchers, ...fielders];
  const foreignPlayers = players.filter(isForeignPlayer);
  const ageBand = (minimum: number, maximum: number) => {
    const members = players.filter((player) => player.age >= minimum && player.age <= maximum);
    return {
      players: members.length,
      averageOvr: round(average(members.map(playerOvr)), 3),
      ovr85Plus: members.filter((player) => playerOvr(player) >= 85).length,
    };
  };
  const ranked = [...rows].sort((first, second) => first.averageOvr - second.averageOvr);
  const weakest = ranked[0];
  const strongest = ranked.at(-1);
  return {
    players: players.length,
    pitchers: pitchers.length,
    fielders: fielders.length,
    averageAge: round(average(players.map((player) => player.age)), 3),
    oldestAge: Math.max(...players.map((player) => player.age)),
    elitePotentialPlayers: players.filter((player) => player.potentialClass === 'elite').length,
    averagePotential: round(average(players.map(playerPotential)), 3),
    ovr85Plus: players.filter((player) => playerOvr(player) >= 85).length,
    foreignPlayers: {
      total: foreignPlayers.length,
      pitchers: foreignPlayers.filter((player) => player.isP).length,
      fielders: foreignPlayers.filter((player) => !player.isP).length,
      averageNpbSeasons: round(
        average(foreignPlayers.map((player) => player.foreignProfile?.npbSeasons ?? 0)),
        3,
      ),
      adaptationBelowPointNine: foreignPlayers.filter(
        (player) => (player.foreignProfile?.adaptationFactor ?? 1) < 0.9,
      ).length,
      adaptationAboveOnePointOne: foreignPlayers.filter(
        (player) => (player.foreignProfile?.adaptationFactor ?? 1) > 1.1,
      ).length,
    },
    ageBands: {
      age22AndUnder: ageBand(0, 22),
      age23To27: ageBand(23, 27),
      age28To32: ageBand(28, 32),
      age33AndOver: ageBand(33, Number.POSITIVE_INFINITY),
    },
    maturityDistribution: Object.fromEntries(
      ['超早熟', '早熟', '通常', '晩成', '超晩成'].map((maturity) => [
        maturity,
        players.filter((player) => player.mat === maturity).length,
      ]),
    ),
    averageOvr: {
      overall: round(average(players.map(playerOvr)), 3),
      pitchers: round(average(pitchers.map(playerOvr)), 3),
      fielders: round(average(fielders.map(playerOvr)), 3),
    },
    teamOvrDistribution: {
      minimum: weakest ? { teamKey: weakest.teamKey, value: weakest.averageOvr } : null,
      maximum: strongest ? { teamKey: strongest.teamKey, value: strongest.averageOvr } : null,
      gap: round((strongest?.averageOvr ?? 0) - (weakest?.averageOvr ?? 0), 3),
      standardDeviation: round(standardDeviation(rows.map((team) => team.averageOvr)), 3),
    },
    teams: rows,
  };
}

type RosterSnapshot = ReturnType<typeof rosterSnapshot>;

function sumStats(lines: PlayerStats[], key: string): number {
  return lines.reduce((total, line) => {
    const value = (line as unknown as Record<string, unknown>)[key];
    return total + (typeof value === 'number' ? value : 0);
  }, 0);
}

function leader<T extends PlayerStats>(
  lines: T[],
  value: (line: T) => number,
): { name: string; value: number } | null {
  const top = [...lines].sort((first, second) => value(second) - value(first))[0];
  return top ? { name: top.name, value: round(value(top), 3) } : null;
}

function minimum<T extends PlayerStats>(
  lines: T[],
  value: (line: T) => number,
): { name: string; value: number } | null {
  const lowest = [...lines].sort((first, second) => value(first) - value(second))[0];
  return lowest ? { name: lowest.name, value: round(value(lowest), 3) } : null;
}

/** Pooled ERA of qualified pitchers by rating band: whether aces actually pitch like aces. */
function qualifiedEraByOvr(qualified: Array<[string, PitcherStats]>, teams: Teams) {
  const overallById = new Map(
    teamKeys(teams).flatMap((teamKey) =>
      teams[teamKey].pitchers.map((player) => [player.id, calcOVR(player)] as const),
    ),
  );
  const bands = [
    ['under60', 0, 60],
    ['from60To80', 60, 80],
    ['from80To90', 80, 90],
    ['from90', 90, Number.POSITIVE_INFINITY],
  ] as const;
  return Object.fromEntries(
    bands.map(([band, low, high]) => {
      const members = qualified
        .filter(([id]) => {
          const overall = overallById.get(id) ?? -1;
          return overall >= low && overall < high;
        })
        .map(([, line]) => line);
      const earnedRuns = members.reduce((total, line) => total + line.er, 0);
      const outs = members.reduce((total, line) => total + line.ip3, 0);
      return [band, { pitchers: members.length, era: round(ratio(earnedRuns * 27, outs), 3) }];
    }),
  );
}

function seasonSnapshot(stats: AccumulatedStats, games: number, totalRuns: number, teams: Teams) {
  const lines = Object.values(stats);
  const batting = lines.filter((line) => line.type === 'bat');
  const pitching = lines.filter((line) => line.type === 'pit');
  const atBats = sumStats(batting, 'ab');
  const hits = sumStats(batting, 'h');
  const homeRuns = sumStats(batting, 'hr');
  const walks = sumStats(batting, 'bb');
  const strikeouts = sumStats(batting, 'k');
  const plateAppearances = sumStats(batting, 'pa');
  const stolenBases = sumStats(batting, 'sb');
  const caughtStealing = sumStats(batting, 'cs');
  // A pitcher's own misplays are on his pitching line, everyone else's on a batting line.
  const errors = sumStats(lines, 'e');
  const earnedRuns = sumStats(pitching, 'er');
  const runsAllowed = sumStats(pitching, 'r');
  const pitchingOuts = sumStats(pitching, 'ip3');
  const qualifiedEntries = Object.entries(stats).filter(
    (entry): entry is [string, PitcherStats] => entry[1].type === 'pit' && entry[1].ip3 >= 143 * 3,
  );
  const qualifiedPitchers = qualifiedEntries.map(([, line]) => line);
  const reliefPitchers = pitching.filter((line) => line.gs <= 2);
  const pitcherEra = earnedRunAverage;
  return {
    games,
    battingAverage: round(ratio(hits, atBats), 6),
    babip: round(babip(batting), 6),
    era: round(ratio(earnedRuns * 27, pitchingOuts), 6),
    homeRuns,
    homeRunsPerGame: round(ratio(homeRuns, games), 4),
    runsPerTeamGame: round(ratio(totalRuns, games * 2), 4),
    walkRate: round(ratio(walks, plateAppearances), 6),
    strikeoutRate: round(ratio(strikeouts, plateAppearances), 6),
    stolenBaseAttemptsPerTeamGame: round(ratio(stolenBases + caughtStealing, games * 2), 6),
    stolenBaseSuccessRate: round(ratio(stolenBases, stolenBases + caughtStealing), 6),
    doublesPerTeam: round(sumStats(batting, 'd') / 12, 3),
    triplesPerTeam: round(sumStats(batting, 't') / 12, 3),
    hitsLeader: Math.max(0, ...batting.map((line) => line.h)),
    battingAverage300PlusCount: batting.filter(
      (line) => line.pa >= 443 && ratio(line.h, line.ab) >= 0.3,
    ).length,
    homeRuns30Plus: batting.filter((line) => line.hr >= 30).length,
    homeRuns40Plus: batting.filter((line) => line.hr >= 40).length,
    stolenBaseLeader: Math.max(0, ...batting.map((line) => line.sb ?? 0)),
    stolenBase20PlusCount: batting.filter((line) => (line.sb ?? 0) >= 20).length,
    sacrificeBuntsPerTeam: round(sumStats(batting, 'bnt') / 12, 3),
    runsBattedIn100Plus: batting.filter((line) => line.rbi >= 100).length,
    era200MinusCount: eraUnderTwoCount(qualifiedPitchers),
    errorsPerTeam: round(errors / 12, 3),
    unearnedRunShare: round(ratio(Math.max(0, runsAllowed - earnedRuns), runsAllowed), 6),
    individualDistributions: {
      batting: {
        homeRuns30Plus: batting.filter((line) => line.hr >= 30).length,
        homeRuns40Plus: batting.filter((line) => line.hr >= 40).length,
        homeRuns50Plus: batting.filter((line) => line.hr >= 50).length,
        homeRuns60Plus: batting.filter((line) => line.hr >= 60).length,
        runsBattedIn100Plus: batting.filter((line) => line.rbi >= 100).length,
        runsBattedIn120Plus: batting.filter((line) => line.rbi >= 120).length,
        runsBattedIn140Plus: batting.filter((line) => line.rbi >= 140).length,
        homeRunLeader: leader(batting, (line) => line.hr),
        runsBattedInLeader: leader(batting, (line) => line.rbi),
      },
      pitching: {
        qualifiedPitchers: qualifiedPitchers.length,
        eraBelowOne: qualifiedPitchers.filter((line) => pitcherEra(line) < 1).length,
        eraBelowTwo: eraUnderTwoCount(qualifiedPitchers),
        eraLeader: minimum(qualifiedPitchers, pitcherEra),
        qualifiedEraByOvr: qualifiedEraByOvr(qualifiedEntries, teams),
        strikeouts180Plus: pitching.filter((line) => line.k >= 180).length,
        strikeouts200Plus: pitching.filter((line) => line.k >= 200).length,
        strikeoutLeader: leader(pitching, (line) => line.k),
        reliefAppearances60Plus: reliefPitchers.filter((line) => line.g >= 60).length,
        reliefAppearances70Plus: reliefPitchers.filter((line) => line.g >= 70).length,
        reliefAppearanceLeader: leader(reliefPitchers, (line) => line.g),
        reliefInnings90Plus: reliefPitchers.filter((line) => line.ip3 >= 90 * 3).length,
        reliefInningsLeader: leader(reliefPitchers, (line) => line.ip3 / 3),
      },
    },
  };
}

type SeasonSnapshot = ReturnType<typeof seasonSnapshot>;

function retirementSummary(retired: RosterExit[]) {
  const byReason: Record<RosterExit['reason'], number> = {
    mandatoryRetirement: 0,
    voluntaryRetirement: 0,
    ageAndPerformance: 0,
    draftOpportunity: 0,
    rosterCompetition: 0,
    foreignRelease: 0,
    mlbTransfer: 0,
  };
  for (const player of retired) byReason[player.reason] += 1;
  return {
    total: retired.length,
    pitchers: retired.filter((player) => player.isPitcher).length,
    fielders: retired.filter((player) => !player.isPitcher).length,
    averageAge: round(average(retired.map((player) => player.age)), 2),
    averageOvr: round(average(retired.map((player) => player.ovr)), 3),
    byReason,
  };
}

function draftSummary(picks: DraftPick[]) {
  return {
    total: picks.length,
    pitchers: picks.filter((player) => player.isP).length,
    fielders: picks.filter((player) => !player.isP).length,
    averageAge: round(average(picks.map((player) => player.age)), 2),
    averageOvr: round(average(picks.map(playerOvr)), 3),
  };
}

interface YearReport {
  year: number;
  seasonIndex: number;
  openingRoster: RosterSnapshot;
  season: SeasonSnapshot;
  targetEvaluation: ReturnType<typeof evaluateNpbScoringTargets>;
  competition: ReturnType<typeof competitionSnapshot>;
  offseason: {
    awakeningEvents: number;
    retirements: ReturnType<typeof retirementSummary>;
    draft: ReturnType<typeof draftSummary>;
    freeAgentSignings: number;
    foreignSignings: number;
    foreignRenewals: number;
    foreignReleases: number;
    mlbTransfers: number;
    freeAgency: {
      declared: number;
      moved: number;
      mlbDepartures: number;
      playersAbroad: number;
      payrollMinimum: number;
      payrollMaximum: number;
      clubsOverBudget: number;
    };
  };
  closingRoster: RosterSnapshot;
  /** The game winter's training and facilities; null with --winter off. */
  winter: WinterReport | null;
}

interface WinterReport {
  camps: number;
  facilityLevelCounts: Record<string, number>;
  averageFacilityLevel: number;
  userFacilities: ClubFacilitiesMap[TeamKey];
  upkeepPaid: number;
  downgrades: number;
  reserve: { mean: number; minimum: number; maximum: number };
}

/** The user's club as greedy as a user can be: the best coaches in every role. */
function greedyUserStaff(teams: Teams, year: number): ClubCoachingStaff {
  return Object.fromEntries(
    Object.entries(standardCoachingStaff(teams[USER_TEAM], year)).map(([role, coach]) => [
      role,
      { ...coach, boostLevel: 3 },
    ]),
  ) as ClubCoachingStaff;
}

/** Every facility upgrade the user's club can afford while keeping two years of upkeep. */
function greedyUserUpgrades(
  teams: Teams,
  facilities: ClubFacilitiesMap,
): { teams: Teams; facilitiesMap: ClubFacilitiesMap } {
  let team = teams[USER_TEAM];
  let own = facilities[USER_TEAM];
  for (;;) {
    const affordable = FACILITY_DEPARTMENTS.filter((dept) => {
      const cost = facilityUpgradeCost(own[dept]);
      if (cost === null) return false;
      const upkeepAfter = facilityUpkeep({ ...own, [dept]: own[dept] + 1 });
      return (financeOf(team).reserve ?? 0) >= cost + upkeepAfter * 2;
    }).sort((a, b) => own[a] - own[b]);
    const upgraded = affordable[0] ? upgradeClubFacility(team, own, affordable[0]) : null;
    if (!upgraded) break;
    team = upgraded.team;
    own = upgraded.facilities;
  }
  return {
    teams: { ...teams, [USER_TEAM]: team },
    facilitiesMap: { ...facilities, [USER_TEAM]: own },
  };
}

const LONG_TERM_ENDPOINT_METRICS = [
  'battingAverage',
  'era',
  'homeRuns',
  'stolenBaseAttemptsPerTeamGame',
  'errorsPerTeam',
  'unearnedRunShare',
] as const;

/** Standings, pennants and the Japan Series, so parity and dynasties can be measured. */
function competitionSnapshot(
  schedule: ScheduleGame[],
  champion: TeamKey,
): {
  winPctStandardDeviation: number;
  bestWinPct: number;
  worstWinPct: number;
  pennants: { central: TeamKey; pacific: TeamKey };
  lastPlace: { central: TeamKey; pacific: TeamKey };
  champion: TeamKey;
  winPct: Record<string, number>;
  runsScored: { minimum: number; maximum: number };
} {
  const standings = calcStandings(schedule);
  const scored = new Map<TeamKey, number>();
  for (const game of schedule) {
    scored.set(game.homeKey, (scored.get(game.homeKey) ?? 0) + (game.hs ?? 0));
    scored.set(game.awayKey, (scored.get(game.awayKey) ?? 0) + (game.as ?? 0));
  }
  const pcts = Object.values(standings).map((record) => record.pct ?? 0);
  const byRank = (keys: readonly TeamKey[]) =>
    [...keys].sort((a, b) => (standings[a].rank ?? 99) - (standings[b].rank ?? 99));
  const central = byRank(CENTRAL),
    pacific = byRank(PACIFIC);
  return {
    winPctStandardDeviation: round(standardDeviation(pcts), 4),
    bestWinPct: round(Math.max(...pcts), 3),
    worstWinPct: round(Math.min(...pcts), 3),
    pennants: { central: central[0]!, pacific: pacific[0]! },
    lastPlace: { central: central.at(-1)!, pacific: pacific.at(-1)! },
    champion,
    winPct: Object.fromEntries(
      Object.entries(standings).map(([teamKey, record]) => [teamKey, round(record.pct ?? 0, 3)]),
    ),
    runsScored: { minimum: Math.min(...scored.values()), maximum: Math.max(...scored.values()) },
  };
}

function longestStreak(values: TeamKey[]): { teamKey: TeamKey | null; years: number } {
  let best: { teamKey: TeamKey | null; years: number } = { teamKey: null, years: 0 };
  let run = 0;
  values.forEach((value, index) => {
    run = index > 0 && values[index - 1] === value ? run + 1 : 1;
    if (run > best.years) best = { teamKey: value, years: run };
  });
  return best;
}

/** Parity over the run: a realistic league has repeat winners and droughts, but no
 * permanent dynasty and no club that never has a good year. */
function paritySummary(years: YearReport[]) {
  const counts = (values: TeamKey[]) =>
    Object.fromEntries(
      Object.entries(
        values.reduce<Record<string, number>>((total, key) => {
          total[key] = (total[key] ?? 0) + 1;
          return total;
        }, {}),
      ).sort(([, a], [, b]) => b - a),
    );
  const champions = years.map((year) => year.competition.champion);
  const pennants = years.flatMap((year) => [
    year.competition.pennants.central,
    year.competition.pennants.pacific,
  ]);
  return {
    meanWinPctStandardDeviation: round(
      average(years.map((year) => year.competition.winPctStandardDeviation)),
      4,
    ),
    meanRunsScoredRange: {
      minimum: round(average(years.map((year) => year.competition.runsScored.minimum)), 1),
      maximum: round(average(years.map((year) => year.competition.runsScored.maximum)), 1),
    },
    champions: counts(champions),
    distinctChampions: new Set(champions).size,
    pennants: counts(pennants),
    clubsWithoutPennant: 12 - new Set(pennants).size,
    longestChampionshipStreak: longestStreak(champions),
    longestPennantStreak: {
      central: longestStreak(years.map((year) => year.competition.pennants.central)),
      pacific: longestStreak(years.map((year) => year.competition.pennants.pacific)),
    },
    longestLastPlaceStreak: {
      central: longestStreak(years.map((year) => year.competition.lastPlace.central)),
      pacific: longestStreak(years.map((year) => year.competition.lastPlace.pacific)),
    },
  };
}

// Season-level whole-number tail counts, judged on rolling means (see ROLLING_WINDOW_YEARS).
export const ROLLING_TAIL_METRICS = [
  'homeRuns30Plus',
  'homeRuns40Plus',
  'battingAverage300PlusCount',
  'runsBattedIn100Plus',
  'era200MinusCount',
  'errorsPerTeam',
] as const;

type TailMetric = (typeof ROLLING_TAIL_METRICS)[number];

function inTargetRange(metric: TailMetric, value: number): boolean {
  const range = NPB_SCORING_TARGETS[metric];
  return value >= range.minimum && value <= range.maximum;
}

type TailSeason = Record<TailMetric, number>;

/**
 * For one world: every run of `windowYears` consecutive seasons, the mean of each tail metric
 * over that run, checked against the NPB target range. A shorter run is one window.
 */
export function rollingTailEvaluation(
  seasons: TailSeason[],
  windowYears: number = ROLLING_WINDOW_YEARS,
) {
  const size = Math.max(1, Math.min(windowYears, seasons.length));
  const windows = Math.max(0, seasons.length - size + 1);
  const metrics = Object.fromEntries(
    ROLLING_TAIL_METRICS.map((metric) => {
      let passedWindows = 0;
      const means: number[] = [];
      for (let start = 0; start < windows; start += 1) {
        const mean = average(seasons.slice(start, start + size).map((season) => season[metric]));
        means.push(round(mean, 3));
        if (inTargetRange(metric, mean)) passedWindows += 1;
      }
      return [metric, { passedWindows, totalWindows: windows, windowMeans: means }];
    }),
  ) as Record<TailMetric, { passedWindows: number; totalWindows: number; windowMeans: number[] }>;
  return { windowYears: size, metrics };
}

/** Means over every season of every world, evaluated against the NPB targets. */
export function pooledSeasonEvaluation(seasons: Array<Record<string, unknown>>) {
  const numericKeys = Object.keys(seasons[0] ?? {}).filter(
    (key) => typeof seasons[0]?.[key] === 'number',
  );
  const means = Object.fromEntries(
    numericKeys.map((key) => [
      key,
      round(average(seasons.map((season) => Number(season[key]))), 6),
    ]),
  );
  return { seasons: seasons.length, means, targetEvaluation: evaluateNpbScoringTargets(means) };
}

function longTermEndpointPassed(evaluation: YearReport['targetEvaluation']): boolean {
  return LONG_TERM_ENDPOINT_METRICS.every(
    (metric) => evaluation.comparison[metric]?.passed === true,
  );
}

/** How the club run as the user's fared: with --winter game, the greedy user's club. */
function userClubSummary(years: YearReport[]) {
  const winPcts = years.map((year) => year.competition.winPct[USER_TEAM] ?? 0);
  const rankOf = (year: YearReport) =>
    1 +
    Object.values(year.competition.winPct).filter(
      (pct) => pct > (year.competition.winPct[USER_TEAM] ?? 0),
    ).length;
  return {
    teamKey: USER_TEAM,
    meanWinPct: round(average(winPcts), 4),
    meanWinPctFinalTen: round(average(winPcts.slice(-10)), 4),
    meanLeagueRank: round(average(years.map(rankOf)), 2),
    pennants: years.filter((year) => year.competition.pennants.central === USER_TEAM).length,
    championships: years.filter((year) => year.competition.champion === USER_TEAM).length,
    finalClosingOvr:
      years.at(-1)?.closingRoster.teams.find((team) => team.teamKey === USER_TEAM)?.averageOvr ??
      null,
  };
}

function winterSummary(years: YearReport[]) {
  const reports = years.map((year) => year.winter).filter((w): w is WinterReport => Boolean(w));
  const last = reports.at(-1);
  if (!last) return null;
  return {
    averageCampsPerWinter: round(average(reports.map((w) => w.camps)), 2),
    finalFacilityLevelCounts: last.facilityLevelCounts,
    finalAverageFacilityLevel: last.averageFacilityLevel,
    finalUserFacilities: last.userFacilities,
    totalDowngrades: reports.reduce((total, w) => total + w.downgrades, 0),
    averageUpkeepPaid: round(average(reports.map((w) => w.upkeepPaid)), 0),
    averageReserve: round(average(reports.map((w) => w.reserve.mean)), 0),
  };
}

function driftSummary(years: YearReport[]) {
  const first = years[0];
  const last = years.at(-1);
  if (!first || !last) throw new Error('At least one franchise season is required.');
  const largestGap = years
    .map((year) => ({ year: year.year, value: year.closingRoster.teamOvrDistribution.gap }))
    .sort((firstRow, secondRow) => secondRow.value - firstRow.value)[0];
  const requiredEndpointsPassed =
    longTermEndpointPassed(first.targetEvaluation) && longTermEndpointPassed(last.targetEvaluation);
  return {
    firstYear: first.year,
    finalYear: last.year,
    rosterSizeChange: last.closingRoster.players - first.openingRoster.players,
    openingToFinalClosingOvrChange: {
      overall: round(
        last.closingRoster.averageOvr.overall - first.openingRoster.averageOvr.overall,
        3,
      ),
      pitchers: round(
        last.closingRoster.averageOvr.pitchers - first.openingRoster.averageOvr.pitchers,
        3,
      ),
      fielders: round(
        last.closingRoster.averageOvr.fielders - first.openingRoster.averageOvr.fielders,
        3,
      ),
    },
    firstToFinalSeasonChange: {
      battingAverage: round(last.season.battingAverage - first.season.battingAverage, 6),
      era: round(last.season.era - first.season.era, 6),
      homeRuns: last.season.homeRuns - first.season.homeRuns,
    },
    largestClosingTeamOvrGap: largestGap,
    openingToFinalClosingPotentialChange: round(
      last.closingRoster.averagePotential - first.openingRoster.averagePotential,
      3,
    ),
    userClub: userClubSummary(years),
    winter: winterSummary(years),
    parity: paritySummary(years),
    freeAgency: {
      averageDeclared: round(average(years.map((y) => y.offseason.freeAgency.declared)), 2),
      averageMoved: round(average(years.map((y) => y.offseason.freeAgency.moved)), 2),
      averageMlbDepartures: round(
        average(years.map((y) => y.offseason.freeAgency.mlbDepartures)),
        2,
      ),
      finalPlayersAbroad: last.offseason.freeAgency.playersAbroad,
      averageClubsOverBudget: round(
        average(years.map((y) => y.offseason.freeAgency.clubsOverBudget)),
        2,
      ),
    },
    foreignLifecycle: {
      finalActivePlayers: last.closingRoster.foreignPlayers.total,
      peakActivePlayers: Math.max(...years.map((year) => year.closingRoster.foreignPlayers.total)),
      signings: years.reduce((total, year) => total + year.offseason.foreignSignings, 0),
      renewals: years.reduce((total, year) => total + year.offseason.foreignRenewals, 0),
      releases: years.reduce((total, year) => total + year.offseason.foreignReleases, 0),
      mlbTransfers: years.reduce((total, year) => total + year.offseason.mlbTransfers, 0),
    },
    npbTargetEvaluation: {
      firstSeason: first.targetEvaluation,
      finalSeason: last.targetEvaluation,
      allSeasonsPassed: years.every((year) => year.targetEvaluation.passed),
      endpointMetrics: LONG_TERM_ENDPOINT_METRICS,
      requiredEndpointsPassed,
    },
  };
}

async function simulateFranchise(options: FranchiseRunOptions) {
  let clock = Date.UTC(options.startYear, 0, 1);
  configureRandom(mulberry32(options.seed), () => clock++);
  try {
    // Start from the settled league a new world opens with (see initSettledTeams).
    const world = initSettledWorld(options.startYear);
    let teams = world.teams;
    let overseas = world.overseas;
    let facilities = options.winter === 'off' ? null : initAllClubFacilities(teams);
    const caps = initialRosterCaps(teams);
    const years: YearReport[] = [];
    for (let seasonIndex = 0; seasonIndex < options.years; seasonIndex += 1) {
      const year = options.startYear + seasonIndex;
      const openingRoster = rosterSnapshot(teams);
      const schedule = generateSchedule(year, { rainoutRate: 0, maxRainouts: 0 });
      const rotations = Object.fromEntries(
        teamKeys(teams).map((teamKey) => [teamKey, 0]),
      ) as Record<TeamKey, number>;
      let accumulated: AccumulatedStats = {};
      let totalRuns = 0;
      const played: ScheduleGame[] = [];
      const rosterReviews = new Map<TeamKey, string>();
      const farm = emptyFarmLedger();
      for (const game of schedule) {
        // The day's farm games, played before its first game as the game plays them.
        if (farm.through !== game.date)
          playFarmDay(
            teams,
            schedule.filter((entry) => entry.date === game.date),
            farm,
            game.date,
            `drift:${year}`,
          );
        // The same weekly 一軍 moves the game makes for CPU clubs.
        manageActiveRosters(
          teams,
          [game.homeKey, game.awayKey],
          game.date,
          rosterReviews,
          null,
          farm.stats,
        );
        const result = simulateGame(
          game.homeKey,
          game.awayKey,
          teams,
          null,
          null,
          rotations[game.homeKey],
          rotations[game.awayKey],
          accumulated,
          null,
          null,
          game.date,
        );
        accumulated = accumulateStatsAll(result, accumulated);
        totalRuns += result.score.home + result.score.away;
        played.push({ ...game, played: true, hs: result.score.home, as: result.score.away });
        rotations[game.homeKey] += 1;
        rotations[game.awayKey] += 1;
      }
      const season = seasonSnapshot(accumulated, schedule.length, totalRuns, teams);
      const targetEvaluation = evaluateNpbScoringTargets(season);
      const standings = calcStandings(played);
      const postseasonTeams = { ...teams };
      const postseason = runPostseason({
        teams: postseasonTeams,
        standings,
        schedule: played,
        year,
        leagueAccumulated: accumulated,
      });
      teams = postseasonTeams;
      const competition = competitionSnapshot(played, postseason.japanSeries.winner);
      // The production offseason: standings-order draft and CPU trades included.
      let camps = 0;
      const clubFacilities = facilities;
      const offseason = runFullOffseason(teams, {
        year,
        seasonStats: accumulated,
        farmStats: farm.stats,
        draftOrder: draftOrderFromStandings(standings, calcInterleagueStandings(played)),
        userTeam: 'giants',
        outcome: {
          standings,
          champion: postseason.japanSeries.winner,
          runnerUp: postseasonRunnerUp(postseason),
        },
        overseas,
        develop: !clubFacilities
          ? undefined
          : options.winter === 'user-only'
            ? (opened) => {
                // Only the user's club trains: its coaches and camps, every club's farm
                // facility, then the breakthroughs every club has.
                const coached = applyClubCoachingBonus(
                  opened[USER_TEAM],
                  greedyUserStaff(opened, year),
                  year,
                );
                const camped = applyAutoWinterCamps(coached.team, year);
                camps = camped.camps.length;
                const farmed = applyFarmFacilityOffseasonBonus(
                  { ...opened, [USER_TEAM]: camped.team },
                  clubFacilities,
                  year,
                );
                return applyPlayingTimeBreakthroughs(farmed, accumulated, year).teams;
              }
            : (opened) => {
                const developed = applyWinterDevelopment(opened, {
                  year,
                  seasonStats: accumulated,
                  playerTeam: USER_TEAM,
                  coachingStaff: greedyUserStaff(opened, year),
                  clubFacilities,
                  autoCamps: true,
                });
                camps = developed.camps.length;
                return developed.teams;
              },
      });
      teams = offseason.teams;
      overseas = offseason.overseas;
      let winter: WinterReport | null = null;
      if (facilities) {
        // As the season opens: upkeep, then the CPU clubs' and the user's investment.
        const upkeep =
          options.winter === 'game'
            ? payFacilityUpkeep(teams, facilities)
            : { teams, facilitiesMap: facilities, records: [] };
        const cpu = cpuAutoUpgradeFacilities(
          upkeep.teams,
          upkeep.facilitiesMap,
          USER_TEAM,
          year,
          `drift-${options.seed}`,
        );
        const greedy = greedyUserUpgrades(cpu.teams, cpu.facilitiesMap);
        teams = greedy.teams;
        facilities = greedy.facilitiesMap;
        const levels = teamKeys(teams).flatMap((teamKey) =>
          FACILITY_DEPARTMENTS.map((dept) => facilities![teamKey][dept]),
        );
        const reserves = teamKeys(teams).map((teamKey) => financeOf(teams[teamKey]).reserve ?? 0);
        winter = {
          camps,
          facilityLevelCounts: Object.fromEntries(
            [1, 2, 3, 4, 5].map((level) => [
              String(level),
              levels.filter((value) => value === level).length,
            ]),
          ),
          averageFacilityLevel: round(average(levels), 3),
          userFacilities: facilities[USER_TEAM],
          upkeepPaid: upkeep.records.reduce((total, record) => total + record.paid, 0),
          downgrades: upkeep.records.reduce((total, record) => total + record.downgraded.length, 0),
          reserve: {
            mean: round(average(reserves), 0),
            minimum: Math.min(...reserves),
            maximum: Math.max(...reserves),
          },
        };
      }
      const payrolls = teamKeys(teams).map((teamKey) => teamPayroll(teams[teamKey]));
      const closingRoster = rosterSnapshot(teams);
      if (closingRoster.players !== openingRoster.players)
        throw new Error(
          `Roster size drifted from ${openingRoster.players} to ${closingRoster.players}.`,
        );
      years.push({
        year,
        seasonIndex: seasonIndex + 1,
        openingRoster,
        season,
        targetEvaluation,
        competition,
        offseason: {
          awakeningEvents: offseason.growth.awakeEvents.length,
          retirements: retirementSummary(offseason.exits),
          draft: draftSummary(offseason.draftPicks),
          freeAgentSignings: offseason.freeAgentSignings,
          foreignSignings: offseason.foreignSignings,
          foreignRenewals: offseason.foreignReview.events.filter((e) => e.type === 'renewed')
            .length,
          foreignReleases: offseason.foreignReview.events.filter((e) => e.type === 'released')
            .length,
          mlbTransfers: offseason.foreignReview.events.filter((e) => e.type === 'mlbTransfer')
            .length,
          freeAgency: {
            declared: offseason.declaredFreeAgents.length,
            moved: offseason.freeAgentMoves,
            mlbDepartures: offseason.mlbDepartures.length,
            playersAbroad: overseas.length,
            payrollMinimum: Math.min(...payrolls),
            payrollMaximum: Math.max(...payrolls),
            clubsOverBudget: teamKeys(teams).filter(
              (teamKey) => teamPayroll(teams[teamKey]) > financeOf(teams[teamKey]).budget,
            ).length,
          },
        },
        closingRoster,
        winter,
      });
      console.log(
        `[seed ${options.seed}] ${year}: AVG ${season.battingAverage.toFixed(3)}, ` +
          `ERA ${season.era.toFixed(2)}, HR ${season.homeRuns} ` +
          `(30+ ${season.homeRuns30Plus}, 40+ ${season.homeRuns40Plus}), ` +
          `single-season target ${targetEvaluation.passed ? 'PASS' : 'FAIL'} | ` +
          `OVR F ${openingRoster.averageOvr.fielders.toFixed(1)}→${closingRoster.averageOvr.fielders.toFixed(1)}, ` +
          `P ${openingRoster.averageOvr.pitchers.toFixed(1)}→${closingRoster.averageOvr.pitchers.toFixed(1)} | ` +
          `exited ${offseason.exits.length}, drafted ${offseason.draftPicks.length}, ` +
          `FA ${offseason.freeAgentSignings} (declared ${offseason.declaredFreeAgents.length}, ` +
          `moved ${offseason.freeAgentMoves}, MLB ${offseason.mlbDepartures.length}), ` +
          `foreign ${offseason.foreignSignings} ` +
          `| ${competition.pennants.central}/${competition.pennants.pacific} → ${competition.champion}, ` +
          `win% SD ${competition.winPctStandardDeviation.toFixed(3)}, ` +
          `${USER_TEAM} ${(competition.winPct[USER_TEAM] ?? 0).toFixed(3)}` +
          (winter
            ? ` | facilities avg ${winter.averageFacilityLevel.toFixed(2)}, ` +
              `downgrades ${winter.downgrades}, reserve ${winter.reserve.mean}`
            : ''),
      );
    }
    return { seed: options.seed, initialRosterCaps: caps, summary: driftSummary(years), years };
  } finally {
    resetRandom();
  }
}

export async function runFranchiseDrift(options: CliOptions) {
  const runs = [];
  for (const seed of options.seeds)
    runs.push(
      await simulateFranchise({
        startYear: options.startYear,
        years: options.years,
        seed,
        winter: options.winter,
      }),
    );
  const rolling = runs.map((run) => ({
    seed: run.seed,
    ...rollingTailEvaluation(run.years.map((year) => year.season)),
  }));
  const pooledRolling = Object.fromEntries(
    ROLLING_TAIL_METRICS.map((metric) => {
      const passedWindows = rolling.reduce(
        (total, run) => total + run.metrics[metric].passedWindows,
        0,
      );
      const totalWindows = rolling.reduce(
        (total, run) => total + run.metrics[metric].totalWindows,
        0,
      );
      return [metric, { passedWindows, totalWindows }];
    }),
  );
  const seasons = runs.flatMap((run) => run.years.map((year) => year.season));
  return {
    schemaVersion: 6,
    source: 'continuous-franchise-diagnostic',
    targets: NPB_SCORING_TARGETS,
    configuration: {
      startYear: options.startYear,
      seasons: options.years,
      seeds: options.seeds,
      rollingWindowYears: ROLLING_WINDOW_YEARS,
      weather: 'disabled to isolate roster and growth drift',
      winter: options.winter,
      userTeam: USER_TEAM,
      draftRounds: DRAFT_ROUNDS,
      pitcherUsage: {
        fatigue: PITCHER_USAGE_BALANCE.fatigue,
        pitchCount: PITCHER_USAGE_BALANCE.pitchCount,
        annualStatCaps: false,
        reference: '2025 NPB official individual pitching statistics',
      },
      battingTail: {
        homeRun: AT_BAT_BALANCE.homeRunOnFly,
        annualStatCaps: false,
        forcedPlayerCounts: false,
        reference: '2022-2025 NPB official individual batting statistics and season records',
      },
      offseasonEngine: {
        scope: 'shared with production CPU roster management',
        rosterTargets: { pitchers: 28, fielders: 35 },
        foreignRegistration: {
          registeredLimit: 5,
          simultaneousHitterLimit: 3,
        },
        minimumRoster: { pitchers: 18, fielders: 22 },
        stages: [
          'foreign contract review',
          'growth',
          'CPU roster preparation',
          'free agency',
          'foreign market',
          'draft',
          'final roster competition',
        ],
      },
    },
    investigation: {
      cpuAutomaticRetirementFound: true,
      finding:
        'Production CPU teams and this diagnostic now share the same offseason lifecycle engine.',
    },
    summary: {
      pooled: pooledSeasonEvaluation(seasons),
      rollingTailEvaluation: { pooled: pooledRolling, worlds: rolling },
      worlds: runs.map((run) => ({ seed: run.seed, ...run.summary })),
    },
    worlds: runs.map((run) => ({
      seed: run.seed,
      initialRosterCaps: run.initialRosterCaps,
      years: run.years,
    })),
  };
}

async function main(): Promise<void> {
  const options = parseArguments(process.argv.slice(2));
  const report = await runFranchiseDrift(options);
  const outputPath = resolve(options.output);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  const pooled = report.summary.pooled.means;
  console.log(
    `Pooled over ${report.summary.pooled.seasons} seasons (seeds ${options.seeds.join(', ')}): ` +
      `AVG ${Number(pooled.battingAverage).toFixed(3)}, ERA ${Number(pooled.era).toFixed(2)}, ` +
      `HR ${Number(pooled.homeRuns).toFixed(1)}, 30+ ${Number(pooled.homeRuns30Plus).toFixed(2)}, ` +
      `40+ ${Number(pooled.homeRuns40Plus).toFixed(2)}, pooled target ` +
      `${report.summary.pooled.targetEvaluation.passed ? 'PASS' : 'FAIL'}`,
  );
  for (const [metric, result] of Object.entries(report.summary.rollingTailEvaluation.pooled))
    console.log(
      `  ${ROLLING_WINDOW_YEARS}-year rolling ${metric}: ${result.passedWindows}/${result.totalWindows} windows in range`,
    );
  console.log(
    `Wrote ${options.years}-season franchise drift report for ${options.seeds.length} world(s) to ${outputPath}`,
  );
  if (!report.summary.worlds.every((world) => world.npbTargetEvaluation.requiredEndpointsPassed)) {
    console.error(
      'The first or final franchise season of a world is outside the configured NPB target ranges.',
    );
    process.exitCode = 1;
  }
}

const entryPoint = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (import.meta.url === entryPoint)
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
