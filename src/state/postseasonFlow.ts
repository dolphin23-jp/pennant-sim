import { CENTRAL } from '../data';
import {
  createPostseason,
  nextPostseasonDate,
  playPostseasonDay,
  postseasonBoxScores,
  postseasonGameDate,
  postseasonHomeTeam,
  postseasonNarrativeEvents,
  postseasonResults,
  postseasonRunnerUp,
  advanceLineupPlan,
  settleSeries,
  type GameBoxScore,
  type GamePlayLog,
  type ManagerChoice,
  type ManagerFrequency,
  type PlayedPostseasonGame,
  type PostseasonSeries,
  type PostseasonSeriesId,
  type PostseasonState,
  type SeriesGame,
  type TeamKey,
} from '../engine';
import {
  applyChampionship,
  nextAutosaveSeq,
  userLineupPlan,
  withPlayLogs,
  type RuntimeState,
} from './runtime';

/**
 * 'nextGame' plays up to and including the user's next game, 'series' until the user's
 * current series is decided, 'day' one day of games, 'all' the rest of the postseason.
 * Every mode plays whole days in the same order, so they all reach the same results.
 */
export type PostseasonStep = 'nextGame' | 'series' | 'day' | 'all';

type SeasonPart = Pick<RuntimeState, 'postseason' | 'season' | 'standings'>;

/** This year's postseason: the saved one, or the bracket the final standings set up. */
export function currentPostseason(current: SeasonPart): PostseasonState {
  return current.postseason?.year === current.season.year
    ? current.postseason
    : createPostseason({
        standings: current.standings,
        schedule: current.season.schedule,
        year: current.season.year,
      });
}

const ROUTE: Record<'central' | 'pacific', PostseasonSeriesId[]> = {
  central: ['centralFirst', 'centralFinal', 'japanSeries'],
  pacific: ['pacificFirst', 'pacificFinal', 'japanSeries'],
};

const plays = (series: Pick<PostseasonSeries, 'first' | 'second'>, team: TeamKey) =>
  series.first === team || series.second === team;

/**
 * The series the club plays now or next (it may not be open yet while the other league
 * finishes its round), or null once it is out, champion, or never qualified.
 */
export function clubSeriesId(state: PostseasonState, team: TeamKey): PostseasonSeriesId | null {
  const central = CENTRAL.includes(team);
  const seed = (central ? state.central : state.pacific).indexOf(team) + 1;
  if (!seed) return null;
  const route = ROUTE[central ? 'central' : 'pacific'].slice(seed === 1 ? 1 : 0);
  for (const id of route) {
    const series = state.series[id];
    if (!series) return id;
    if (!plays(series, team)) return null;
    if (!series.finished) return id;
    if (series.winner !== team) return null;
  }
  return null;
}

/** What the club meets next: the series, its opponent (null until decided) and, once it
 * is open, the game. */
export interface NextClubGame {
  seriesId: PostseasonSeriesId;
  opponent: TeamKey | null;
  /** Null while the series waits for an earlier round. */
  game: { number: number; date: string; home: TeamKey } | null;
}

export function nextClubGame(state: PostseasonState, team: TeamKey): NextClubGame | null {
  const seriesId = clubSeriesId(state, team);
  if (!seriesId) return null;
  const series = state.series[seriesId];
  if (series) {
    const index = series.games.length;
    return {
      seriesId,
      opponent: series.first === team ? series.second : series.first,
      game: {
        number: index + 1,
        date: postseasonGameDate(series, index),
        home: postseasonHomeTeam(series, index + 1, state.year),
      },
    };
  }
  const central = CENTRAL.includes(team);
  if (seriesId === 'japanSeries') {
    const other = state.series[central ? 'pacificFinal' : 'centralFinal'];
    return { seriesId, opponent: other?.winner ?? null, game: null };
  }
  // Final Stage not open yet: the league champion awaits its First Stage winner; the First
  // Stage winner (waiting on the other league) meets the league leader.
  const leader = (central ? state.central : state.pacific)[0];
  if (leader === team) {
    const firstStage = state.series[central ? 'centralFirst' : 'pacificFirst'];
    return { seriesId, opponent: firstStage?.winner ?? null, game: null };
  }
  return { seriesId, opponent: leader, game: null };
}

