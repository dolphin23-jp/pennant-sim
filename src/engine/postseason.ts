import { CENTRAL, PACIFIC } from '../data';
import type { NarrativeEvent } from '../narrative/types';
import { buildGameBoxScore, type GameBoxScore } from './boxScore';
import { simulateGame } from './game';
import { narrativeEventsFromPostGame } from './narrativeEvents';
import type { PitcherPlanInput } from './pitcherPlan';
import { buildPlayLog, type GamePlayLog } from './playLog';
import { addDays, postseasonSeriesDates } from './season';
import type { ManagerFrequency } from './managerMode';
import type { TeamTactics } from './tactics';
import type {
  AccumulatedStats,
  ManagerChoice,
  Player,
  ScheduleGame,
  StandingRecord,
  TeamKey,
  Teams,
} from './types';

export interface SeriesGame {
  /** Stable id, so the box score can be stored and opened like a regular-season game. */
  id: string;
  game: number;
  date: string;
  home: TeamKey;
  away: TeamKey;
  homeScore: number;
  awayScore: number;
  winner: TeamKey | null;
  box: GameBoxScore;
}

export interface SeriesResult {
  narrativeEvents: NarrativeEvent[];
  first: TeamKey;
  second: TeamKey;
  firstWins: number;
  secondWins: number;
  winner: TeamKey;
  games: SeriesGame[];
}

export interface PostseasonResults {
  centralFirst: SeriesResult;
  centralFinal: SeriesResult;
  pacificFirst: SeriesResult;
  pacificFinal: SeriesResult;
  japanSeries: SeriesResult;
}

export type PostseasonSeriesId = keyof PostseasonResults;

/** Every series in the order its games are simulated on a shared day: the Central League
 * before the Pacific, the Climax Series before the Japan Series. */
export const POSTSEASON_SERIES_ORDER: readonly PostseasonSeriesId[] = [
  'centralFirst',
  'pacificFirst',
  'centralFinal',
  'pacificFinal',
  'japanSeries',
];

/**
 * A series as far as it has been played, so October can be played one game at a time. A
 * finished series is a SeriesResult; until then `winner` is null.
 */
export interface PostseasonSeries extends Omit<SeriesResult, 'winner'> {
  id: PostseasonSeriesId;
  bestOf: number;
  /** The Final Stage leader's one-win advantage, already counted in firstWins. */
  advantage: number;
  /** The first game's date; game ids are built from it. */
  startDate: string;
  /** False while games remain. */
  finished: boolean;
  winner: TeamKey | null;
}

/** The postseason being played: the seeds and every series opened so far. */
export interface PostseasonState {
  year: number;
  /** Each league's top three at the end of the regular season, in order. */
  central: [TeamKey, TeamKey, TeamKey];
  pacific: [TeamKey, TeamKey, TeamKey];
  /** A series opens once both of its clubs are known (the Final Stage and the Japan
   * Series wait for the rounds before them in both leagues). */
  series: Partial<Record<PostseasonSeriesId, PostseasonSeries>>;
}

// Rest/travel gaps between postseason rounds, matching the real Climax
// Series/Japan Series calendar rather than everything resolving on one day.
const REGULAR_SEASON_TO_FIRST_STAGE_GAP = 6;
const FIRST_STAGE_TO_FINAL_STAGE_GAP = 4;
const FINAL_STAGE_TO_JAPAN_SERIES_GAP = 5;
/** Ties can stretch a series past its length; this many extra games is the hard stop. */
const EXTRA_GAME_LIMIT = 8;

/**
 * The Japan Series calendar: games 1-2 at one park, a travel day, games 3-5 at the other,
 * another travel day, then games 6-7 (and any eighth game) back at the first.
 */
export function japanSeriesDates(startDate: string, gameCount: number): string[] {
  return Array.from({ length: gameCount }, (_, index) =>
    addDays(startDate, index + (index >= 2 ? 1 : 0) + (index >= 5 ? 1 : 0)),
  );
}

/**
 * Who hosts a game. Every Climax Series game is at the higher seed's park (`first`). The
 * Japan Series goes 2-3-2: the leagues take turns opening at home, the Central League
 * champion (`first`) in even years and the Pacific's in odd years, as NPB alternates.
 */
