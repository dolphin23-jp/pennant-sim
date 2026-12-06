import { AT_BAT_BALANCE, CENTRAL, MATURITY_PEAK_AGE, MLB_BALANCE, PACIFIC } from '../data';
import { numberFeats, type AchievementEvent, type FeatOccasion } from './achievements';
import type { GameFeat } from './feats';
import { teamStrategyFor } from './aiStrategy';
import {
  expectedHomeRunRatePerPlateAppearance,
  kneeSoftRatingDelta,
  softRatingDelta,
} from './atBat';
import { countsAsServiceSeason, domesticFreeAgencyYears } from './contracts';
import { isForeignPlayer } from './foreign';
import { closerRating } from './pitcherPlan';
import { calcOVR } from './ratings';
import { hasGold, specialLevel } from './specials';
import { createBatterStats, createPitcherStats } from './stats';
import type {
  AccumulatedStats,
  BatterStats,
  MlbSeasonRecord,
  PitcherStats,
  Player,
  PlayerParams,
  PlayerSeasonRecord,
  PlayerStats,
  Team,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from './types';

export interface GeneratedChampionRecord {
  year: number;
  champion: TeamKey;
  runnerUp: TeamKey;
  keyBatters?: string[];
  keyPitchers?: string[];
}

export interface FictionalLeagueHistory {
  teams: Teams;
  yearlyStats: YearlyPlayerRecords;
  retiredPlayers: Player[];
  championHistory: GeneratedChampionRecord[];
  careerStats: AccumulatedStats;
  /** No-hitters, perfect games and cycles of the generated seasons, numbered (史上○人目) so
   * the save's first one is not 「史上初」. */
  feats: AchievementEvent[];
}

export interface FictionalLeagueHistoryOptions {
  endYear?: number;
  seasons?: number;
  seed?: number;
  legendsPerTeam?: number;
}

const LEGEND_SURNAMES = [
  '神谷',
  '黒川',
  '榊原',
  '久世',
  '真田',
  '橘',
  '相馬',
  '鳴海',
  '御堂',
  '桐生',
  '高城',
  '東雲',
  '白石',
  '赤城',
  '水野',
  '風間',
  '早瀬',
  '藤堂',
  '大河内',
  '結城',
  '鷹野',
  '月島',
  '朝倉',
  '冬木',
];
const LEGEND_GIVEN_NAMES = [
  '隆志',
  '俊介',
  '誠司',
  '雄大',
  '直樹',
  '健吾',
  '拓真',
  '亮平',
  '和也',
  '慎一',
  '雅人',
  '浩二',
  '大輔',
  '智也',
  '将吾',
  '祐介',
  '航平',
  '圭吾',
  '達也',
  '晃',
  '修平',
  '一成',
  '康介',
  '哲也',
];

/**
 * How a generated season is put together. Every rate is a fit to the live engine: 40 settled
 * seasons played the way balance-new-engine plays them (seeds 20260723 and 20260743, at the
 * engine this history was calibrated on). Playing time follows a player's place on his club
 * that year, the way the live game's fixed lineups, six-man rotations and one closer share it
 * out; the noise on each figure is what a season of that length shows (sampling plus the spread
 * the ratings do not explain). Nothing here caps a total: records come from the tails.
 */
export const LEAGUE_HISTORY_BALANCE = {
  /** 快挙 per season, between NPB's of 2006-2025 (about 1.2 no-hitters a year, a perfect game
   * every decade or two, 1.3 cycles) and the live engine's (0.8 no-hitters, 0.3 combined,
   * 2.0 cycles; perfect games are rarer than a short sample shows). Dates fall in the regular
   * season's six months, from the end of March. */
  feats: {
    noHitter: 0.9,
    perfectGame: 0.1,
    combinedNoHitter: 0.2,
    cycle: 1.5,
    minimumStarts: 12,
    minimumRelieverGames: 30,
    minimumPlateAppearances: 250,
    seasonDays: 180,
    /** Each feat a player has done already multiplies his chance of another by this. */
    repeatFactor: 0.15,
  },
  /** Ratings at an earlier age, as a share of the ratings at the maturity's peak: what the
   * live development model gives the players still on a roster (a 34-year-old's ratings at 28
   * were 3% above today's, a 28-year-old's at 22 were 81% of today's). */
  development: {
    growthPerYear: 0.042,
    plateauYears: 4,
    declinePerYear: 0.01,
    lateDeclineStartAge: 34,
    lateDeclinePerYear: 0.01,
    minimumShare: 0.5,
  },
  /** A regular holds a place among his club's nine (six for the rotation, one closer) and is
   * at least this share as good as the weakest club's equivalent today, rising toward the
   * typical club's as fewer of that year's club are on record (see GroupFloor). */
  regularFloorShare: 0.9,
  lineup: {
    slots: 9,
    regularGames: 142,
    regularGamesSpread: 4,
    minimumRegularGames: 100,
    benchGames: -6,
    benchGamesSpread: 10,
    maximumBenchGames: 60,
    /** The club's best hitters bat at the top of the order and come up most often. */
    topPlateAppearancesPerGame: 4.6,
    plateAppearancesPerSlot: 0.08,
    plateAppearanceSpread: 0.12,
    benchPlateAppearancesPerGame: 3,
    benchPlateAppearanceSpread: 0.3,
  },
  batting: {
    /** Contact and speed count through the at-bat model's own top-end taper
     * (kneeSoftRatingDelta, AT_BAT_BALANCE.hitOnContact), as they do on balls in play. */
    average: {
      base: 0.19854,
      perContact: 0.00111,
      perSpeed: 0.00073,
      perAverageLevel: 0.00417,
      perSprayLevel: 0.00279,
      averageGold: 0.02417,
      sprayGold: 0.01322,
      /** Season-to-season spread the ratings do not explain, beside sampling. */
      talentSpread: 0.0125,
    },
    walk: {
      base: 0.03627,
      perDiscipline: 0.00047,
      perEyeLevel: 0.00272,
      eyeGold: 0.00805,
      talentSpread: 0.0056,
    },
    strikeout: { base: 0.2327, perContact: -0.00056, talentSpread: 0.0087 },
    /** The live curve's home runs (expectedHomeRunRatePerPlateAppearance) at this share. 7d:
     * the curve turned steeper above 70 power, and the history's veterans, drawn at the
     * better form of their younger years, hit 30 or more 7.1 times a season against live
     * play's 5.4 (and 40 or more 2.5 times against 1.4), which set the record books out of
     * live play's reach. */
    homeRunScale: 0.9,
    hitByPitchRate: 0.0092,
    groundIntoDoublePlayRate: 0.0136,
    sacrificeFliesPerGame: 0.0119,
    sacrificeFlySpread: 1.2,
    /** Bunts per game at a 50 bunt rating for a light hitter on a club of average bunt
     * aggression (teamStrategyFor); power hitters swing away. */
    sacrificeBuntsPerGame: 0.06,
    sacrificeBuntSpread: 1.5,
    /** Shares of the hits that are not home runs. */
    doubleShare: { base: 0.10817, perPower: 0.00079 },
    tripleShare: { perSpeed: 0.00039, base: -0.0055, minimum: 0.002 },
    runsBattedIn: { perHomeRun: 1.8281, perOtherHit: 0.2278, perPlateAppearance: 0.0107 },
    /** RBI spread: a floor plus a share of the mean (14 at 100 RBI, 18 at 130, as live). */
    runsBattedInSpread: { minimum: 6, perRunBattedIn: 0.13 },
    /** Steals per time on first: (speed over 50)² and linear terms, 盗塁 and 電光石火, at
     * a club of average steal aggression (teamStrategyFor; the speed clubs run 1.5x). */
    steal: { quadratic: 0.00075, linear: 0.0016, perLevel: 0.00331, gold: 0.02394 },
    stealSuccess: { base: 0.42244, perSpeed: 0.00343, minimum: 0.4, maximum: 0.92 },
    runsSpreadPer600PlateAppearances: 8.5,
  },
  rotation: {
    slots: 6,
    fullStarts: 24,
    /** Starts lost to injury when the season's draw falls short of this many spreads below
     * average (a third of rotation seasons lose some). */
    startsLostPerSpread: 4,
    startsLostBeyondSpread: 0.5,
    minimumRotationStarts: 6,
    maximumStarts: 25,
    spotStarts: 2,
    spotStartSpread: 5,
    maximumSpotStarts: 18,
    inningsPerStart: { base: 4.3268, perStamina: 0.0288, spread: 0.39 },
  },
  pitching: {
    /** log ERA = base − Σ coefficient × softRatingDelta(rating). */
    starterLogEra: {
      base: 1.35557,
      velocity: 0.00683,
      movement: 0.00774,
      breaking: 0.00389,
      control: 0.00496,
    },
    relieverLogEra: {
      base: 1.12566,
      velocity: 0.0085,
      movement: 0.00672,
      breaking: 0.00481,
      control: 0.00395,
    },
    starterLogEraSpread: 0.184,
    relieverLogEraSpread: 0.35,
    strikeoutsPerInning: {
      starterBase: 0.6591,
      relieverBase: 0.7331,
      velocity: 0.0058,
      movement: 0.0042,
      breaking: 0.0038,
      perStrikeoutLevel: 0.0221,
      perSharpnessLevel: 0.0158,
      perRiseLevel: 0.0194,
      strikeoutGold: 0.1486,
      sharpnessGold: 0.0636,
      talentSpread: 0.035,
    },
    hitsPerInning: { base: 1.3186, perOvr: -0.0058, spread: 0.13 },
    walksPerInning: { base: 0.3506, perControl: -0.0059, spread: 0.053 },
    /** Decisions per start from length and ERA; quadratic, since an ace's low ERA turns into
     * wins faster than a straight line says. */
    starterWinsPerStart: {
      base: 0.5333,
      perInningsPerStart: 0.0268,
      perEra: -0.1373,
      perEraSquared: 0.0093,
    },
    starterLossesPerStart: {
      base: -0.3318,
      perInningsPerStart: 0.0449,
      perEra: 0.1418,
      perEraSquared: -0.0059,
    },
    /** Spread of a starter's wins or losses: 2.3 over 24 starts, growing with √starts. */
    decisionSpreadPerRootStart: 0.466,
    runsPerEarnedRun: 1.0757,
    homeRunsPerInning: 0.0733,
    leagueEra: 3.3,
    hitBatsmenPerInning: 0.0392,
    pitchesPerInning: 15.25,
  },
  bullpen: {
    closerGames: 55,
    closerGamesSpread: 7.7,
    setupGames: 52,
    gamesPerBullpenRank: 3.2,
    setupGamesSpread: 9,
    inningsPerGame: 0.98,
    inningsPerGameSpread: 0.12,
    /** Saves of the club's closer: base + per appearance − per point of ERA. 7c: the base
     * was 24.59; refit so the club's top saves in the history's full-roster years match the
     * played seasons (26.7), as the bullpen is used since 7a. */
    saves: { base: 27.2, perGame: 0.1155, perEra: -2.3557, spread: 6.4 },
    closerHoldsPerGame: 0.058,
    closerBlownSavesPerGame: 0.033,
    blownSaveSpread: 1.2,
    /** Holds per appearance of the bullpen's second arm, falling by this ratio a place. 7c:
     * 0.21 and 0.04 before, when the history's top setup man held 12-14 a season against
     * 17.9 in the played seasons, and a played season set a new league record for holds in
     * a quarter of the seasons (docs/improvement-proposals-2.md 2.3.6). Now the history's
     * yearly leader holds about what the played seasons' does (26-27). */
    setupHoldsPerGame: 0.32,
    holdsDecayPerRank: 0.87,
    minimumHoldsPerGame: 0.06,
    setupBlownSavesPerGame: 0.025,
    closerWinsPerGame: 0.052,
    closerLossesPerGame: 0.076,
    setupWinsPerGame: 0.047,
    setupLossesPerGame: 0.037,
    decisionSpread: 1.2,
  },
  legends: {
    minimumCareer: 14,
    maximumCareer: 20,
    minimumDebutAge: 18,
    maximumDebutAge: 22,
    /** A legend's first seasons may predate the record books by this many years. */
    unrecordedEarlySeasons: 2,
    /** A legend is his template at the template's peak, at most this far above today. */
    maximumPeakLift: 1.1,
  },
  /** Recorded pro seasons before 2026; a longer career began before the record books. */
  maximumActiveSeasons: 14,
} as const;

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let output = value;
    output = Math.imul(output ^ (output >>> 15), output | 1);
    output ^= output + Math.imul(output ^ (output >>> 7), output | 61);
    return ((output ^ (output >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.max(minimum, Math.min(maximum, value));

function gaussian(random: () => number, mean = 0, standardDeviation = 1): number {
  const first = Math.max(Number.EPSILON, random());
  const second = random();
  return (
    mean + Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * second) * standardDeviation
  );
}

function randomInt(random: () => number, minimum: number, maximum: number): number {
  return Math.floor(random() * (maximum - minimum + 1)) + minimum;
}

function copyTeams(teams: Teams): Teams {
  return structuredClone(teams);
}

// Reuse the canonical factories so a new stat field never needs a second zero literal.
const emptyBatter = (name: string): BatterStats => createBatterStats(name);
const emptyPitcher = (name: string): PitcherStats => createPitcherStats(name);

/** A rate's spread over `trials`: binomial sampling plus what the ratings leave unexplained. */
const rateSpread = (rate: number, trials: number, talentSpread: number): number =>
  Math.sqrt(talentSpread ** 2 + (rate * (1 - rate)) / Math.max(1, trials));

/** A count's spread when it behaves like a Poisson count of this mean. */
const countSpread = (mean: number): number => Math.sqrt(Math.max(0, mean));

/**
 * A player's ratings at `age`, as a share of his ratings at the peak of his maturity type
 * (MATURITY_PEAK_AGE): rising to the peak, level for a few years, then falling, faster from
 * the mid-thirties.
 */
export function developmentShare(age: number, peakAge: number): number {
  const config = LEAGUE_HISTORY_BALANCE.development;
  const rise = config.growthPerYear * Math.max(0, peakAge - age);
  const decline =
    config.declinePerYear * Math.max(0, age - peakAge - config.plateauYears) +
    config.lateDeclinePerYear * Math.max(0, age - config.lateDeclineStartAge);
  return Math.max(config.minimumShare, 1 - rise - decline);
}

const peakAgeOf = (player: Player): number => MATURITY_PEAK_AGE[player.mat] ?? 27;

/** Ratings at an earlier age relative to the ratings he has now, at his current age. */
const formAtAge = (player: Player, age: number): number =>
  developmentShare(age, peakAgeOf(player)) / developmentShare(player.age, peakAgeOf(player));

/**
 * Runs scored, estimated from the rest of a batting line without any randomness: a home run is
 * a run, and other times on base and steals bring runs at the live engine's rates (fitted over
 * every line of 50+ plate appearances in 40 settled seasons; residual 8.5 runs). Also used to
 * fill in seasons generated before runs were (see storage.ts).
 */
export function estimatedRuns(
  stats: Pick<BatterStats, 'h' | 'hr' | 'd' | 't' | 'bb' | 'sb'> & { hbp?: number },
): number {
  const singles = Math.max(0, stats.h - stats.hr - stats.d - stats.t);
  return Math.max(
    stats.hr,
    Math.round(
      stats.hr +
        0.215 * singles +
        0.4517 * (stats.d + stats.t) +
        0.1864 * (stats.bb + (stats.hbp ?? 0)) +
        0.5147 * stats.sb,
    ),
  );
}

/** Runs allowed from earned runs, at the live league's share of unearned runs. */
export const estimatedRunsAllowed = (earnedRuns: number): number =>
  Math.max(earnedRuns, Math.round(earnedRuns * LEAGUE_HISTORY_BALANCE.pitching.runsPerEarnedRun));

// ---------------------------------------------------------------------------------------
// The draws: one standard normal per field, in a fixed order per role.

interface BatterNoise {
  games: number;
  plateAppearances: number;
  /** Runs (drawn where the at-bat share once was: at-bats now follow from the other fields). */
  runs: number;
  average: number;
  homeRuns: number;
  doubles: number;
  triples: number;
  walks: number;
  strikeouts: number;
  runsBattedIn: number;
  stolenBases: number;
  caughtStealing: number;
  sacrificeBunts: number;
  sacrificeFlies: number;
}

interface PitcherNoise {
  /** Starts for a starter, appearances for a reliever. */
  usage: number;
  innings: number;
  earnedRunAverage: number;
  hits: number;
  walks: number;
  strikeouts: number;
  wins: number;
  losses: number;
  /** A reliever's late-inning work (saves for a closer, holds otherwise); none for starters. */
  bullpen: number | null;
  /** Drawn for クローザー only. */
  blownSaves: number | null;
}

function drawBatterNoise(random: () => number): BatterNoise {
  return {
    games: gaussian(random),
    plateAppearances: gaussian(random),
    runs: gaussian(random),
    average: gaussian(random),
    homeRuns: gaussian(random),
    doubles: gaussian(random),
    triples: gaussian(random),
    walks: gaussian(random),
    strikeouts: gaussian(random),
    runsBattedIn: gaussian(random),
    stolenBases: gaussian(random),
    caughtStealing: gaussian(random),
    sacrificeBunts: gaussian(random),
    sacrificeFlies: gaussian(random),
  };
}

function drawPitcherNoise(player: Player, random: () => number): PitcherNoise {
  const role = player.role ?? 'リリーフ';
  return {
    usage: gaussian(random),
    innings: gaussian(random),
    earnedRunAverage: gaussian(random),
    hits: gaussian(random),
    walks: gaussian(random),
    strikeouts: gaussian(random),
    wins: gaussian(random),
    losses: gaussian(random),
    bullpen: role === '先発' ? null : gaussian(random),
    blownSaves: role === 'クローザー' ? gaussian(random) : null,
  };
}

/** A season before it is filled in: who, where, when, how good, and its draws. */
/** What a season's line is drawn from: the player, the form and the draws, and the park. */
interface SeasonDraw {
  player: Player;
  /** Ratings this season as a share of the player's listed ratings. */
  form: number;
  /** calcOVR at that form, unrounded (it orders the club's players). */
  overall: number;
  noise: BatterNoise | PitcherNoise;
  park: Team['park'] | undefined;
}

interface PendingRecord extends SeasonDraw {
  teamKey: TeamKey;
  team: Team;
  year: number;
  age: number;
}

/** His place on the club that year. */
interface SeasonSlot {
  /** 1 = the club's best that year in his group (hitters, starters, bullpen). */
  rank: number;
  /** In the lineup, the rotation or (for the bullpen's first arm) closing games. */
  regular: boolean;
}

function pendingRecord(
  player: Player,
  teamKey: TeamKey,
  team: Team,
  year: number,
  age: number,
  form: number,
  random: () => number,
): PendingRecord {
  return {
    player,
    teamKey,
    team,
    year,
    age,
    form,
    overall: calcOVR(player) * form,
    noise: player.isP ? drawPitcherNoise(player, random) : drawBatterNoise(random),
    park: team.park,
  };
}

// ---------------------------------------------------------------------------------------
// Playing time: each club-season's hitters, starters and bullpen in order of ability.

/**
 * The level a recorded player must reach to hold a regular's place (the lineup, the rotation,
 * the closer's job). With the club's whole group on record that season it is 90% of today's
 * weakest club's equivalent; the fewer of the club's players the books hold for that season,
 * the closer it rises to the typical club's, since the rest of that year's club were men of
 * ordinary quality who are not in the records.
 */
interface GroupFloor {
  lenient: number;
  strict: number;
  /** The typical club's number of players in the group today. */
  groupSize: number;
}

interface RegularFloors {
  lineup: GroupFloor;
  rotation: GroupFloor;
  closer: GroupFloor;
}

function floorFor(floor: GroupFloor, recorded: number): number {
  const share = Math.min(1, recorded / Math.max(1, floor.groupSize));
  return floor.strict + (floor.lenient - floor.strict) * share;
}

const bullpenRating = (record: PendingRecord): number => closerRating(record.player) * record.form;

/** The weakest club's ninth hitter, sixth starter and best reliever today, at 90%. */
function regularFloors(teams: Teams): RegularFloors {
  const share = LEAGUE_HISTORY_BALANCE.regularFloorShare;
  const kthBest = (values: number[], k: number): number => {
    const sorted = [...values].sort((first, second) => second - first);
    return sorted[Math.min(k, sorted.length) - 1] ?? 0;
  };
  const median = (values: number[]): number => {
    const sorted = [...values].sort((first, second) => first - second);
    return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
  };
  const clubs = Object.values(teams);
  const group = (
    members: (team: Team) => Player[],
    rating: (player: Player) => number,
    slots: number,
  ): GroupFloor => {
    const levels = clubs.map((team) => kthBest(members(team).map(rating), slots));
    return {
      lenient: share * (levels.length ? Math.min(...levels) : 0),
      strict: median(levels),
      groupSize: median(clubs.map((team) => members(team).length)),
    };
  };
  return {
    lineup: group(
      (team) => team.fielders,
      (player) => calcOVR(player),
      LEAGUE_HISTORY_BALANCE.lineup.slots,
    ),
    rotation: group(
      (team) => team.pitchers.filter((player) => player.role === '先発'),
      (player) => calcOVR(player),
      LEAGUE_HISTORY_BALANCE.rotation.slots,
    ),
    closer: group(
      (team) => team.pitchers.filter((player) => player.role !== '先発'),
      closerRating,
      1,
    ),
  };
}

function assignSlots(
  records: readonly PendingRecord[],
  floors: RegularFloors,
): Map<PendingRecord, SeasonSlot> {
  const slots = new Map<PendingRecord, SeasonSlot>();
  const groups = new Map<string, PendingRecord[]>();
  for (const record of records) {
    const key = `${record.teamKey}:${record.year}`;
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }
  const ordered = (group: PendingRecord[], value: (record: PendingRecord) => number) =>
    [...group].sort(
      (first, second) =>
        value(second) - value(first) ||
        (first.player.id < second.player.id ? -1 : first.player.id > second.player.id ? 1 : 0),
    );
  const place = (
    members: PendingRecord[],
    value: (record: PendingRecord) => number,
    regularSlots: number,
    floor: GroupFloor,
  ) => {
    const level = floorFor(floor, members.length);
    ordered(members, value).forEach((record, index) =>
      slots.set(record, {
        rank: index + 1,
        regular: index < regularSlots && value(record) >= level,
      }),
    );
  };
  for (const group of groups.values()) {
    place(
      group.filter((record) => !record.player.isP),
      (record) => record.overall,
      LEAGUE_HISTORY_BALANCE.lineup.slots,
      floors.lineup,
    );
    place(
      group.filter((record) => record.player.isP && record.player.role === '先発'),
      (record) => record.overall,
      LEAGUE_HISTORY_BALANCE.rotation.slots,
      floors.rotation,
    );
    // Saves go to one closer a club-season, the best arm in the bullpen whatever his listed
    // role, as the live game's closer order picks him; everyone else in the bullpen holds leads.
    place(
      group.filter((record) => record.player.isP && record.player.role !== '先発'),
      bullpenRating,
      1,
      floors.closer,
    );
  }
  return slots;
}

// ---------------------------------------------------------------------------------------
// Filling a season in.

const goldFlag = (player: Player, id: string): number => (hasGold(player, id) ? 1 : 0);

/** How much more or less than the league's average club a club steals and bunts (its live
 * manager's aggression, teamStrategyFor, over the league mean). */
interface ClubTendencies {
  steal: number;
  bunt: number;
}

function clubTendencies(teamKeys: readonly TeamKey[]): Map<TeamKey, ClubTendencies> {
  const strategies = teamKeys.map((teamKey) => [teamKey, teamStrategyFor(teamKey)] as const);
  const mean = (values: number[]) =>
    values.reduce((total, value) => total + value, 0) / Math.max(1, values.length);
  const steal = mean(strategies.map(([, strategy]) => strategy.stealAggression));
  const bunt = mean(strategies.map(([, strategy]) => strategy.buntAggression));
  return new Map(
    strategies.map(([teamKey, strategy]) => [
      teamKey,
      { steal: strategy.stealAggression / steal, bunt: strategy.buntAggression / bunt },
    ]),
  );
}

function generateBatterStats(
  record: SeasonDraw,
  slot: SeasonSlot,
  club: ClubTendencies,
): BatterStats {
  const { player, form } = record;
  const noise = record.noise as BatterNoise;
  const lineup = LEAGUE_HISTORY_BALANCE.lineup;
  const config = LEAGUE_HISTORY_BALANCE.batting;
  const contact = (((player.p.cf ?? 50) + (player.p.cb ?? 50)) / 2) * form;
  const power = (player.p.pw ?? 50) * form;
  const speed = (player.p.sp ?? 50) * form;
  const discipline = (player.p.dc ?? 50) * form;
  // Half of a club's games are at home.
  const homeRunPark = (1 + (record.park?.homeRun ?? 1)) / 2;
  const hitPark = (1 + (record.park?.hit ?? 1)) / 2;

  const games = slot.regular
    ? clamp(
        Math.round(lineup.regularGames + noise.games * lineup.regularGamesSpread),
        lineup.minimumRegularGames,
        143,
      )
    : clamp(
        Math.round(lineup.benchGames + noise.games * lineup.benchGamesSpread),
        0,
        lineup.maximumBenchGames,
      );
  const perGame = slot.regular
    ? Math.max(
        3,
        lineup.topPlateAppearancesPerGame -
          lineup.plateAppearancesPerSlot * (slot.rank - 1) +
          noise.plateAppearances * lineup.plateAppearanceSpread,
      )
    : Math.max(
        1,
        lineup.benchPlateAppearancesPerGame +
          noise.plateAppearances * lineup.benchPlateAppearanceSpread,
      );
  const pa = Math.round(games * perGame);

  const walkRate = Math.max(
    0.01,
    config.walk.base +
      config.walk.perDiscipline * discipline +
      config.walk.perEyeLevel * specialLevel(player, 'eye') +
      config.walk.eyeGold * goldFlag(player, 'eye_gold'),
  );
  const walks = clamp(
    Math.round(pa * (walkRate + noise.walks * rateSpread(walkRate, pa, config.walk.talentSpread))),
    0,
    pa,
  );
  const hitByPitch = Math.min(pa - walks, Math.round(pa * config.hitByPitchRate));
  // Power hitters are not asked to bunt.
  const buntRate =
    config.sacrificeBuntsPerGame *
    club.bunt *
    ((player.p.bnt ?? 40) / 50) *
    clamp((90 - power) / 40, 0, 1.5);
  const sacrificeBunts = clamp(
    Math.round(games * buntRate + noise.sacrificeBunts * config.sacrificeBuntSpread),
    0,
    Math.max(0, pa - walks - hitByPitch),
  );
  const sacrificeFlies = clamp(
    Math.round(
      games * config.sacrificeFliesPerGame + noise.sacrificeFlies * config.sacrificeFlySpread,
    ),
    0,
    Math.max(0, pa - walks - hitByPitch - sacrificeBunts),
  );
  const ab = Math.max(0, pa - walks - hitByPitch - sacrificeBunts - sacrificeFlies);

  const averageConfig = config.average;
  const taper = (rating: number) =>
    kneeSoftRatingDelta(
      rating,
      AT_BAT_BALANCE.hitOnContact.topEndKnee,
      AT_BAT_BALANCE.hitOnContact.topEndSoftness,
    );
  const averageRate =
    Math.max(
      0.05,
      averageConfig.base +
        averageConfig.perContact * taper(contact) +
        averageConfig.perSpeed * taper(speed) +
        averageConfig.perAverageLevel * specialLevel(player, 'avg') +
        averageConfig.perSprayLevel * specialLevel(player, 'spray') +
        averageConfig.averageGold * goldFlag(player, 'avg_gold') +
        averageConfig.sprayGold * goldFlag(player, 'spray_gold'),
    ) * hitPark;
  const average = clamp(
    averageRate + noise.average * rateSpread(averageRate, ab, averageConfig.talentSpread),
    0,
    1,
  );
  const hits = clamp(Math.round(ab * average), 0, ab);

  // Home runs follow the live at-bat model's own curve for this power (expectedHomeRunRate…).
  const homeRunMean =
    pa *
    config.homeRunScale *
    homeRunPark *
    expectedHomeRunRatePerPlateAppearance(power, {
      slugger: hasGold(player, 'slugger_gold'),
      contact,
      discipline,
      pullLevel: specialLevel(player, 'pull'),
      oppoLevel: specialLevel(player, 'oppo'),
      sprayLevel: specialLevel(player, 'spray'),
    });
  const homeRuns = clamp(
    Math.round(homeRunMean + noise.homeRuns * countSpread(homeRunMean)),
    0,
    hits,
  );
  const otherHits = hits - homeRuns;
  const doubleMean = otherHits * (config.doubleShare.base + config.doubleShare.perPower * power);
  const doubles = clamp(
    Math.round(doubleMean + noise.doubles * countSpread(doubleMean)),
    0,
    otherHits,
  );
  const tripleMean =
    otherHits *
    Math.max(
      config.tripleShare.minimum,
      config.tripleShare.perSpeed * speed + config.tripleShare.base,
    );
  const triples = clamp(
    Math.round(tripleMean + noise.triples * countSpread(tripleMean)),
    0,
    otherHits - doubles,
  );
  const singles = otherHits - doubles - triples;

  const strikeoutRate = Math.max(
    0.05,
    config.strikeout.base + config.strikeout.perContact * contact,
  );
  const strikeouts = clamp(
    Math.round(
      pa *
        (strikeoutRate +
          noise.strikeouts * rateSpread(strikeoutRate, pa, config.strikeout.talentSpread)),
    ),
    0,
    ab - hits,
  );

  const runsBattedInMean =
    config.runsBattedIn.perHomeRun * homeRuns +
    config.runsBattedIn.perOtherHit * otherHits +
    config.runsBattedIn.perPlateAppearance * pa;
  const runsBattedIn = Math.max(
    homeRuns,
    Math.round(
      runsBattedInMean +
        noise.runsBattedIn *
          Math.hypot(
            config.runsBattedInSpread.minimum,
            config.runsBattedInSpread.perRunBattedIn * runsBattedInMean,
          ),
    ),
  );

  const speedOver = Math.max(0, speed - 50);
  const stealRate =
    club.steal *
    ((config.steal.quadratic * speedOver ** 2) / 100 +
      config.steal.linear * speedOver +
      config.steal.perLevel * specialLevel(player, 'sb') +
      config.steal.gold * goldFlag(player, 'sb_gold'));
  const stealMean = (singles + walks + hitByPitch) * stealRate;
  const stolenBases = Math.max(
    0,
    Math.round(stealMean + noise.stolenBases * countSpread(stealMean)),
  );
  const success = clamp(
    config.stealSuccess.base + config.stealSuccess.perSpeed * speed,
    config.stealSuccess.minimum,
    config.stealSuccess.maximum,
  );
  const caughtMean = (stolenBases * (1 - success)) / success;
  const caughtStealing = Math.max(
    0,
    Math.round(caughtMean + noise.caughtStealing * countSpread(caughtMean)),
  );

  const line = {
    h: hits,
    hr: homeRuns,
    d: doubles,
    t: triples,
    bb: walks,
    hbp: hitByPitch,
    sb: stolenBases,
  };
  const runs = Math.max(
    homeRuns,
    Math.round(
      estimatedRuns(line) +
        noise.runs * config.runsSpreadPer600PlateAppearances * Math.sqrt(pa / 600),
    ),
  );

  return {
    ...emptyBatter(player.name),
    g: games,
    pa,
    ab,
    h: hits,
    s: singles,
    d: doubles,
    t: triples,
    hr: homeRuns,
    bb: walks,
    k: strikeouts,
    rbi: runsBattedIn,
    sb: stolenBases,
    cs: caughtStealing,
    bnt: sacrificeBunts,
    sf: sacrificeFlies,
    r: runs,
    hbp: hitByPitch,
    gdp: Math.round(pa * config.groundIntoDoublePlayRate),
  };
}

function bestBreakingBall(params: PlayerParams): number {
  return (params.pitches ?? [])
    .filter((pitch) => pitch.type !== '直球')
    .reduce((best, pitch) => Math.max(best, pitch.shr), 50);
}

function generatePitcherStats(record: SeasonDraw, slot: SeasonSlot): PitcherStats {
  const { player, form } = record;
  const noise = record.noise as PitcherNoise;
  const role = player.role ?? 'リリーフ';
  const starter = role === '先発';
  const rotation = LEAGUE_HISTORY_BALANCE.rotation;
  const pitching = LEAGUE_HISTORY_BALANCE.pitching;
  const bullpen = LEAGUE_HISTORY_BALANCE.bullpen;
  const velocity = (player.p.vel ?? 50) * form;
  const movement = (player.p.nobi ?? 50) * form;
  const control = (player.p.ctrl ?? 50) * form;
  const stamina = (player.p.stam ?? 50) * form;
  const breaking = bestBreakingBall(player.p) * form;
  const closer = !starter && slot.regular;

  const starts = starter
    ? slot.regular
      ? clamp(
          Math.round(
            rotation.fullStarts -
              Math.max(0, -noise.usage - rotation.startsLostBeyondSpread) *
                rotation.startsLostPerSpread,
          ),
          rotation.minimumRotationStarts,
          rotation.maximumStarts,
        )
      : clamp(
          Math.round(
            rotation.spotStarts +
              noise.usage * rotation.spotStartSpread -
              (slot.rank - rotation.slots - 1),
          ),
          0,
          rotation.maximumSpotStarts,
        )
    : 0;
  // The bullpen's second arm on is a setup man; each place further down pitches less.
  const bullpenRank = Math.max(2, slot.rank);
  const games = starter
    ? starts
    : closer
      ? clamp(Math.round(bullpen.closerGames + noise.usage * bullpen.closerGamesSpread), 10, 80)
      : clamp(
          Math.round(
            bullpen.setupGames -
              bullpen.gamesPerBullpenRank * (bullpenRank - 2) +
              noise.usage * bullpen.setupGamesSpread,
          ),
          0,
          80,
        );
  const innings = starter
    ? starts *
      Math.max(
        3,
        rotation.inningsPerStart.base +
          rotation.inningsPerStart.perStamina * stamina +
          noise.innings * rotation.inningsPerStart.spread,
      )
    : games *
      clamp(bullpen.inningsPerGame + noise.innings * bullpen.inningsPerGameSpread, 0.5, 1.5);
  const ip3 = Math.round(innings * 3);
  const outs = ip3 / 3;

  const logEra = starter ? pitching.starterLogEra : pitching.relieverLogEra;
  const medianEra = Math.exp(
    logEra.base -
      logEra.velocity * softRatingDelta(velocity) -
      logEra.movement * softRatingDelta(movement) -
      logEra.breaking * softRatingDelta(breaking) -
      logEra.control * softRatingDelta(control),
  );
  // ERA is skewed: a run more is easier than a run less, so its spread is on the log scale.
  const eraSpread = Math.sqrt(
    (starter ? pitching.starterLogEraSpread : pitching.relieverLogEraSpread) ** 2 +
      9 / Math.max(1, medianEra * outs),
  );
  const era = medianEra * Math.exp(noise.earnedRunAverage * eraSpread);
  const earnedRuns = Math.round((era * ip3) / 27);

  const hitsAllowed = Math.max(
    0,
    Math.round(
      outs *
        Math.max(
          0.3,
          pitching.hitsPerInning.base +
            pitching.hitsPerInning.perOvr * record.overall +
            noise.hits * pitching.hitsPerInning.spread,
        ),
    ),
  );
  const walks = Math.max(
    0,
    Math.round(
      outs *
        Math.max(
          0.03,
          pitching.walksPerInning.base +
            pitching.walksPerInning.perControl * softRatingDelta(control) +
            noise.walks * pitching.walksPerInning.spread,
        ),
    ),
  );
  const strikeoutConfig = pitching.strikeoutsPerInning;
  const strikeoutRate = Math.max(
    0.2,
    (starter ? strikeoutConfig.starterBase : strikeoutConfig.relieverBase) +
      strikeoutConfig.velocity * softRatingDelta(velocity) +
      strikeoutConfig.movement * softRatingDelta(movement) +
      strikeoutConfig.breaking * softRatingDelta(breaking) +
      strikeoutConfig.perStrikeoutLevel * specialLevel(player, 'kk') +
      strikeoutConfig.perSharpnessLevel * specialLevel(player, 'kire') +
      strikeoutConfig.perRiseLevel * specialLevel(player, 'nobi') +
      strikeoutConfig.strikeoutGold * goldFlag(player, 'kk_gold') +
      strikeoutConfig.sharpnessGold * goldFlag(player, 'kire_gold'),
  );
  const strikeouts = Math.max(
    0,
    Math.round(
      outs *
        (strikeoutRate +
          noise.strikeouts *
            Math.sqrt(strikeoutConfig.talentSpread ** 2 + strikeoutRate / Math.max(1, outs))),
    ),
  );

  let wins: number;
  let losses: number;
  if (starter) {
    const perStart = starts > 0 ? outs / starts : 0;
    const decisionSpread = pitching.decisionSpreadPerRootStart * Math.sqrt(starts);
    // The fit is quadratic in ERA; past 7.4 it would turn back up, so ERA is held there.
    const decisionEra = Math.min(era, 7.4);
    const winRate = Math.max(
      0,
      pitching.starterWinsPerStart.base +
        pitching.starterWinsPerStart.perInningsPerStart * perStart +
        pitching.starterWinsPerStart.perEra * decisionEra +
        pitching.starterWinsPerStart.perEraSquared * decisionEra ** 2,
    );
    const lossRate = Math.max(
      0,
      pitching.starterLossesPerStart.base +
        pitching.starterLossesPerStart.perInningsPerStart * perStart +
        pitching.starterLossesPerStart.perEra * decisionEra +
        pitching.starterLossesPerStart.perEraSquared * decisionEra ** 2,
    );
    wins = clamp(Math.round(starts * winRate + noise.wins * decisionSpread), 0, starts);
    losses = clamp(Math.round(starts * lossRate + noise.losses * decisionSpread), 0, starts - wins);
  } else {
    wins = Math.max(
      0,
      Math.round(
        games * (closer ? bullpen.closerWinsPerGame : bullpen.setupWinsPerGame) +
          noise.wins * bullpen.decisionSpread,
      ),
    );
    losses = Math.max(
      0,
      Math.round(
        games * (closer ? bullpen.closerLossesPerGame : bullpen.setupLossesPerGame) +
          noise.losses * bullpen.decisionSpread,
      ),
    );
  }

  let saves = 0;
  let holds = 0;
  let blownSaves = 0;
  if (!starter && games > 0) {
    const bullpenNoise = noise.bullpen ?? 0;
    if (closer) {
      saves = clamp(
        Math.round(
          bullpen.saves.base +
            bullpen.saves.perGame * games +
            bullpen.saves.perEra * era +
            bullpenNoise * bullpen.saves.spread,
        ),
        0,
        games,
      );
      holds = Math.round(games * bullpen.closerHoldsPerGame);
      blownSaves = Math.max(
        0,
        Math.round(
          games * bullpen.closerBlownSavesPerGame +
            (noise.blownSaves ?? 0) * bullpen.blownSaveSpread,
        ),
      );
    } else {
      const holdMean =
        games *
        Math.max(
          bullpen.minimumHoldsPerGame,
          bullpen.setupHoldsPerGame * bullpen.holdsDecayPerRank ** (bullpenRank - 2),
        );
      holds = clamp(Math.round(holdMean + bullpenNoise * countSpread(holdMean)), 0, games);
      blownSaves = Math.round(games * bullpen.setupBlownSavesPerGame);
    }
  }

  const hitBatsmen = Math.round(outs * pitching.hitBatsmenPerInning);
  return {
    ...emptyPitcher(player.name),
    g: games,
    gs: starts,
    w: wins,
    l: losses,
    sv: saves,
    hld: holds,
    bs: blownSaves,
    ip3,
    h: hitsAllowed,
    bb: walks,
    k: strikeouts,
    er: earnedRuns,
    r: estimatedRunsAllowed(earnedRuns),
    hr: Math.round(outs * pitching.homeRunsPerInning * Math.min(2, era / pitching.leagueEra)),
    hbp: hitBatsmen,
    bf: ip3 + hitsAllowed + walks + hitBatsmen,
    pc: Math.round(outs * pitching.pitchesPerInning),
  };
}

/**
 * 7d: a season in MLB for a player who left for it (freeAgency.ts advanceOverseasPlayers),
 * drawn from the books' own generators (MLB_BALANCE): the player's ratings at MLB's discount, the
 * place from the OVR against MLB's with a draw on it, and a neutral park. A player who falls
 * short of a part-time place spends the season in the minors, with no line.
 */
export function generateMlbSeason(
  player: Player,
  year: number,
  random: () => number,
): MlbSeasonRecord {
  const balance = MLB_BALANCE;
  const overall = calcOVR(player);
  const standing = overall + gaussian(random) * balance.standingSpread;
  const base = { year, age: player.age };
  if (standing < balance.benchOvr) return { ...base, level: 'minors', regular: false };
  const regular = standing >= balance.regularOvr;
  // A regular's place in the order or the rotation, higher the further the player stands above
  // MLB's regulars.
  const place = (lastPlace: number) =>
    clamp(Math.round(1 + (balance.regularOvr + 15 - standing) / 3), 1, lastPlace);
  const role = player.role ?? 'リリーフ';
  const slot: SeasonSlot = !player.isP
    ? { rank: regular ? place(9) : 10, regular }
    : role === '先発'
      ? { rank: regular ? place(5) : LEAGUE_HISTORY_BALANCE.rotation.slots + 1, regular }
      : // A reliever's regular place is the closer's job only for a closer; others set up.
        {
          rank: regular ? (role === 'クローザー' ? 1 : 2) : 5,
          regular: regular && role === 'クローザー',
        };
  const draw: SeasonDraw = {
    player,
    form: balance.ratingShare,
    overall: overall * balance.ratingShare,
    noise: player.isP ? drawPitcherNoise(player, random) : drawBatterNoise(random),
    park: undefined,
  };
  return {
    ...base,
    level: 'majors',
    regular,
    stats: player.isP
      ? generatePitcherStats(draw, slot)
      : generateBatterStats(draw, slot, balance.clubTendencies),
  };
}

function scaledParams(params: PlayerParams, form: number): PlayerParams {
  const output = structuredClone(params);
  for (const [key, value] of Object.entries(output)) {
    if (key !== 'pitches' && typeof value === 'number')
      (output as unknown as Record<string, unknown>)[key] = Math.round(value * form);
  }
  return output;
}

function finishedRecord(
  record: PendingRecord,
  slot: SeasonSlot,
  club: ClubTendencies,
): PlayerSeasonRecord {
  const { player } = record;
  return {
    playerId: player.id,
    playerName: player.name,
    year: record.year,
    age: record.age,
    teamKey: record.teamKey,
    teamName: record.team.n,
    teamAbbreviation: record.team.ab,
    isPitcher: player.isP,
    role: player.role,
    position: player.pos,
    ovr: Math.round(record.overall),
    params: scaledParams(player.p, record.form),
    stats: player.isP
      ? generatePitcherStats(record, slot)
      : generateBatterStats(record, slot, club),
  };
}

function mergeStats(base: PlayerStats | undefined, addition: PlayerStats): PlayerStats {
  if (!base || base.type !== addition.type) return structuredClone(addition);
  const merged = { ...base } as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(addition)) {
    if (typeof value === 'number') merged[key] = Number(merged[key] ?? 0) + value;
    else if (key === 'name' || key === 'type') merged[key] = value;
  }
  return merged as unknown as PlayerStats;
}

function addRecord(
  yearlyStats: YearlyPlayerRecords,
  careerStats: AccumulatedStats,
  record: PlayerSeasonRecord,
): void {
  const key = String(record.year);
  (yearlyStats[key] ??= []).push(record);
  careerStats[record.playerId] = mergeStats(careerStats[record.playerId], record.stats);
}

/**
 * Service time (在籍年数, the count FA rights follow) as the records show it: the seasons
 * in the books that count as a season with the top team (countsAsServiceSeason), so the
 * player card agrees with the year-by-year list. A player who has used his FA rights keeps
 * the seasons he has served since; one whose records would not have given him the rights
 * never used them. Foreign players keep their NPB seasons from the profile.
 */
function withRecordedServiceTime(
  entries: ReadonlyArray<[TeamKey, Team]>,
  yearlyStats: YearlyPlayerRecords,
): void {
  const served = new Map<string, number>();
  for (const records of Object.values(yearlyStats))
    for (const record of records)
      if (countsAsServiceSeason(record.stats))
        served.set(record.playerId, (served.get(record.playerId) ?? 0) + 1);
  for (const [, team] of entries)
    for (const player of [...team.fielders, ...team.pitchers]) {
      if (isForeignPlayer(player)) continue;
      const before = player.serviceYears ?? 0;
      const serviceYears = served.get(player.id) ?? 0;
      player.serviceYears = serviceYears;
      if (player.faExercisedAt == null) continue;
      const since = Math.max(0, before - player.faExercisedAt);
      const exercisedAt = serviceYears - since;
      if (exercisedAt >= domesticFreeAgencyYears(player)) player.faExercisedAt = exercisedAt;
      else delete player.faExercisedAt;
    }
}

/** Foreign players have played only their NPB seasons here. */
function recordedProYears(player: Player, proYears: number): number {
  const profile = player.foreignProfile;
  return profile ? Math.min(proYears, Math.max(0, profile.npbSeasons)) : proYears;
}

/**
 * A retired star of the club, modelled on one of its best players today, whose long career
 * ended a few seasons ago: debut at 18-22 and 14-20 seasons, almost all of them inside the
 * record books, so the league's all-time leaders are men who played a whole career.
 */
function createLegend(
  template: Player,
  teamKey: TeamKey,
  index: number,
  endYear: number,
  seasons: number,
  random: () => number,
): { legend: Player; firstYear: number; finalYear: number; debutAge: number } {
  const config = LEAGUE_HISTORY_BALANCE.legends;
  const surname =
    LEGEND_SURNAMES[
      (index * 5 + randomInt(random, 0, LEGEND_SURNAMES.length - 1)) % LEGEND_SURNAMES.length
    ];
  const given =
    LEGEND_GIVEN_NAMES[
      (index * 7 + randomInt(random, 0, LEGEND_GIVEN_NAMES.length - 1)) % LEGEND_GIVEN_NAMES.length
    ];
  const careerLength = randomInt(random, config.minimumCareer, config.maximumCareer);
  const yearsSinceRetirement = randomInt(
    random,
    1,
    Math.max(1, seasons - careerLength + 1 + config.unrecordedEarlySeasons),
  );
  const debutAge = randomInt(random, config.minimumDebutAge, config.maximumDebutAge);
  const finalYear = endYear + 1 - yearsSinceRetirement;
  const firstYear = finalYear - careerLength + 1;
  const legend: Player = {
    ...structuredClone(template),
    id: `legend:${teamKey}:${index}:${endYear}`,
    name: `${surname} ${given}`,
    age: debutAge + careerLength - 1 + yearsSinceRetirement,
    tk: teamKey,
    fatigue: 0,
    injuryDays: 0,
    activeRoster: false,
    note: `${finalYear}年引退の球団OB`,
    proYears: careerLength,
  };
  return { legend, firstYear, finalYear, debutAge };
}

/** Each club's best hitter and best starter today stand in for its legends, then its next
 * best hitter and its best reliever, and so on in turn. A club's icons are its everyday stars
 * and its ace; a legend closer would hold the saves record by a dozen seasons of saves. */
function legendTemplates(team: Team): Player[] {
  const byOverall = (players: Player[]) =>
    [...players].sort((first, second) => calcOVR(second) - calcOVR(first));
  const hitters = byOverall(team.fielders);
  const starters = byOverall(team.pitchers.filter((player) => player.role === '先発'));
  const relievers = byOverall(team.pitchers.filter((player) => player.role !== '先発'));
  const staff = [
    ...starters.slice(0, 1),
    ...relievers.slice(0, 1),
    ...starters.slice(1),
    ...relievers.slice(1),
  ];
  const templates: Player[] = [];
  for (let index = 0; index < Math.max(hitters.length, staff.length); index += 1) {
    if (hitters[index]) templates.push(hitters[index]);
    if (staff[index]) templates.push(staff[index]);
  }
  return templates;
}

/** Draws from a Poisson distribution with mean `mean` (Knuth's method; the means are small). */
function poisson(random: () => number, mean: number): number {
  const limit = Math.exp(-mean);
  let count = 0;
  let product = random();
  while (product > limit) {
    count += 1;
    product *= random();
  }
  return count;
}

/** One record, chosen with probability in proportion to `weight`. */
function weightedPick<T>(
  random: () => number,
  items: readonly T[],
  weight: (item: T) => number,
): T | null {
  const total = items.reduce((sum, item) => sum + Math.max(0, weight(item)), 0);
  if (total <= 0) return null;
  let roll = random() * total;
  for (const item of items) {
    roll -= Math.max(0, weight(item));
    if (roll <= 0) return item;
  }
  return items[items.length - 1] ?? null;
}

/**
 * The generated seasons' 快挙. A no-hitter goes to a regular starter, more often a good one; a
 * cycle to a regular hitter, more often a good one with some speed; a combined no-hitter
 * passes from a starter to one to three of his club's relievers. The opponent is a club of
 * the same league.
 */
function historicalFeats(
  yearlyStats: YearlyPlayerRecords,
  startYear: number,
  endYear: number,
  random: () => number,
): AchievementEvent[] {
  const config = LEAGUE_HISTORY_BALANCE.feats;
  const occasions: FeatOccasion[] = [];
  // A feat is rare for anyone: a better player is likelier, but not by a square, and a
  // player who has done it already is far less likely to again (NPB has few repeaters).
  const done = new Map<string, number>();
  const quality = (record: PlayerSeasonRecord, type: GameFeat['type']) =>
    Math.max(1, record.ovr - 40) *
    config.repeatFactor ** (done.get(`${type}:${record.playerId}`) ?? 0);
  for (let year = startYear; year <= endYear; year += 1) {
    const records = yearlyStats[String(year)] ?? [];
    const starters = records.filter(
      (record) => record.stats.type === 'pit' && record.stats.gs >= config.minimumStarts,
    );
    const relievers = records.filter(
      (record) =>
        record.stats.type === 'pit' &&
        record.stats.gs < 3 &&
        record.stats.g >= config.minimumRelieverGames,
    );
    const hitters = records.filter(
      (record) => record.stats.type === 'bat' && record.stats.pa >= config.minimumPlateAppearances,
    );
    const opponent = (teamKey: TeamKey): TeamKey => {
      const league = CENTRAL.includes(teamKey) ? CENTRAL : PACIFIC;
      const others = league.filter((key) => key !== teamKey);
      return others[randomInt(random, 0, others.length - 1)]!;
    };
    const dates = new Set<string>();
    const date = () => {
      // Regular-season days from 28 March; two feats never share a date.
      for (;;) {
        const day = new Date(Date.UTC(year, 2, 28 + randomInt(random, 0, config.seasonDays)));
        const iso = day.toISOString().slice(0, 10);
        if (!dates.has(iso)) {
          dates.add(iso);
          return iso;
        }
      }
    };
    let index = 0;
    const push = (feat: GameFeat) => {
      const key = `${feat.type}:${feat.playerId}`;
      done.set(key, (done.get(key) ?? 0) + 1);
      occasions.push({
        feat,
        gameId: `history:${year}:${(index += 1)}`,
        date: date(),
        year,
        postseason: false,
      });
    };
    const pitcherFeat = (type: 'noHitter' | 'perfectGame') => {
      const starter = weightedPick(
        random,
        starters,
        (record) => (record.stats.type === 'pit' ? record.stats.gs : 0) * quality(record, type),
      );
      if (!starter) return;
      push({
        type,
        playerId: starter.playerId,
        playerName: starter.playerName,
        teamKey: starter.teamKey,
        opponentKey: opponent(starter.teamKey),
      });
    };
    for (let count = poisson(random, config.noHitter); count > 0; count -= 1)
      pitcherFeat('noHitter');
    for (let count = poisson(random, config.perfectGame); count > 0; count -= 1)
      pitcherFeat('perfectGame');
    for (let count = poisson(random, config.combinedNoHitter); count > 0; count -= 1) {
      const starter = weightedPick(random, starters, (record) =>
        quality(record, 'combinedNoHitter'),
      );
      if (!starter) continue;
      const bullpen = relievers.filter((record) => record.teamKey === starter.teamKey);
      const used: PlayerSeasonRecord[] = [];
      for (let arms = randomInt(random, 1, 3); arms > 0; arms -= 1) {
        const reliever = weightedPick(
          random,
          bullpen.filter((record) => !used.includes(record)),
          (record) => quality(record, 'combinedNoHitter'),
        );
        if (reliever) used.push(reliever);
      }
      if (!used.length) continue;
      push({
        type: 'combinedNoHitter',
        playerId: starter.playerId,
        playerName: starter.playerName,
        teamKey: starter.teamKey,
        opponentKey: opponent(starter.teamKey),
        pitcherNames: [starter.playerName, ...used.map((record) => record.playerName)],
      });
    }
    for (let count = poisson(random, config.cycle); count > 0; count -= 1) {
      const hitter = weightedPick(
        random,
        hitters,
        (record) =>
          (record.stats.type === 'bat' ? record.stats.pa * (1 + record.stats.t * 0.15) : 0) *
          quality(record, 'cycle'),
      );
      if (!hitter) continue;
      push({
        type: 'cycle',
        playerId: hitter.playerId,
        playerName: hitter.playerName,
        teamKey: hitter.teamKey,
        opponentKey: opponent(hitter.teamKey),
      });
    }
  }
  return numberFeats(occasions, []);
}

export function createFictionalLeagueHistory(
  sourceTeams: Teams,
  options: FictionalLeagueHistoryOptions = {},
): FictionalLeagueHistory {
  const endYear = options.endYear ?? 2025;
  const seasons = options.seasons ?? 20;
  const startYear = endYear - seasons + 1;
  const legendsPerTeam = options.legendsPerTeam ?? 2;
  const random = mulberry32(options.seed ?? endYear);
  const teams = copyTeams(sourceTeams);
  const yearlyStats: YearlyPlayerRecords = {};
  const careerStats: AccumulatedStats = {};
  const retiredPlayers: Player[] = [];
  const entries = Object.entries(teams) as Array<[TeamKey, Team]>;
  const floors = regularFloors(teams);
  const pending: PendingRecord[] = [];

  for (const [teamKey, team] of entries) {
    for (const player of [...team.fielders, ...team.pitchers]) {
      const possibleYears = clamp(player.age - 18, 0, LEAGUE_HISTORY_BALANCE.maximumActiveSeasons);
      const proYears = recordedProYears(
        player,
        possibleYears === 0 ? 0 : clamp(possibleYears - randomInt(random, 0, 3), 1, possibleYears),
      );
      player.proYears = proYears;
      // He was on a roster no later than his first season in the books (the 新人王's limits).
      if (!isForeignPlayer(player))
        player.registeredYear = Math.min(player.registeredYear ?? Infinity, endYear + 1 - proYears);
      const firstYear = endYear - proYears + 1;
      for (let year = Math.max(startYear, firstYear); year <= endYear; year += 1) {
        const age = player.age - (endYear + 1 - year);
        if (age < 18) continue;
        pending.push(
          pendingRecord(player, teamKey, team, year, age, formAtAge(player, age), random),
        );
      }
    }

    const templates = legendTemplates(team);
    for (let index = 0; index < legendsPerTeam && templates.length; index += 1) {
      const template = templates[index % templates.length];
      const { legend, firstYear, finalYear, debutAge } = createLegend(
        template,
        teamKey,
        index,
        endYear,
        seasons,
        random,
      );
      retiredPlayers.push(legend);
      // The legend is the template at his best: today's ratings carried to the peak of the
      // template's development, then along the same curve through the legend's career.
      const peakAge = peakAgeOf(legend);
      const templateShare = Math.max(
        1 / LEAGUE_HISTORY_BALANCE.legends.maximumPeakLift,
        developmentShare(template.age, peakAge),
      );
      for (let year = Math.max(startYear, firstYear); year <= finalYear; year += 1) {
        const age = debutAge + (year - firstYear);
        pending.push(
          pendingRecord(
            legend,
            teamKey,
            team,
            year,
            age,
            developmentShare(age, peakAge) / templateShare,
            random,
          ),
        );
      }
    }
  }

  const slots = assignSlots(pending, floors);
  const clubs = clubTendencies(entries.map(([teamKey]) => teamKey));
  for (const record of pending)
    addRecord(
      yearlyStats,
      careerStats,
      finishedRecord(record, slots.get(record)!, clubs.get(record.teamKey)!),
    );
  withRecordedServiceTime(entries, yearlyStats);

  const championHistory: GeneratedChampionRecord[] = [];
  const teamKeys = entries.map(([teamKey]) => teamKey);
  for (let year = startYear; year <= endYear; year += 1) {
    const champion = teamKeys[randomInt(random, 0, teamKeys.length - 1)];
    // The Japan Series is played by the two leagues' champions: the runner-up comes from the
    // other league (before, from any other club, so two Pacific clubs met in it).
    const otherLeague = teamKeys.filter(
      (teamKey) => CENTRAL.includes(teamKey) !== CENTRAL.includes(champion),
    );
    const rivals = otherLeague.length
      ? otherLeague
      : teamKeys.filter((teamKey) => teamKey !== champion);
    const runnerUp = rivals[randomInt(random, 0, rivals.length - 1)];
    const championTeam = teams[champion];
    championHistory.push({
      year,
      champion,
      runnerUp,
      keyBatters: championTeam.fielders
        .slice()
        .sort((a, b) => calcOVR(b) - calcOVR(a))
        .slice(0, 2)
        .map((player) => player.name),
      keyPitchers: championTeam.pitchers
        .slice()
        .sort((a, b) => calcOVR(b) - calcOVR(a))
        .slice(0, 2)
        .map((player) => player.name),
    });
  }

  // Drawn last, so the seasons, legends and champions above stay as they were.
  const feats = historicalFeats(yearlyStats, startYear, endYear, random);
  return { teams, yearlyStats, retiredPlayers, championHistory, careerStats, feats };
}