/** A postseason game with the series it was played in. */
export interface PostseasonGameEntry {
  seriesId: PostseasonSeriesId;
  game: SeriesGame;
}

/** Every postseason game played so far, each with its series. */
export function postseasonGameEntries(state: PostseasonState): PostseasonGameEntry[] {
  return (Object.keys(state.series) as PostseasonSeriesId[]).flatMap((seriesId) =>
    (state.series[seriesId]?.games ?? []).map((game) => ({ seriesId, game })),
  );
}

const ROUND_WEIGHT: Record<PostseasonSeriesId, number> = {
  japanSeries: 3,
  centralFinal: 2,
  pacificFinal: 2,
  centralFirst: 1,
  pacificFirst: 1,
};

/**
 * 8a: other clubs' games, as a spectator sees them: the one to watch first is the later
 * round (the Japan Series, then a Final Stage), and the user's own league before the
 * other; then by date.
 */
export function spectatorOrder(
  entries: readonly PostseasonGameEntry[],
  team: TeamKey | null,
): PostseasonGameEntry[] {
  const ownLeague = team ? (CENTRAL.includes(team) ? 'central' : 'pacific') : null;
  const leagueRank = (id: PostseasonSeriesId) => (ownLeague && id.startsWith(ownLeague) ? 0 : 1);
  return [...entries].sort(
    (first, second) =>
      ROUND_WEIGHT[second.seriesId] - ROUND_WEIGHT[first.seriesId] ||
      leagueRank(first.seriesId) - leagueRank(second.seriesId) ||
      first.game.date.localeCompare(second.game.date),
  );
}

const involves = (played: PlayedPostseasonGame, team: TeamKey) =>
  played.game.home === team || played.game.away === team;

/**
 * Play on in the postseason. The user's club plays its saved lineup and staff plan; its
 * games keep their play-by-play for the live viewer. When the Japan Series ends the
 * championship is recorded at once, so a reload shows the same October.
 */
export function applyPostseasonStep(
  current: RuntimeState,
  step: PostseasonStep,
  /** 采配モード: the user's calls at the 勝負所 of the user's next game. */
  userGameChoices?: readonly ManagerChoice[] | null,
  /** 采配モード: how often that game stops. */
  managerFrequency?: ManagerFrequency,
): RuntimeState {
  if (!current.teams || !current.playerTeam) return current;
  const team = current.playerTeam;
  let state = currentPostseason(current);
  if (!nextPostseasonDate(state)) return withChampionship({ ...current, postseason: state });
  const target = clubSeriesId(state, team);
  const mode = target ? step : step === 'all' ? 'all' : 'day';
  const teams = { ...current.teams };
  const plan = current.pitcherPlan;
  // Each game repairs the plan for itself, so a starter fit again plays the day they are.
  const lineupPlan = userLineupPlan(current);
  const options = {
    accumulated: current.leagueAccumulated,
    manager: {
      team,
      lineup: lineupPlan.plan.length ? lineupPlan.plan : null,
      pitcherPlan: plan.rotationOrder.length || plan.closerPriority.length ? plan : null,
      tactics: current.tactics,
      choices: userGameChoices ?? null,
      ...(managerFrequency ? { frequency: managerFrequency } : {}),
    },
  };
  const played: PlayedPostseasonGame[] = [];
  while (nextPostseasonDate(state)) {
    const day = playPostseasonDay(state, teams, options);
    state = day.state;
    played.push(...day.played);
    // The user's calls were for the first of the user's games.
    if (day.played.some((game) => involves(game, team))) options.manager.choices = null;
    if (mode === 'day') break;
    if (mode === 'nextGame' && day.played.some((game) => involves(game, team))) break;
    if (mode === 'series' && target && state.series[target]?.finished) break;
  }
  // A single day keeps every game's play-by-play (two at most), so the other clubs' games
  // can be watched as well (8a); a longer step keeps only the user's, which the other
  // games of the same days would otherwise push out of the few logs kept.
  const kept = mode === 'day' ? played : played.filter((game) => involves(game, team));
  const ownLogs: Record<string, GamePlayLog> = Object.fromEntries(
    kept.map((game) => [game.game.id, game.playLog]),
  );
  // The next game's lineup loses anyone hurt in October, as after a regular-season day.
  const nextLineup = lineupPlan.plan.length
    ? advanceLineupPlan(teams[team], lineupPlan.plan, lineupPlan.holds, {
        restoreInjured: current.lineupAutoRestore !== false,
      })
    : null;
  return withChampionship({
    ...current,
    teams,
    postseason: state,
    ...(nextLineup ? { lineup: nextLineup.lineup, lineupPlan: nextLineup.plan } : {}),
    recentPlayLogs: withPlayLogs(current.recentPlayLogs, ownLogs),
    autosaveSeq: nextAutosaveSeq(),
  });
}