export function postseasonHomeTeam(
  series: Pick<PostseasonSeries, 'id' | 'first' | 'second'>,
  gameNumber: number,
  year: number,
): TeamKey {
  if (series.id !== 'japanSeries') return series.first;
  const opener = year % 2 === 0 ? series.first : series.second;
  const other = opener === series.first ? series.second : series.first;
  return gameNumber >= 3 && gameNumber <= 5 ? other : opener;
}

/** The date of a series' game by index (0 = game 1). */
export function postseasonGameDate(
  series: Pick<PostseasonSeries, 'id' | 'startDate'>,
  index: number,
): string {
  const dates =
    series.id === 'japanSeries'
      ? japanSeriesDates(series.startDate, index + 1)
      : postseasonSeriesDates(series.startDate, index + 1);
  return dates[index] as string;
}

function openSeries(
  id: PostseasonSeriesId,
  first: TeamKey,
  second: TeamKey,
  bestOf: number,
  startDate: string,
  advantage = 0,
): PostseasonSeries {
  return {
    id,
    first,
    second,
    bestOf,
    advantage,
    startDate,
    firstWins: advantage,
    secondWins: 0,
    winner: null,
    finished: false,
    games: [],
    narrativeEvents: [],
  };
}

const lastGameDate = (series: PostseasonSeries | undefined, fallback: string): string =>
  series?.games.at(-1)?.date ?? fallback;

/** The bracket at the end of the regular season: both First Stages open, nothing played. */
export function createPostseason(input: {
  standings: Record<TeamKey, StandingRecord>;
  schedule: ScheduleGame[];
  year: number;
}): PostseasonState {
  const { standings, schedule, year } = input;
  const ranking = (keys: readonly TeamKey[]) => {
    const [first, second, third] = [...keys].sort(
      (a, b) => (standings[a].rank ?? 99) - (standings[b].rank ?? 99),
    );
    return [first!, second!, third!] as [TeamKey, TeamKey, TeamKey];
  };
  const central = ranking(CENTRAL);
  const pacific = ranking(PACIFIC);
  const regularSeasonEnd = schedule.reduce(
    (latest, scheduled) => (scheduled.date > latest ? scheduled.date : latest),
    schedule[0]?.date ?? `${year}-10-01`,
  );
  const firstStageStart = addDays(regularSeasonEnd, REGULAR_SEASON_TO_FIRST_STAGE_GAP);
  return {
    year,
    central,
    pacific,
    series: {
      centralFirst: openSeries('centralFirst', central[1], central[2], 3, firstStageStart),
      pacificFirst: openSeries('pacificFirst', pacific[1], pacific[2], 3, firstStageStart),
    },
  };
}

/** Open the next round once the rounds before it are decided in both leagues. */
function openNextRound(state: PostseasonState): PostseasonState {
  const { centralFirst, pacificFirst, centralFinal, pacificFinal, japanSeries } = state.series;
  if (!centralFinal && !pacificFinal && centralFirst?.finished && pacificFirst?.finished) {
    // Both leagues' Final Stage opens on the same shared date, so it waits for whichever
    // First Stage ran longer (a tie can stretch a "best of 3" out).
    const end = [lastGameDate(centralFirst, ''), lastGameDate(pacificFirst, '')].sort().at(-1)!;
    const start = addDays(end || centralFirst.startDate, FIRST_STAGE_TO_FINAL_STAGE_GAP);
    return openNextRound({
      ...state,
      series: {
        ...state.series,
        centralFinal: openSeries(
          'centralFinal',
          state.central[0],
          centralFirst.winner!,
          7,
          start,
          1,
        ),
        pacificFinal: openSeries(
          'pacificFinal',
          state.pacific[0],
          pacificFirst.winner!,
          7,
          start,
          1,
        ),
      },
    });
  }
  if (!japanSeries && centralFinal?.finished && pacificFinal?.finished) {
    const end = [lastGameDate(centralFinal, ''), lastGameDate(pacificFinal, '')].sort().at(-1)!;
    const start = addDays(end || centralFinal.startDate, FINAL_STAGE_TO_JAPAN_SERIES_GAP);
    return {
      ...state,
      series: {
        ...state.series,
        japanSeries: openSeries(
          'japanSeries',
          centralFinal.winner!,
          pacificFinal.winner!,
          7,
          start,
        ),
      },
    };
  }
  return state;
}

