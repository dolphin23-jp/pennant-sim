// What a 作戦方針 setting does to one club over whole seasons: steal and bunt attempts, runs,
// bullpen use and wins, against the same seasons played with the standard rules.
//
//   npx tsx scripts/tactics-probe.ts --team tigers --seasons 5 --seed 20260801 \
//     --config steal=aggressive --output /tmp/tactics-steal-aggressive.json
//
// --config takes `none` (no tactics at all, as CPU clubs play), `standard` (the default
// setting, which must match `none` exactly) or one or more `key=value` pairs joined by commas.
// Every club, the probed one included, has its 一軍 managed by the AI, so only the setting
// differs between runs.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';

import {
  accumulateStatsAll,
  configureRandom,
  DEFAULT_TEAM_TACTICS,
  generateSchedule,
  initSettledTeams,
  manageActiveRosters,
  normalizeTeamTactics,
  simulateGame,
  type AccumulatedStats,
  type GameState,
  type TeamKey,
  type TeamTactics,
} from '../src/engine/index';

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

interface Options {
  team: TeamKey;
  seasons: number;
  seed: number;
  config: string;
  output: string | null;
}

function parseArguments(argv: string[]): Options {
  const options: Options = {
    team: 'tigers',
    seasons: 5,
    seed: 20260801,
    config: 'standard',
    output: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index + 1];
    if (argv[index] === '--team' && value) options.team = value as TeamKey;
    else if (argv[index] === '--seasons' && value) options.seasons = Number(value);
    else if (argv[index] === '--seed' && value) options.seed = Number(value);
    else if (argv[index] === '--config' && value) options.config = value;
    else if (argv[index] === '--output' && value) options.output = value;
    else continue;
    index += 1;
  }
  if (!Number.isSafeInteger(options.seasons) || options.seasons <= 0)
    throw new Error('--seasons must be a positive integer.');
  return options;
}

function tacticsFor(config: string): TeamTactics | null {
  if (config === 'none') return null;
  if (config === 'standard') return { ...DEFAULT_TEAM_TACTICS };
  const pairs = Object.fromEntries(config.split(',').map((pair) => pair.split('=')));
  const tactics = normalizeTeamTactics({ ...DEFAULT_TEAM_TACTICS, ...pairs });
  for (const [key, value] of Object.entries(pairs))
    if (tactics[key as keyof TeamTactics] !== value)
      throw new Error(`Unknown setting ${key}=${value}`);
  return tactics;
}

interface ClubSeason {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  runsScored: number;
  runsAllowed: number;
  /** Runs allowed from the seventh inning on, where a tired starter or bullpen shows. */
  lateRunsAllowed: number;
  stealAttempts: number;
  stolenBases: number;
  caughtStealing: number;
  buntAttempts: number;
  sacrificeBunts: number;
  reliefAppearances: number;
  starterOuts: number;
  completeGames: number;
  saves: number;
  blownSaves: number;
  /** Decisions the setting made: the standard rules would have gone the other way. */
  tacticDecisions: number;
}

const emptySeason = (): ClubSeason => ({
  games: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  runsScored: 0,
  runsAllowed: 0,
  lateRunsAllowed: 0,
  stealAttempts: 0,
  stolenBases: 0,
  caughtStealing: 0,
  buntAttempts: 0,
  sacrificeBunts: 0,
  reliefAppearances: 0,
  starterOuts: 0,
  completeGames: 0,
  saves: 0,
  blownSaves: 0,
  tacticDecisions: 0,
});

function tallyGame(game: GameState, team: TeamKey, season: ClubSeason): void {
  const side = game.teams.home.key === team ? 'home' : 'away';
  const own = side === 'home' ? game.score.home : game.score.away;
  const other = side === 'home' ? game.score.away : game.score.home;
  season.games += 1;
  if (own > other) season.wins += 1;
  else if (own < other) season.losses += 1;
  else season.draws += 1;
  season.runsScored += own;
  season.runsAllowed += other;
  game.innings.forEach((inning, index) => {
    if (index >= 6) season.lateRunsAllowed += side === 'home' ? inning.away : inning.home;
  });
  for (const entry of game.atBatLog) {
    if (entry.bSide !== team) continue;
    if (entry.result === 'SB') season.stolenBases += 1;
    if (entry.result === 'CS') season.caughtStealing += 1;
    if (entry.result === 'SH') season.sacrificeBunts += 1;
  }
  for (const decision of game.managementLog ?? []) {
    if (decision.teamKey !== team) continue;
    if (decision.reason.startsWith('方針：')) season.tacticDecisions += 1;
    if (!decision.attempted) continue;
    if (decision.type === 'steal') season.stealAttempts += 1;
    if (decision.type === 'bunt') season.buntAttempts += 1;
  }
  const outings = (game.appearances ?? []).filter((outing) => outing.side === side);
  season.reliefAppearances += outings.filter((outing) => !outing.isStarter).length;
  season.starterOuts += outings.find((outing) => outing.isStarter)?.outsRecorded ?? 0;
  if (outings.length === 1) season.completeGames += 1;
  const ownIds = new Set(outings.map((outing) => outing.pitcherId));
  if (game.savePitcherId && ownIds.has(game.savePitcherId)) season.saves += 1;
  season.blownSaves += (game.blownSavePitcherIds ?? []).filter((id) => ownIds.has(id)).length;
}

