import { mkdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  accumulateStatsAll,
  emptyFarmLedger,
  manageActiveRosters,
  playFarmDay,
  calcOVR,
  configureRandom,
  generateSchedule,
  initSettledTeams,
  qualifiesForRate,
  simulateGame,
  type AccumulatedStats,
  type BatterStats,
  type GameState,
  type Player,
  type PlayerParams,
  type PlayerStats,
  type TeamKey,
  type Teams,
} from '../src/engine/index';
import { evaluateNpbScoringTargets, NPB_SCORING_TARGETS } from './npb-targets.mjs';
import { babip, eraUnderTwoCount, lineBabip } from './season-metrics';
const DEFAULT_SEASONS = 100,
  DEFAULT_SEED = 20260723,
  DEFAULT_OUTPUT = 'baseline/new-season-stats.json';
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
function parseArguments(argv: string[]): { seasons: number; seed: number; output: string } {
  const options = { seasons: DEFAULT_SEASONS, seed: DEFAULT_SEED, output: DEFAULT_OUTPUT };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index],
      nextValue = argv[index + 1];
    if (argument === '--seasons' || argument === '-n') {
      if (!nextValue) throw new Error(`${argument} requires a value.`);
      options.seasons = parsePositiveInteger(nextValue, argument);
      index += 1;
    } else if (argument === '--seed') {
      if (!nextValue) throw new Error(`${argument} requires a value.`);
      options.seed = parsePositiveInteger(nextValue, argument);
      index += 1;
    } else if (argument === '--output' || argument === '-o') {
      if (!nextValue) throw new Error(`${argument} requires a value.`);
      options.output = nextValue;
      index += 1;
    } else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}
function sumStats(lines: PlayerStats[], key: string): number {
  return lines.reduce((total, line) => {
    const value = (line as unknown as Record<string, unknown>)[key];
    return total + (typeof value === 'number' ? value : 0);
  }, 0);
}
const safeRatio = (numerator: number, denominator: number): number =>
  denominator > 0 ? numerator / denominator : 0;