/** Every series' wins, winner and finished flag, recomputed from its games. */
export function settleSeries(series: PostseasonSeries): PostseasonSeries {
  const target = Math.ceil(series.bestOf / 2);
  const firstWins =
    series.advantage + series.games.filter((game) => game.winner === series.first).length;
  const secondWins = series.games.filter((game) => game.winner === series.second).length;
  const finished =
    firstWins >= target ||
    secondWins >= target ||
    series.games.length >= series.bestOf + EXTRA_GAME_LIMIT;
  return {
    ...series,
    firstWins,
    secondWins,
    finished,
    // On a level series (ties) the higher seed goes through.
    winner: finished ? (firstWins >= secondWins ? series.first : series.second) : null,
  };
}

export function isPostseasonComplete(state: PostseasonState): boolean {
  return Boolean(state.series.japanSeries?.finished);
}

/** The next day with a postseason game, or null once the Japan Series is decided. */
export function nextPostseasonDate(state: PostseasonState): string | null {
  const dates = POSTSEASON_SERIES_ORDER.map((id) => state.series[id])
    .filter((series): series is PostseasonSeries => Boolean(series && !series.finished))
    .map((series) => postseasonGameDate(series, series.games.length))
    .sort();
  return dates[0] ?? null;
}

/** One club's lineup and staff plan for its postseason games (the user's saved ones). */
export interface PostseasonManager {
  team: TeamKey;
  lineup: Player[] | null;
  pitcherPlan: PitcherPlanInput | null;
  tactics?: TeamTactics | null;
  /** 采配モード: the user's calls at the 勝負所 of the club's next game (that game only). */
  choices?: readonly ManagerChoice[] | null;
  /** 采配モード: how often that game stops (the user's setting). */
  frequency?: ManagerFrequency;
}

export interface PostseasonDayOptions {
  /** The regular season's totals, so in-season mastery carries into October. */
  accumulated: AccumulatedStats;
  /** The user's club plays its saved lineup and staff plan; every other club is the AI's. */
  manager?: PostseasonManager | null;
}

/** A game just played, with its play-by-play for the live viewer. */
export interface PlayedPostseasonGame {
  seriesId: PostseasonSeriesId;
  game: SeriesGame;
  playLog: GamePlayLog;
}

function playSeriesGame(
  series: PostseasonSeries,
  teams: Teams,
  year: number,
  options: PostseasonDayOptions,
): { series: PostseasonSeries; played: PlayedPostseasonGame } {
  const gameNumber = series.games.length + 1;
  const home = postseasonHomeTeam(series, gameNumber, year);
  const away = home === series.first ? series.second : series.first;
  // Each club starts its rotation over for every series.
  const rotation = series.games.length;
  const manager = options.manager;
  const managed = (team: TeamKey) => (manager && manager.team === team ? manager : null);
  const homeTactics = managed(home)?.tactics ?? null;
  const awayTactics = managed(away)?.tactics ?? null;
  const result = simulateGame(
    home,
    away,
    teams,
    managed(home)?.lineup ?? null,
    managed(away)?.lineup ?? null,
    rotation,
    rotation,
    options.accumulated,
    managed(home)?.pitcherPlan ?? null,
    managed(away)?.pitcherPlan ?? null,
    // No date: postseason pitchers keep the rest rules they have always had.
    undefined,
    'postseason',
    {
      ...(homeTactics || awayTactics ? { homeTactics, awayTactics } : {}),
      ...(manager?.choices && (manager.team === home || manager.team === away)
        ? {
            manager: {
              teamKey: manager.team,
              choices: manager.choices,
              ...(manager.frequency ? { frequency: manager.frequency } : {}),
            },
          }
        : {}),
    },
  );
  const id = `postseason:${series.startDate}:${series.first}:${series.second}:${gameNumber}`;
  const date = postseasonGameDate(series, series.games.length);
  const winner =
    result.score.home === result.score.away
      ? null
      : result.score.home > result.score.away
        ? home
        : away;
  const game: SeriesGame = {
    id,
    box: buildGameBoxScore(result, id, date, Number(date.slice(0, 4)), options.accumulated),
    game: gameNumber,
    date,
    home,
    away,
    homeScore: result.score.home,
    awayScore: result.score.away,
    winner,
  };
  return {
    series: settleSeries({
      ...series,
      narrativeEvents: [
        ...series.narrativeEvents,
        ...narrativeEventsFromPostGame(id, date, result.postGameEvents),
      ],
      games: [...series.games, game],
    }),
    played: { seriesId: series.id, game, playLog: buildPlayLog(id, date, result) },
  };
}