function simulateSeason(options: Options, tactics: TeamTactics | null, seasonIndex: number) {
  const seed = options.seed + seasonIndex;
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1) + seed * 1_000);
  const year = 2026 + seasonIndex;
  const teams = initSettledTeams(year),
    schedule = generateSchedule(year, { rainoutRate: 0, maxRainouts: 0 }),
    rotations = Object.fromEntries(Object.keys(teams).map((key) => [key, 0])) as Record<
      TeamKey,
      number
    >,
    reviews = new Map<TeamKey, string>(),
    season = emptySeason();
  let accumulated: AccumulatedStats = {};
  for (const game of schedule) {
    manageActiveRosters(teams, [game.homeKey, game.awayKey], game.date, reviews);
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
      'regular',
      {
        homeTactics: game.homeKey === options.team ? tactics : null,
        awayTactics: game.awayKey === options.team ? tactics : null,
      },
    );
    accumulated = accumulateStatsAll(result, accumulated);
    if (game.homeKey === options.team || game.awayKey === options.team)
      tallyGame(result, options.team, season);
    rotations[game.homeKey] += 1;
    rotations[game.awayKey] += 1;
  }
  return season;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const standardError = (values: number[]) => {
  if (values.length < 2) return 0;
  const average = mean(values);
  const variance =
    values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance / values.length);
};
const round = (value: number, digits = 3) => Number(value.toFixed(digits));

function summarize(seasons: ClubSeason[]) {
  const per = (metric: (season: ClubSeason) => number) => {
    const values = seasons.map(metric);
    return { mean: round(mean(values)), standardError: round(standardError(values)) };
  };
  const ratio = (top: (season: ClubSeason) => number, bottom: (season: ClubSeason) => number) => {
    const denominator = seasons.reduce((sum, season) => sum + bottom(season), 0);
    return denominator
      ? round(seasons.reduce((sum, season) => sum + top(season), 0) / denominator)
      : 0;
  };
  return {
    wins: per((season) => season.wins),
    winPct: per((season) => season.wins / Math.max(1, season.wins + season.losses)),
    runsScoredPerGame: per((season) => season.runsScored / season.games),
    runsAllowedPerGame: per((season) => season.runsAllowed / season.games),
    lateRunsAllowedPerGame: per((season) => season.lateRunsAllowed / season.games),
    stealAttempts: per((season) => season.stealAttempts),
    stolenBases: per((season) => season.stolenBases),
    caughtStealing: per((season) => season.caughtStealing),
    stealSuccessRate: ratio(
      (season) => season.stolenBases,
      (season) => season.stolenBases + season.caughtStealing,
    ),
    buntAttempts: per((season) => season.buntAttempts),
    sacrificeBunts: per((season) => season.sacrificeBunts),
    reliefAppearancesPerGame: per((season) => season.reliefAppearances / season.games),
    starterInningsPerStart: per((season) => season.starterOuts / 3 / season.games),
    completeGames: per((season) => season.completeGames),
    saves: per((season) => season.saves),
    blownSaves: per((season) => season.blownSaves),
    tacticDecisions: per((season) => season.tacticDecisions),
  };
}

async function main(): Promise<void> {
  const options = parseArguments(process.argv.slice(2));
  const tactics = tacticsFor(options.config);
  const seasons: ClubSeason[] = [];
  for (let index = 0; index < options.seasons; index += 1) {
    seasons.push(simulateSeason(options, tactics, index));
    const last = seasons.at(-1)!;
    console.log(
      `${options.config} season ${index + 1}/${options.seasons}: ${last.wins}-${last.losses}-${last.draws}, ` +
        `R ${last.runsScored}/${last.runsAllowed}, SB ${last.stolenBases}-${last.caughtStealing}, ` +
        `SH ${last.sacrificeBunts}, relief ${last.reliefAppearances}, CG ${last.completeGames}`,
    );
  }
  const report = {
    team: options.team,
    config: options.config,
    tactics,
    seed: options.seed,
    seasons,
    summary: summarize(seasons),
  };
  if (options.output) {
    const output = resolve(options.output);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Wrote ${output}`);
  } else console.log(JSON.stringify(report.summary, null, 2));
}

void main();