function populationStandardDeviation(values: number[]): number {
  if (!values.length) return 0;
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  return Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length);
}
function percentile(values: number[], fraction: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((first, second) => first - second),
    index = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index] as number;
}
function playerPotentialGaps(player: Player): number[] {
  const parameters: Array<keyof PlayerParams> = player.isP
    ? ['vel', 'ctrl', 'stam', 'nobi', 'fld']
    : [
        'cf',
        'cb',
        'pw',
        'dc',
        'sp',
        'df',
        'arm',
        'stam',
        ...(player.pos === '捕手' ? (['ld'] as Array<keyof PlayerParams>) : []),
      ];
  return parameters.map((parameter) =>
    Math.max(
      0,
      Number(player.pot?.[parameter] ?? player.p?.[parameter] ?? 50) -
        Number(player.p?.[parameter] ?? 50),
    ),
  );
}
function potentialMetrics(players: Player[]) {
  const maximumGaps = players.map((player) => Math.max(...playerPotentialGaps(player))),
    averageGaps = players.map((player) => {
      const gaps = playerPotentialGaps(player);
      return gaps.reduce((total, gap) => total + gap, 0) / gaps.length;
    });
  return {
    latentFactorMaximumRate: safeRatio(
      maximumGaps.filter((gap) => gap >= 20).length,
      maximumGaps.length,
    ),
    potentialGap40PlusRate: safeRatio(
      maximumGaps.filter((gap) => gap >= 40).length,
      maximumGaps.length,
    ),
    meanMaximumPotentialGap:
      maximumGaps.reduce((total, gap) => total + gap, 0) / maximumGaps.length,
    meanAveragePotentialGap:
      averageGaps.reduce((total, gap) => total + gap, 0) / averageGaps.length,
    elitePotentialRate: safeRatio(
      players.filter((player) => player.potentialClass === 'elite').length,
      players.length,
    ),
  };
}
function rosterMetrics(teams: Teams) {
  const batters = Object.values(teams).flatMap((team) => team.fielders),
    pitchers = Object.values(teams).flatMap((team) => team.pitchers),
    allPlayers = [...batters, ...pitchers],
    batterOvrs = batters.map((player) => calcOVR(player, player.pos)),
    pitcherOvrs = pitchers.map((player) => calcOVR(player)),
    teamOvr85Counts = Object.values(teams).map(
      (team) =>
        team.fielders.filter((player) => calcOVR(player, player.pos) >= 85).length +
        team.pitchers.filter((player) => calcOVR(player) >= 85).length,
    );
  return {
    batterOvrStandardDeviation: populationStandardDeviation(batterOvrs),
    pitcherOvrStandardDeviation: populationStandardDeviation(pitcherOvrs),
    batterOvrTop1Percent: percentile(batterOvrs, 0.99),
    batterOvrTop5Percent: percentile(batterOvrs, 0.95),
    pitcherOvrTop1Percent: percentile(pitcherOvrs, 0.99),
    pitcherOvrTop5Percent: percentile(pitcherOvrs, 0.95),
    batterOvr85PlusCount: batterOvrs.filter((overall) => overall >= 85).length,
    pitcherOvr85PlusCount: pitcherOvrs.filter((overall) => overall >= 85).length,
    averageTeamOvr85PlusCount:
      teamOvr85Counts.reduce((total, count) => total + count, 0) / teamOvr85Counts.length,
    minimumTeamOvr85PlusCount: Math.min(...teamOvr85Counts),
    ...potentialMetrics(allPlayers),
  };
}
const HIT_RESULTS: ReadonlySet<string> = new Set(['1B', '2B', '3B', 'HR']);
/** What the season's stat lines do not keep about starters, tallied game by game. */
interface StarterTally {
  /** NPB's 完投: the starter was the only pitcher his club used (an eight-inning complete
   * game lost on the road included). */
  completeGames: number;
  completeGamesByPitcher: Map<string, number>;
  /** Nine innings or more by one pitcher without a hit or a run. */
  noHitters: number;
  /** Starters lifted after eight innings or more without allowing a hit. */
  noHitStartersLifted: number;
}
function emptyStarterTally(): StarterTally {
  return {
    completeGames: 0,
    completeGamesByPitcher: new Map(),
    noHitters: 0,
    noHitStartersLifted: 0,
  };
}
function tallyStarters(game: GameState, tally: StarterTally): void {
  for (const side of ['home', 'away'] as const) {
    const outings = (game.appearances ?? []).filter((outing) => outing.side === side),
      starter = outings.find((outing) => outing.isStarter);
    if (!starter) continue;
    const hitless = !game.atBatLog.some(
        (entry) => entry.pitcherId === starter.pitcherId && HIT_RESULTS.has(entry.result),
      ),
      runsAllowed = side === 'home' ? game.score.away : game.score.home;
    if (outings.length === 1) {
      tally.completeGames += 1;
      tally.completeGamesByPitcher.set(
        starter.pitcherId,
        (tally.completeGamesByPitcher.get(starter.pitcherId) ?? 0) + 1,
      );
      if (hitless && runsAllowed === 0 && starter.outsRecorded >= 27) tally.noHitters += 1;
    } else if (hitless && starter.outsRecorded >= 24) tally.noHitStartersLifted += 1;
  }
}
function finalizeSeason(accumulatedStats: AccumulatedStats, games: number, starters: StarterTally) {
  const lines = Object.values(accumulatedStats),
    batting = lines.filter((line) => line.type === 'bat'),
    pitching = lines.filter((line) => line.type === 'pit'),
    atBats = sumStats(batting, 'ab'),
    hits = sumStats(batting, 'h'),
    homeRuns = sumStats(batting, 'hr'),
    stolenBases = sumStats(batting, 'sb'),
    caughtStealing = sumStats(batting, 'cs'),
    walks = sumStats(batting, 'bb'),
    plateAppearances = sumStats(batting, 'pa'),
    earnedRuns = sumStats(pitching, 'er'),
    pitchingOuts = sumStats(pitching, 'ip3'),
    homeRunLeader = Math.max(0, ...batting.map((line) => line.hr)),
    runsBattedInLeader = Math.max(0, ...batting.map((line) => line.rbi)),
    stolenBaseLeader = Math.max(0, ...batting.map((line) => line.sb)),
    hitsLeader = Math.max(0, ...batting.map((line) => line.h)),
    savesLeader = Math.max(0, ...pitching.map((line) => line.sv)),
    // Errors sit on whichever line the fielder has: a pitcher's own misplays are on his
    // pitching line (PitcherStats.e), everyone else's on a batting line.
    errors = sumStats(lines, 'e'),
    reliefAppearances = pitching.map((line) => line.g - line.gs),
    runsAllowed = sumStats(pitching, 'r'),
    // Rate titles are only open to players who reached the qualifying thresholds, so the
    // distribution of .300 hitters and sub-2.00 ERAs must be measured the same way.
    teamGames = games / 6,
    qualifiedBatters = batting.filter((line) => qualifiesForRate(line, teamGames)),
    qualifiedPitchers = pitching.filter((line) => qualifiesForRate(line, teamGames)),
    // Pooled over the qualified group (not a mean of their ERAs), to set against league ERA.
    qualifiedEra = safeRatio(
      sumStats(qualifiedPitchers, 'er') * 27,
      sumStats(qualifiedPitchers, 'ip3'),
    ),
    era = safeRatio(earnedRuns * 27, pitchingOuts),
    battingAverageOf = (line: BatterStats) => safeRatio(line.h, line.ab);
  return {
    games,
    battingAverage: safeRatio(hits, atBats),
    babip: babip(batting),
    era,
    homeRuns,
    doublesPerTeam: sumStats(batting, 'd') / 12,
    triplesPerTeam: sumStats(batting, 't') / 12,
    hitByPitchPerTeam: sumStats(batting, 'hbp') / 12,
    hitsLeader,
    hits200PlusCount: batting.filter((line) => line.h >= 200).length,
    battingAverageLeader: Math.max(0, ...qualifiedBatters.map(battingAverageOf)),
    qualifiedBabipLeader: Math.max(0, ...qualifiedBatters.map(lineBabip)),
    homeRunLeader,
    homeRuns30Plus: batting.filter((line) => line.hr >= 30).length,
    homeRuns40Plus: batting.filter((line) => line.hr >= 40).length,
    homeRuns50Plus: batting.filter((line) => line.hr >= 50).length,
    homeRuns60Plus: batting.filter((line) => line.hr >= 60).length,
    runsBattedInLeader,
    runsBattedIn100Plus: batting.filter((line) => line.rbi >= 100).length,
    runsBattedIn120Plus: batting.filter((line) => line.rbi >= 120).length,
    stolenBaseSuccessRate: safeRatio(stolenBases, stolenBases + caughtStealing),
    stolenBaseAttemptsPerTeamGame: safeRatio(stolenBases + caughtStealing, games * 2),
    stolenBaseLeader,
    stolenBase20PlusCount: batting.filter((line) => line.sb >= 20).length,
    sacrificeBuntsPerTeam: sumStats(batting, 'bnt') / 12,
    sacrificeFliesPerTeam: sumStats(batting, 'sf') / 12,
    groundIntoDoublePlaysPerTeam: sumStats(batting, 'gdp') / 12,
    runsPerTeam: runsAllowed / 12,
    walkRate: safeRatio(walks, plateAppearances),
    battingAverage300PlusCount: qualifiedBatters.filter((line) => line.h / line.ab >= 0.3).length,
    era200MinusCount: eraUnderTwoCount(qualifiedPitchers),
    qualifiedPitcherCount: qualifiedPitchers.length,
    qualifiedEraGap: qualifiedPitchers.length ? era - qualifiedEra : 0,
    savesLeader,
    holdsLeader: Math.max(0, ...pitching.map((line) => line.hld)),
    holdsPerTeam: sumStats(pitching, 'hld') / 12,
    completeGames: starters.completeGames,
    completeGamesLeader: Math.max(0, ...starters.completeGamesByPitcher.values()),
    noHitters: starters.noHitters,
    noHitStartersLiftedAfter8: starters.noHitStartersLifted,
    // Bullpen workload tails: the busiest reliever and how many arms pass 60 relief outings.
    reliefAppearanceLeader: Math.max(0, ...reliefAppearances),
    relief60PlusCount: reliefAppearances.filter((count) => count >= 60).length,
    errorsPerTeam: errors / 12,
    unearnedRunShare: safeRatio(runsAllowed - earnedRuns, runsAllowed),
  };
}
function summarize(values: number[]) {
  const mean = values.reduce((total, value) => total + value, 0) / values.length,
    variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length;
  return { mean, standardDeviation: Math.sqrt(variance) };
}
const roundSummary = (summary: { mean: number; standardDeviation: number }, digits: number) => ({
  mean: Number(summary.mean.toFixed(digits)),
  standardDeviation: Number(summary.standardDeviation.toFixed(digits)),
});
async function simulateSeason(seasonIndex: number, baseSeed: number) {
  const seed = baseSeed + seasonIndex;
  configureRandom(mulberry32(seed), () => Date.UTC(2024, 0, 1) + seed * 1_000);
  // The league the player actually watches: rosters after the draft/growth/retirement
  // cycle has settled, not the lower-rated generated opening rosters.
  const teams = initSettledTeams(2024 + seasonIndex),
    schedule = generateSchedule(2024 + seasonIndex, { rainoutRate: 0, maxRainouts: 0 }),
    rotations = Object.fromEntries(Object.keys(teams).map((teamKey) => [teamKey, 0])) as Record<
      TeamKey,
      number
    >;
  let accumulatedStats: AccumulatedStats = {};
  const rosterReviews = new Map<TeamKey, string>(),
    starters = emptyStarterTally(),
    farm = emptyFarmLedger();
  for (const game of schedule) {
    // The day's farm games, as the game plays them before the first game of each day.
    if (farm.through !== game.date)
      playFarmDay(
        teams,
        schedule.filter((entry) => entry.date === game.date),
        farm,
        game.date,
        `baseline:${seed}`,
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
      // Feed the running league totals so in-season mastery ramps here exactly as it
      // does in a played season; passing {} froze every player at opening mastery and
      // made the baseline measure a different engine than the game actually runs.
      accumulatedStats,
      null,
      null,
      game.date,
    );
    accumulatedStats = accumulateStatsAll(result, accumulatedStats);
    tallyStarters(result, starters);
    rotations[game.homeKey] += 1;
    rotations[game.awayKey] += 1;
  }
  return {
    ...finalizeSeason(accumulatedStats, schedule.length, starters),
    ...rosterMetrics(teams),
  };
}
type SimulatedSeasonResult = Awaited<ReturnType<typeof simulateSeason>>;
interface WorkerRange {
  start: number;
  end: number;
  seed: number;
}
async function main(): Promise<void> {
  if (!isMainThread) {
    const { start, end, seed } = workerData as WorkerRange;
    const chunk: SimulatedSeasonResult[] = [];
    for (let seasonIndex = start; seasonIndex < end; seasonIndex += 1) {
      chunk.push(await simulateSeason(seasonIndex, seed));
    }
    parentPort!.postMessage(chunk);
    return;
  }
  const options = parseArguments(process.argv.slice(2));
  const workerCount = Math.min(options.seasons, Math.max(1, availableParallelism()));
  let seasonStats: SimulatedSeasonResult[];
  if (workerCount <= 1) {
    seasonStats = [];
    for (let seasonIndex = 0; seasonIndex < options.seasons; seasonIndex += 1) {
      const stats = await simulateSeason(seasonIndex, options.seed);
      seasonStats.push(stats);
      console.log(
        `Season ${seasonIndex + 1}/${options.seasons}: AVG ${stats.battingAverage.toFixed(3)}, ` +
          `ERA ${stats.era.toFixed(2)}, HR ${stats.homeRuns} (leader ${stats.homeRunLeader}), ` +
          `RBI leader ${stats.runsBattedInLeader}`,
      );
    }
  } else {
    const chunks = Array.from({ length: workerCount }, (_, idx) => {
      const start = Math.floor((idx * options.seasons) / workerCount);
      const end = Math.floor(((idx + 1) * options.seasons) / workerCount);
      return new Promise<SimulatedSeasonResult[]>((resolveChunk, rejectChunk) => {
        const worker = new Worker(new URL(import.meta.url), {
          execArgv: process.execArgv,
          workerData: { start, end, seed: options.seed } satisfies WorkerRange,
        });
        worker.on('message', resolveChunk);
        worker.on('error', rejectChunk);
        worker.on('exit', (code) => {
          if (code !== 0) rejectChunk(new Error(`Balance worker exited with code ${code}`));
        });
      });
    });
    const parts = await Promise.all(chunks);
    seasonStats = parts.flat();
    seasonStats.forEach((stats, seasonIndex) => {
      console.log(
        `Season ${seasonIndex + 1}/${options.seasons}: AVG ${stats.battingAverage.toFixed(3)}, ` +
          `ERA ${stats.era.toFixed(2)}, HR ${stats.homeRuns} (leader ${stats.homeRunLeader}), ` +
          `RBI leader ${stats.runsBattedInLeader}`,
      );
    });
  }
  const summary = {
      battingAverage: roundSummary(summarize(seasonStats.map((stats) => stats.battingAverage)), 6),
      era: roundSummary(summarize(seasonStats.map((stats) => stats.era)), 6),
      homeRuns: roundSummary(summarize(seasonStats.map((stats) => stats.homeRuns)), 3),
      homeRunLeader: roundSummary(summarize(seasonStats.map((stats) => stats.homeRunLeader)), 3),
      homeRuns30Plus: roundSummary(summarize(seasonStats.map((stats) => stats.homeRuns30Plus)), 3),
      battingAverage300PlusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.battingAverage300PlusCount)),
        3,
      ),
      era200MinusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.era200MinusCount)),
        3,
      ),
      errorsPerTeam: roundSummary(summarize(seasonStats.map((stats) => stats.errorsPerTeam)), 3),
      unearnedRunShare: roundSummary(
        summarize(seasonStats.map((stats) => stats.unearnedRunShare)),
        6,
      ),
      homeRuns40Plus: roundSummary(summarize(seasonStats.map((stats) => stats.homeRuns40Plus)), 3),
      homeRuns50Plus: roundSummary(summarize(seasonStats.map((stats) => stats.homeRuns50Plus)), 3),
      homeRuns60Plus: roundSummary(summarize(seasonStats.map((stats) => stats.homeRuns60Plus)), 3),
      runsBattedInLeader: roundSummary(
        summarize(seasonStats.map((stats) => stats.runsBattedInLeader)),
        3,
      ),
      runsBattedIn100Plus: roundSummary(
        summarize(seasonStats.map((stats) => stats.runsBattedIn100Plus)),
        3,
      ),
      runsBattedIn120Plus: roundSummary(
        summarize(seasonStats.map((stats) => stats.runsBattedIn120Plus)),
        3,
      ),
      stolenBaseSuccessRate: roundSummary(
        summarize(seasonStats.map((stats) => stats.stolenBaseSuccessRate)),
        6,
      ),
      stolenBaseAttemptsPerTeamGame: roundSummary(
        summarize(seasonStats.map((stats) => stats.stolenBaseAttemptsPerTeamGame)),
        6,
      ),
      stolenBaseLeader: roundSummary(
        summarize(seasonStats.map((stats) => stats.stolenBaseLeader)),
        3,
      ),
      stolenBase20PlusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.stolenBase20PlusCount)),
        3,
      ),
      sacrificeBuntsPerTeam: roundSummary(
        summarize(seasonStats.map((stats) => stats.sacrificeBuntsPerTeam)),
        3,
      ),
      sacrificeFliesPerTeam: roundSummary(
        summarize(seasonStats.map((stats) => stats.sacrificeFliesPerTeam)),
        3,
      ),
      groundIntoDoublePlaysPerTeam: roundSummary(
        summarize(seasonStats.map((stats) => stats.groundIntoDoublePlaysPerTeam)),
        3,
      ),
      runsPerTeam: roundSummary(summarize(seasonStats.map((stats) => stats.runsPerTeam)), 3),
      walkRate: roundSummary(summarize(seasonStats.map((stats) => stats.walkRate)), 6),
      babip: roundSummary(summarize(seasonStats.map((stats) => stats.babip)), 6),
      doublesPerTeam: roundSummary(summarize(seasonStats.map((stats) => stats.doublesPerTeam)), 3),
      triplesPerTeam: roundSummary(summarize(seasonStats.map((stats) => stats.triplesPerTeam)), 3),
      hitByPitchPerTeam: roundSummary(
        summarize(seasonStats.map((stats) => stats.hitByPitchPerTeam)),
        3,
      ),
      hitsLeader: roundSummary(summarize(seasonStats.map((stats) => stats.hitsLeader)), 3),
      hits200PlusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.hits200PlusCount)),
        3,
      ),
      battingAverageLeader: roundSummary(
        summarize(seasonStats.map((stats) => stats.battingAverageLeader)),
        6,
      ),
      qualifiedBabipLeader: roundSummary(
        summarize(seasonStats.map((stats) => stats.qualifiedBabipLeader)),
        6,
      ),
      qualifiedPitcherCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.qualifiedPitcherCount)),
        3,
      ),
      qualifiedEraGap: roundSummary(
        summarize(seasonStats.map((stats) => stats.qualifiedEraGap)),
        6,
      ),
      savesLeader: roundSummary(summarize(seasonStats.map((stats) => stats.savesLeader)), 3),
      holdsLeader: roundSummary(summarize(seasonStats.map((stats) => stats.holdsLeader)), 3),
      holdsPerTeam: roundSummary(summarize(seasonStats.map((stats) => stats.holdsPerTeam)), 3),
      completeGames: roundSummary(summarize(seasonStats.map((stats) => stats.completeGames)), 3),
      completeGamesLeader: roundSummary(
        summarize(seasonStats.map((stats) => stats.completeGamesLeader)),
        3,
      ),
      noHitters: roundSummary(summarize(seasonStats.map((stats) => stats.noHitters)), 3),
      noHitStartersLiftedAfter8: roundSummary(
        summarize(seasonStats.map((stats) => stats.noHitStartersLiftedAfter8)),
        3,
      ),
      reliefAppearanceLeader: roundSummary(
        summarize(seasonStats.map((stats) => stats.reliefAppearanceLeader)),
        3,
      ),
      relief60PlusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.relief60PlusCount)),
        3,
      ),
      batterOvrStandardDeviation: roundSummary(
        summarize(seasonStats.map((stats) => stats.batterOvrStandardDeviation)),
        6,
      ),
      pitcherOvrStandardDeviation: roundSummary(
        summarize(seasonStats.map((stats) => stats.pitcherOvrStandardDeviation)),
        6,
      ),
      batterOvrTop1Percent: roundSummary(
        summarize(seasonStats.map((stats) => stats.batterOvrTop1Percent)),
        3,
      ),
      batterOvrTop5Percent: roundSummary(
        summarize(seasonStats.map((stats) => stats.batterOvrTop5Percent)),
        3,
      ),
      pitcherOvrTop1Percent: roundSummary(
        summarize(seasonStats.map((stats) => stats.pitcherOvrTop1Percent)),
        3,
      ),
      pitcherOvrTop5Percent: roundSummary(
        summarize(seasonStats.map((stats) => stats.pitcherOvrTop5Percent)),
        3,
      ),
      batterOvr85PlusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.batterOvr85PlusCount)),
        3,
      ),
      pitcherOvr85PlusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.pitcherOvr85PlusCount)),
        3,
      ),
      averageTeamOvr85PlusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.averageTeamOvr85PlusCount)),
        3,
      ),
      minimumTeamOvr85PlusCount: roundSummary(
        summarize(seasonStats.map((stats) => stats.minimumTeamOvr85PlusCount)),
        3,
      ),
      latentFactorMaximumRate: roundSummary(
        summarize(seasonStats.map((stats) => stats.latentFactorMaximumRate)),
        6,
      ),
      potentialGap40PlusRate: roundSummary(
        summarize(seasonStats.map((stats) => stats.potentialGap40PlusRate)),
        6,
      ),
      meanMaximumPotentialGap: roundSummary(
        summarize(seasonStats.map((stats) => stats.meanMaximumPotentialGap)),
        6,
      ),
      meanAveragePotentialGap: roundSummary(
        summarize(seasonStats.map((stats) => stats.meanAveragePotentialGap)),
        6,
      ),
      elitePotentialRate: roundSummary(
        summarize(seasonStats.map((stats) => stats.elitePotentialRate)),
        6,
      ),
    },
    targetEvaluation = evaluateNpbScoringTargets(summary),
    // Mean and spread hide how far a single record season reaches; the leader tails are
    // reported separately so they inform tuning without joining the 2% baseline gate.
    leaderDistribution = Object.fromEntries(
      (
        [
          ['homeRunLeader', 0],
          ['runsBattedInLeader', 0],
          ['hitsLeader', 0],
          ['battingAverageLeader', 4],
          ['qualifiedBabipLeader', 4],
          ['stolenBaseLeader', 0],
          ['savesLeader', 0],
          ['holdsLeader', 0],
          ['completeGamesLeader', 0],
          ['reliefAppearanceLeader', 0],
        ] as const
      ).map(([metric, digits]) => {
        const values = seasonStats.map((stats) => stats[metric]);
        return [
          metric,
          {
            median: Number(percentile(values, 0.5).toFixed(digits)),
            p90: Number(percentile(values, 0.9).toFixed(digits)),
            maximum: Number(Math.max(...values).toFixed(digits)),
          },
        ];
      }),
    ),
    output = {
      schemaVersion: 9,
      source: 'src/engine',
      seasons: options.seasons,
      seed: options.seed,
      targets: NPB_SCORING_TARGETS,
      targetEvaluation,
      summary,
      leaderDistribution,
    };
  const outputPath = resolve(options.output);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Baseline summary: ${JSON.stringify(output.summary)}`);
  console.log(`NPB target evaluation: ${JSON.stringify(targetEvaluation)}`);
  console.log(`Wrote ${options.seasons}-season new-engine baseline to ${outputPath}`);
  if (!targetEvaluation.passed) {
    console.error(
      'Initial engine scoring environment is outside the configured NPB target ranges.',
    );
    process.exitCode = 1;
  }
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