/**
 * Play every game of the next postseason day, in POSTSEASON_SERIES_ORDER. A day is the
 * only unit of play, so a postseason played a game at a time and one played whole draw
 * the same random numbers in the same order. `teams` is written to like simulateGame's:
 * fatigue and injuries carry from game to game.
 */
export function playPostseasonDay(
  state: PostseasonState,
  teams: Teams,
  options: PostseasonDayOptions,
): { state: PostseasonState; played: PlayedPostseasonGame[] } {
  const date = nextPostseasonDate(state);
  if (!date) return { state, played: [] };
  const series = { ...state.series };
  const played: PlayedPostseasonGame[] = [];
  for (const id of POSTSEASON_SERIES_ORDER) {
    const current = series[id];
    if (!current || current.finished) continue;
    if (postseasonGameDate(current, current.games.length) !== date) continue;
    const next = playSeriesGame(current, teams, state.year, options);
    series[id] = next.series;
    played.push(next.played);
  }
  return { state: openNextRound({ ...state, series }), played };
}

/** The finished postseason as results, or null while any series is still to play. */
export function postseasonResults(state: PostseasonState): PostseasonResults | null {
  const entries = POSTSEASON_SERIES_ORDER.map((id) => state.series[id]);
  if (entries.some((series) => !series?.finished || !series.winner)) return null;
  const [centralFirst, pacificFirst, centralFinal, pacificFinal, japanSeries] = entries.map(
    (series) => ({ ...series!, winner: series!.winner! }),
  );
  return {
    centralFirst: centralFirst!,
    centralFinal: centralFinal!,
    pacificFirst: pacificFirst!,
    pacificFinal: pacificFinal!,
    japanSeries: japanSeries!,
  };
}

/** Play the rest of the postseason, from wherever it stands. */
export function completePostseason(
  state: PostseasonState,
  teams: Teams,
  options: PostseasonDayOptions,
): { state: PostseasonState; played: PlayedPostseasonGame[] } {
  let current = state;
  const played: PlayedPostseasonGame[] = [];
  while (nextPostseasonDate(current)) {
    const day = playPostseasonDay(current, teams, options);
    current = day.state;
    played.push(...day.played);
  }
  return { state: current, played };
}

/** Climax Series (both leagues) and the Japan Series, in calendar order. */
export function runPostseason(input: {
  /** Rosters the series play on; post-game workload and injuries are written back into it. */
  teams: Teams;
  standings: Record<TeamKey, StandingRecord>;
  schedule: ScheduleGame[];
  year: number;
  leagueAccumulated: AccumulatedStats;
}): PostseasonResults {
  const { state } = completePostseason(createPostseason(input), input.teams, {
    accumulated: input.leagueAccumulated,
  });
  const results = postseasonResults(state);
  if (!results) throw new Error('The postseason ended without a Japan Series champion.');
  return results;
}

export const postseasonRunnerUp = (results: PostseasonResults): TeamKey =>
  results.japanSeries.winner === results.japanSeries.first
    ? results.japanSeries.second
    : results.japanSeries.first;

export const postseasonNarrativeEvents = (results: PostseasonResults): NarrativeEvent[] =>
  Object.values(results).flatMap((series) => series.narrativeEvents);

/** Every postseason game's box score, keyed by game id. */
export function postseasonBoxScores(results: PostseasonResults): Record<string, GameBoxScore> {
  return Object.fromEntries(
    [
      results.centralFirst,
      results.pacificFirst,
      results.centralFinal,
      results.pacificFinal,
      results.japanSeries,
    ].flatMap((series) => series.games.map((game) => [game.id, game.box])),
  );
}