/** Records the Japan Series champion once, as soon as the postseason is over. */
function withChampionship(current: RuntimeState): RuntimeState {
  const results = current.postseason ? postseasonResults(current.postseason) : null;
  if (!results || current.championHistory.some((record) => record.year === current.season.year))
    return current;
  return applyChampionship(
    current,
    results.japanSeries.winner,
    postseasonRunnerUp(results),
    postseasonNarrativeEvents(results),
    postseasonBoxScores(results),
  );
}

/** Opens the postseason screen with the bracket saved, so a reload comes back to it. */
export function openPostseason(current: RuntimeState): RuntimeState {
  if (!current.teams) return current;
  const opened = current.postseason?.year === current.season.year;
  return {
    ...current,
    screen: 'postseason',
    ...(opened ? {} : { postseason: currentPostseason(current), autosaveSeq: nextAutosaveSeq() }),
  };
}

/** A postseason game's box score, before the championship files them with the season's. */
export function postseasonBoxScore(
  state: PostseasonState | null,
  gameId: string,
): GameBoxScore | null {
  if (!state || !gameId.startsWith('postseason:')) return null;
  for (const series of Object.values(state.series))
    for (const game of series?.games ?? []) if (game.id === gameId) return game.box;
  return null;
}

/**
 * A game's box score wherever the save keeps it: with the season's games, or in the
 * bracket while the postseason is being played. 試合詳細 and the live viewer (its lineups,
 * pitchers of record and final hits and errors) both read it from here.
 */
export function recordedBoxScore(
  state: Pick<RuntimeState, 'gameBoxScores' | 'postseason'>,
  gameId: string,
): GameBoxScore | null {
  return state.gameBoxScores[gameId] ?? postseasonBoxScore(state.postseason, gameId);
}

/**
 * The postseason as the screen shows it while the live viewer replays one of its games:
 * that game and anything decided by it are not there yet.
 */
export function hidePostseasonGame(state: PostseasonState, gameId: string | null): PostseasonState {
  if (!gameId || !postseasonBoxScore(state, gameId)) return state;
  const series = { ...state.series };
  for (const id of Object.keys(series) as PostseasonSeriesId[]) {
    const entry = series[id]!;
    if (!entry.games.some((game) => game.id === gameId)) continue;
    series[id] = settleSeries({
      ...entry,
      games: entry.games.filter((game) => game.id !== gameId),
    });
  }
  // A round opened by the hidden game is not open yet either.
  const unopened = (id: PostseasonSeriesId, feeders: PostseasonSeriesId[]) => {
    if (
      series[id] &&
      !series[id]!.games.length &&
      feeders.some((feeder) => !series[feeder]?.finished)
    )
      delete series[id];
  };
  unopened('centralFinal', ['centralFirst', 'pacificFirst']);
  unopened('pacificFinal', ['centralFirst', 'pacificFirst']);
  unopened('japanSeries', ['centralFinal', 'pacificFinal']);
  return { ...state, series };
}

/** The club's games in the order they were played. */
export function clubPostseasonGames(state: PostseasonState, team: TeamKey): SeriesGame[] {
  return Object.values(state.series)
    .flatMap((series) => series?.games ?? [])
    .filter((game) => game.home === team || game.away === team)
    .sort((first, second) => first.date.localeCompare(second.date));
}

/** The series the club has won so far, in order (for the celebration). */
export function seriesWonBy(state: PostseasonState, team: TeamKey): PostseasonSeriesId[] {
  return (Object.keys(state.series) as PostseasonSeriesId[]).filter(
    (id) => state.series[id]?.finished && state.series[id]?.winner === team,
  );
}
