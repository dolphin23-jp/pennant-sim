import { buildPlayLog, type GamePlayLog } from './playLog';
import { manageActiveRosters } from './activeRoster';
import { playFarmDay, type FarmLedger } from './farmLeague';
import { debutEvents, narrativeEventsFromPostGame } from './narrativeEvents';
import type { NarrativeEvent } from '../narrative/types';
import { CENTRAL, PACIFIC, TINFO } from '../data';
import { buildGameBoxScore, isNotableGame, toSummary } from './boxScore';
import type { GameBoxScore, GameSummary } from './boxScore';
import {
  advanceLineupPlan,
  type LineupHold,
  type LineupRestoration,
  type LineupSubstitution,
} from './aiStrategy';
import { applyMedicalInjuryMitigation } from './clubFacilities';
import { simulateGame } from './game';
import { applyMidSeasonDevelopment, type MidSeasonShift } from './growth';
import type { PitcherPlanInput } from './pitcherPlan';
import { random, uid } from './random';
import { accumulateStats, accumulateStatsAll, createRunningSeasonStats } from './stats';
import type { ManagerFrequency } from './managerMode';
import type { TeamTactics } from './tactics';
import type {
  AccumulatedStats,
  ClubFacilitiesMap,
  ManagerChoice,
  Player,
  ScheduleGame,
  StandingRecord,
  TeamForm,
  TeamKey,
  Teams,
} from './types';

export interface ScheduleGenerationOptions {
  rainoutRate?: number;
  maxRainouts?: number;
}

export const addDays = (dateString: string, days: number): string => {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const sortSchedule = (schedule: ScheduleGame[]): ScheduleGame[] =>
  [...schedule].sort(
    (first, second) =>
      first.date.localeCompare(second.date) ||
      (first.doubleHeaderGame ?? 0) - (second.doubleHeaderGame ?? 0),
  );

const involvesTeam = (game: ScheduleGame, teamKey: TeamKey): boolean =>
  game.homeKey === teamKey || game.awayKey === teamKey;

const isSameMatchup = (first: ScheduleGame, second: ScheduleGame): boolean =>
  first.homeKey === second.homeKey && first.awayKey === second.awayKey;

export function postponeScheduleGame(
  schedule: ScheduleGame[],
  gameId: string,
  preferredDate?: string,
): ScheduleGame[] {
  const nextSchedule = schedule.map((game) => ({ ...game })),
    postponedGame = nextSchedule.find((game) => game.id === gameId);
  if (!postponedGame || postponedGame.played) return sortSchedule(nextSchedule);

  const postponedFrom = postponedGame.date,
    dateIsAvailable = (date: string): boolean =>
      !nextSchedule.some(
        (game) =>
          game.id !== postponedGame.id &&
          game.date === date &&
          (involvesTeam(game, postponedGame.homeKey) || involvesTeam(game, postponedGame.awayKey)),
      );

  let doubleHeaderPartner: ScheduleGame | undefined;
  if (preferredDate && preferredDate > postponedFrom) {
    doubleHeaderPartner = nextSchedule.find(
      (game) =>
        game.id !== postponedGame.id &&
        !game.played &&
        game.date === preferredDate &&
        !game.doubleHeaderGame &&
        isSameMatchup(game, postponedGame),
    );
  }
  if (!doubleHeaderPartner) {
    doubleHeaderPartner = nextSchedule
      .filter(
        (game) =>
          game.id !== postponedGame.id &&
          !game.played &&
          game.date > postponedFrom &&
          !game.doubleHeaderGame &&
          isSameMatchup(game, postponedGame),
      )
      .sort((first, second) => first.date.localeCompare(second.date))[0];
  }

  let rescheduledDate = doubleHeaderPartner?.date;
  if (
    !rescheduledDate &&
    preferredDate &&
    preferredDate > postponedFrom &&
    dateIsAvailable(preferredDate)
  ) {
    rescheduledDate = preferredDate;
  }
  if (!rescheduledDate) {
    for (let offset = 1; offset <= 45; offset += 1) {
      const candidateDate = addDays(postponedFrom, offset);
      if (dateIsAvailable(candidateDate)) {
        rescheduledDate = candidateDate;
        break;
      }
    }
  }
  if (!rescheduledDate) {
    const lastDate = nextSchedule.reduce(
      (latest, game) => (game.date > latest ? game.date : latest),
      postponedFrom,
    );
    let offset = 1;
    rescheduledDate = addDays(lastDate, offset);
    while (!dateIsAvailable(rescheduledDate)) {
      offset += 1;
      rescheduledDate = addDays(lastDate, offset);
    }
  }

  postponedGame.originalDate ??= postponedFrom;
  postponedGame.postponedFrom = postponedFrom;
  postponedGame.date = rescheduledDate;
  postponedGame.doubleHeaderGame = doubleHeaderPartner ? 2 : null;
  if (doubleHeaderPartner) doubleHeaderPartner.doubleHeaderGame = 1;

  return sortSchedule(nextSchedule);
}

function applyRainouts(
  schedule: ScheduleGame[],
  rainoutRate: number,
  maxRainouts: number,
): ScheduleGame[] {
  if (rainoutRate <= 0 || maxRainouts <= 0) return sortSchedule(schedule);
  let nextSchedule = sortSchedule(schedule),
    rainouts = 0;
  const candidateIds = nextSchedule.map((game) => game.id);
  for (const gameId of candidateIds) {
    if (rainouts >= maxRainouts) break;
    const game = nextSchedule.find((candidate) => candidate.id === gameId);
    if (!game || game.postponedFrom || game.doubleHeaderGame || random() >= rainoutRate) continue;
    nextSchedule = postponeScheduleGame(nextSchedule, gameId);
    rainouts += 1;
  }
  return sortSchedule(nextSchedule);
}

interface SeriesUnit {
  home: TeamKey;
  away: TeamKey;
  games: number;
  type: 'league' | 'interleague';
}

/** Break a season's worth of meetings at one venue into realistic 2-4 game series
 * blocks (mostly 3), the way NPB actually groups games instead of one meeting a day. */
function chunkSeriesLengths(total: number): number[] {
  const lengths: number[] = [];
  let remaining = total;
  while (remaining > 0) {
    const length = Math.min(3, remaining);
    lengths.push(length);
    remaining -= length;
  }
  const last = lengths[lengths.length - 1];
  if (lengths.length > 1 && last !== undefined && last < 3) {
    lengths.pop();
    lengths[lengths.length - 1] = (lengths[lengths.length - 1] as number) + last;
  }
  return lengths;
}

function shuffleInPlace<T>(items: T[]): void {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [items[index], items[swap]] = [items[swap] as T, items[index] as T];
  }
}

/** 125 same-league games per team: 13 home / 12 away against each of the other five
 * clubs, same as before - just grouped into series instead of individual entries. */
function buildLeagueSeries(league: readonly TeamKey[]): SeriesUnit[] {
  const series: SeriesUnit[] = [];
  for (let first = 0; first < league.length; first += 1) {
    for (let second = first + 1; second < league.length; second += 1) {
      const teamA = league[first] as TeamKey,
        teamB = league[second] as TeamKey;
      for (const games of chunkSeriesLengths(13))
        series.push({ home: teamA, away: teamB, games, type: 'league' });
      for (const games of chunkSeriesLengths(12))
        series.push({ home: teamB, away: teamA, games, type: 'league' });
    }
  }
  return series;
}

/** 18 interleague games per team: one clean 3-game series against each of the other
 * league's six clubs, hosted at a single venue and balanced to 9 home / 9 away. */
function buildInterleagueSeries(): SeriesUnit[] {
  const series: SeriesUnit[] = [];
  CENTRAL.forEach((central, centralIndex) => {
    PACIFIC.forEach((pacific, pacificIndex) => {
      const centralHosts = (centralIndex + pacificIndex) % 2 === 0;
      series.push({
        home: centralHosts ? central : pacific,
        away: centralHosts ? pacific : central,
        games: 3,
        type: 'interleague',
      });
    });
  });
  return series;
}

/** Monday is the league's default off day: a series may only start on a day whose whole
 * span avoids it, the same way a real series never gets scheduled to play through one. */
function spanIncludesMonday(start: Date, day: number, games: number): boolean {
  for (let offset = 0; offset < games; offset += 1) {
    const gameDate = new Date(start);
    gameDate.setUTCDate(gameDate.getUTCDate() + day + offset);
    if (gameDate.getUTCDay() === 1) return true;
  }
  return false;
}

/** Start every series in `pool` whose two teams are both free today and whose full run
 * avoids Monday, marking them busy through the series and removing it from the pool.
 * Mutates `freeToday`/`busyUntil`. */
function fillDayFromPool(
  pool: SeriesUnit[],
  day: number,
  start: Date,
  freeToday: Set<TeamKey>,
  busyUntil: Record<TeamKey, number>,
  schedule: ScheduleGame[],
): void {
  for (let index = pool.length - 1; index >= 0; index -= 1) {
    const unit = pool[index] as SeriesUnit;
    if (!freeToday.has(unit.home) || !freeToday.has(unit.away)) continue;
    if (spanIncludesMonday(start, day, unit.games)) continue;
    for (let offset = 0; offset < unit.games; offset += 1) {
      const gameDate = new Date(start);
      gameDate.setUTCDate(gameDate.getUTCDate() + day + offset);
      const dateString = gameDate.toISOString().slice(0, 10);
      schedule.push({
        id: uid(),
        date: dateString,
        originalDate: dateString,
        postponedFrom: null,
        doubleHeaderGame: null,
        homeKey: unit.home,
        awayKey: unit.away,
        played: false,
        hs: null,
        as: null,
        seriesType: unit.type,
        isInterleague: unit.type === 'interleague',
      });
    }
    busyUntil[unit.home] = day + unit.games;
    busyUntil[unit.away] = day + unit.games;
    freeToday.delete(unit.home);
    freeToday.delete(unit.away);
    pool.splice(index, 1);
  }
}

// Interleague clusters into a single mid-season window (day index, roughly two months
// in - late May in a season starting late March) instead of being scattered evenly
// across the whole year. Once it drains, a break of ALL_STAR_BREAK_LENGTH days with no
// league games is the All-Star break: a rest window for the clubs, in which the two
// All-Star games are played apart from the season (engine/allStar.ts, CalendarBreakHook).
const INTERLEAGUE_WINDOW_START = 58;
const ALL_STAR_BREAK_MINIMUM_GAP = 28;
const ALL_STAR_BREAK_LENGTH = 9;
const SCHEDULING_DAY_LIMIT = 500;

export function generateSchedule(
  year: number,
  options: ScheduleGenerationOptions = {},
): ScheduleGame[] {
  const leagueSeries = [...buildLeagueSeries(CENTRAL), ...buildLeagueSeries(PACIFIC)],
    interleagueSeries = buildInterleagueSeries();
  shuffleInPlace(leagueSeries);
  shuffleInPlace(interleagueSeries);

  const schedule: ScheduleGame[] = [],
    // UTC throughout, like addDays: a local-time date serialized with toISOString shifts a
    // day early east of Greenwich (every JST date, and the Monday off day, moved to Sunday).
    start = new Date(Date.UTC(year, 2, 28)),
    teamKeys = Object.keys(TINFO) as TeamKey[],
    busyUntil = Object.fromEntries(teamKeys.map((key) => [key, 0])) as Record<TeamKey, number>;
  let day = 0,
    interleagueFinishedDay: number | null = null,
    allStarBreakInserted = false;

  while (leagueSeries.length > 0 || interleagueSeries.length > 0) {
    if (day > SCHEDULING_DAY_LIMIT) throw new Error('Schedule generation exceeded its day limit.');
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + day);
    const isMonday = date.getUTCDay() === 1;

    if (
      !allStarBreakInserted &&
      interleagueFinishedDay !== null &&
      day >= interleagueFinishedDay + ALL_STAR_BREAK_MINIMUM_GAP
    ) {
      day += ALL_STAR_BREAK_LENGTH;
      allStarBreakInserted = true;
      continue;
    }

    if (isMonday) {
      day += 1;
      continue;
    }

    const freeToday = new Set<TeamKey>(teamKeys.filter((key) => (busyUntil[key] ?? 0) <= day)),
      inInterleaguePhase =
        day >= INTERLEAGUE_WINDOW_START &&
        (interleagueSeries.length > 0 ||
          (interleagueFinishedDay !== null && day < interleagueFinishedDay));

    // Do not leak interleague games into the regular league calendar (or vice versa).
    // Once the interleague block starts it owns the calendar until every already-started
    // series has finished; rainouts may still move individual games later afterwards.
    if (inInterleaguePhase)
      fillDayFromPool(interleagueSeries, day, start, freeToday, busyUntil, schedule);
    else fillDayFromPool(leagueSeries, day, start, freeToday, busyUntil, schedule);

    if (
      day >= INTERLEAGUE_WINDOW_START &&
      interleagueFinishedDay === null &&
      interleagueSeries.length === 0
    ) {
      interleagueFinishedDay = Math.max(
        day + 1,
        ...teamKeys.map((teamKey) => busyUntil[teamKey] ?? day + 1),
      );
    }

    day += 1;
    if (!isMonday && random() < 0.12) day += 1;
  }

  const rainoutRate = Math.max(0, Math.min(1, options.rainoutRate ?? 0.015)),
    maxRainouts = Math.max(0, Math.floor(options.maxRainouts ?? 12));
  return applyRainouts(sortSchedule(schedule), rainoutRate, maxRainouts);
}

function tallyRecords(schedule: ScheduleGame[]): Record<TeamKey, StandingRecord> {
  const records = Object.fromEntries(
    Object.keys(TINFO).map((key) => [key, { w: 0, l: 0, d: 0, rs: 0, ra: 0, g: 0 }]),
  ) as Record<TeamKey, StandingRecord>;
  for (const game of schedule.filter((candidate) => candidate.played)) {
    const home = records[game.homeKey],
      away = records[game.awayKey],
      homeScore = game.hs ?? 0,
      awayScore = game.as ?? 0;
    home.rs += homeScore;
    home.ra += awayScore;
    home.g += 1;
    away.rs += awayScore;
    away.ra += homeScore;
    away.g += 1;
    if (homeScore > awayScore) {
      home.w += 1;
      away.l += 1;
    } else if (awayScore > homeScore) {
      away.w += 1;
      home.l += 1;
    } else {
      home.d += 1;
      away.d += 1;
    }
  }
  return records;
}

/** Rank one group of teams against each other by winning percentage, filling in `pct`,
 * `gb` (behind the group's own leader) and `rank`. Mutates `records` in place. */
function rankGroup(records: Record<TeamKey, StandingRecord>, group: readonly TeamKey[]): void {
  const sorted = [...group].sort((a, b) => {
      const first = records[a],
        second = records[b],
        firstPct = first.w + first.l > 0 ? first.w / (first.w + first.l) : 0,
        secondPct = second.w + second.l > 0 ? second.w / (second.w + second.l) : 0;
      return secondPct - firstPct;
    }),
    leader = records[sorted[0] as TeamKey];
  sorted.forEach((teamKey, index) => {
    const record = records[teamKey];
    record.pct = record.w + record.l > 0 ? record.w / (record.w + record.l) : 0;
    record.gb = index === 0 ? '-' : ((leader.w - record.w + record.l - leader.l) / 2).toFixed(1);
    record.rank = index + 1;
  });
}

export function calcStandings(schedule: ScheduleGame[]): Record<TeamKey, StandingRecord> {
  const records = tallyRecords(schedule);
  rankGroup(records, CENTRAL);
  rankGroup(records, PACIFIC);
  return records;
}

/** What put one club above another level with it on 交流戦 win percentage. */
export type InterleagueTiebreak = 'wins' | 'headToHead' | 'runDifferential' | 'order';

export interface InterleagueRanking {
  standings: Record<TeamKey, StandingRecord>;
  /** The criterion that ranks `ahead` above `behind` when both have the same win
   * percentage; null when the win percentage decides (or `ahead` is not ahead). */
  tiebreak(ahead: TeamKey, behind: TeamKey): InterleagueTiebreak | null;
}

const winPct = (record: StandingRecord): number =>
  record.w + record.l > 0 ? record.w / (record.w + record.l) : 0;

/**
 * 交流戦 standings: a single combined ranking across all 12 clubs, restricted to interleague
 * games only (unlike the regular pennant race, Central and Pacific aren't ranked separately
 * here). Ties follow 交流戦's own order (日本生命セ・パ交流戦): 1. win percentage, 2. more
 * wins, 3. the record in the games among the tied clubs, 4. run differential, standing in
 * for TQB (innings are not kept), and 5. the clubs' fixed order (セ then パ) in place of the
 * previous season's standing, which the save does not keep. The pennant race and the draft
 * order are untouched: rankGroup still ranks the leagues, and the draft reads only wins and
 * runs from this table.
 */
export function rankInterleague(schedule: ScheduleGame[]): InterleagueRanking {
  const games = schedule.filter((game) => game.isInterleague && game.played);
  const records = tallyRecords(games);
  const clubs: TeamKey[] = [...CENTRAL, ...PACIFIC];
  // The record among clubs level on win percentage and wins, tallied within each such group.
  const groups = new Map<string, TeamKey[]>();
  for (const teamKey of clubs) {
    const level = `${winPct(records[teamKey])}:${records[teamKey].w}`;
    groups.set(level, [...(groups.get(level) ?? []), teamKey]);
  }
  const headToHead = new Map<TeamKey, number>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const members = new Set(group);
    const among = tallyRecords(
      games.filter((game) => members.has(game.homeKey) && members.has(game.awayKey)),
    );
    for (const teamKey of group)
      headToHead.set(
        teamKey,
        among[teamKey].w + among[teamKey].l > 0 ? winPct(among[teamKey]) : 0.5,
      );
  }
  const criteria: Array<[InterleagueTiebreak, (teamKey: TeamKey) => number]> = [
    ['wins', (teamKey) => records[teamKey].w],
    ['headToHead', (teamKey) => headToHead.get(teamKey) ?? 0.5],
    ['runDifferential', (teamKey) => records[teamKey].rs - records[teamKey].ra],
    ['order', (teamKey) => -clubs.indexOf(teamKey)],
  ];
  const tiebreak = (ahead: TeamKey, behind: TeamKey): InterleagueTiebreak | null => {
    if (winPct(records[ahead]) !== winPct(records[behind])) return null;
    for (const [id, value] of criteria) {
      if (value(ahead) > value(behind)) return id;
      if (value(ahead) < value(behind)) return null;
    }
    return null;
  };
  const sorted = [...clubs].sort((first, second) => {
    const pct = winPct(records[second]) - winPct(records[first]);
    if (pct !== 0) return pct;
    for (const [, value] of criteria) {
      const difference = value(second) - value(first);
      if (difference !== 0) return difference;
    }
    return 0;
  });
  const leader = records[sorted[0]!];
  sorted.forEach((teamKey, index) => {
    const record = records[teamKey];
    record.pct = winPct(record);
    record.gb = index === 0 ? '-' : ((leader.w - record.w + record.l - leader.l) / 2).toFixed(1);
    record.rank = index + 1;
  });
  return { standings: records, tiebreak };
}

export function calcInterleagueStandings(
  schedule: ScheduleGame[],
): Record<TeamKey, StandingRecord> {
  return rankInterleague(schedule).standings;
}

export interface HeadToHeadRecord {
  w: number;
  l: number;
  d: number;
}

/** 星取表: each team's win/loss/draw record against every other given team. Symmetric -
 * `matrix[a][b]` and `matrix[b][a]` are two sides of the same games. */
export function buildHeadToHeadMatrix(
  schedule: ScheduleGame[],
  teamKeys: readonly TeamKey[],
): Record<TeamKey, Record<TeamKey, HeadToHeadRecord>> {
  const included = new Set<TeamKey>(teamKeys);
  const matrix = Object.fromEntries(
    teamKeys.map((key) => [
      key,
      Object.fromEntries(teamKeys.map((opponent) => [opponent, { w: 0, l: 0, d: 0 }])) as Record<
        TeamKey,
        HeadToHeadRecord
      >,
    ]),
  ) as Record<TeamKey, Record<TeamKey, HeadToHeadRecord>>;
  for (const game of schedule) {
    if (!game.played || !included.has(game.homeKey) || !included.has(game.awayKey)) continue;
    const homeScore = game.hs ?? 0,
      awayScore = game.as ?? 0;
    if (homeScore === awayScore) {
      matrix[game.homeKey][game.awayKey].d += 1;
      matrix[game.awayKey][game.homeKey].d += 1;
    } else if (homeScore > awayScore) {
      matrix[game.homeKey][game.awayKey].w += 1;
      matrix[game.awayKey][game.homeKey].l += 1;
    } else {
      matrix[game.awayKey][game.homeKey].w += 1;
      matrix[game.homeKey][game.awayKey].l += 1;
    }
  }
  return matrix;
}

/** Rough calendar offsets for a knockout series' games, with a rest/travel day worked in
 * roughly every third game the way the real Climax Series and Japan Series pace
 * themselves - so postseason games have real dates (and real gaps) instead of resolving
 * instantly with no calendar position at all. Sized to the series' actual game count,
 * not just the "typical" best-of length, so a rare tie-heavy series that runs long still
 * gets a date for every game it plays. */
export function postseasonSeriesDates(startDate: string, gameCount: number): string[] {
  const dates: string[] = [];
  let offset = 0;
  for (let index = 0; index < gameCount; index += 1) {
    if (index > 0 && index % 3 === 0) offset += 1;
    dates.push(addDays(startDate, offset));
    offset += 1;
  }
  return dates;
}

type TeamGameResult = 'w' | 'l' | 'd';
type FormRecord = TeamForm['last10'];

function teamResult(game: ScheduleGame, teamKey: TeamKey): TeamGameResult {
  const homeScore = game.hs ?? 0;
  const awayScore = game.as ?? 0;
  if (homeScore === awayScore) return 'd';
  const teamWon =
    (game.homeKey === teamKey && homeScore > awayScore) ||
    (game.awayKey === teamKey && awayScore > homeScore);
  return teamWon ? 'w' : 'l';
}

function countResults(games: ScheduleGame[], teamKey: TeamKey): FormRecord {
  return games.reduce<FormRecord>(
    (record, game) => {
      const result = teamResult(game, teamKey);
      record[result] += 1;
      return record;
    },
    { w: 0, l: 0, d: 0 },
  );
}

export function deriveTeamForm(schedule: ScheduleGame[], teamKey: TeamKey): TeamForm {
  const games = sortSchedule(schedule.filter((game) => game.played && involvesTeam(game, teamKey)));
  const latestResult = games.length
    ? teamResult(games[games.length - 1] as ScheduleGame, teamKey)
    : null;
  let streakCount = 0;
  if (latestResult) {
    for (let index = games.length - 1; index >= 0; index -= 1) {
      const game = games[index];
      if (!game || teamResult(game, teamKey) !== latestResult) break;
      streakCount += 1;
    }
  }
  const streak =
    latestResult === 'w'
      ? `${streakCount}連勝`
      : latestResult === 'l'
        ? `${streakCount}連敗`
        : latestResult === 'd'
          ? `${streakCount}分`
          : '-';

  return {
    streak,
    last10: countResults(games.slice(-10), teamKey),
    home: countResults(
      games.filter((game) => game.homeKey === teamKey),
      teamKey,
    ),
    away: countResults(
      games.filter((game) => game.awayKey === teamKey),
      teamKey,
    ),
  };
}

export function simCpuUntilNext(
  schedule: ScheduleGame[],
  teams: Teams,
  rotationNumbers: Record<TeamKey, number>,
  playerTeam: TeamKey,
  accumulatedStats: AccumulatedStats = {},
  seasonStatsSoFar: AccumulatedStats = {},
): {
  sched: ScheduleGame[];
  rotN: Record<TeamKey, number>;
  leagueDistStats: AccumulatedStats;
  gameSummaries: Record<string, GameSummary>;
  gameBoxScores: Record<string, GameBoxScore>;
  narrativeEvents: NarrativeEvent[];
} {
  const nextSchedule = [...schedule],
    nextRotations = { ...rotationNumbers };
  const running = createRunningSeasonStats(seasonStatsSoFar);
  const gameSummaries: Record<string, GameSummary> = {};
  const gameBoxScores: Record<string, GameBoxScore> = {};
  const narrativeEvents: NarrativeEvent[] = [];
  const nextPlayerGame = nextSchedule.find(
    (game) => !game.played && (game.homeKey === playerTeam || game.awayKey === playerTeam),
  );
  const rosterReviews = new Map<TeamKey, string>();
  for (let index = 0; index < nextSchedule.length; index += 1) {
    const game = nextSchedule[index] as ScheduleGame;
    if (game.played) continue;
    if (nextPlayerGame && game.id === nextPlayerGame.id) break;
    manageActiveRosters(teams, [game.homeKey, game.awayKey], game.date, rosterReviews, playerTeam);
    const seasonStatsBeforeThisGame = running.season;
    const result = simulateGame(
      game.homeKey,
      game.awayKey,
      teams,
      null,
      null,
      nextRotations[game.homeKey] || 0,
      nextRotations[game.awayKey] || 0,
      accumulatedStats,
      null,
      null,
      game.date,
    );
    nextSchedule[index] = { ...game, played: true, hs: result.score.home, as: result.score.away };
    narrativeEvents.push(...narrativeEventsFromPostGame(game.id, game.date, result.postGameEvents));
    narrativeEvents.push(
      ...debutEvents(
        game.id,
        game.date,
        accumulateStatsAll(result, {}),
        seasonStatsBeforeThisGame,
        teams,
      ),
    );
    const box = buildGameBoxScore(
      result,
      game.id,
      game.date,
      Number(game.date.slice(0, 4)),
      seasonStatsBeforeThisGame,
    );
    running.add(result);
    gameSummaries[game.id] = toSummary(box);
    const involvesPlayer = game.homeKey === playerTeam || game.awayKey === playerTeam;
    if (involvesPlayer || isNotableGame(box)) gameBoxScores[game.id] = box;
    nextRotations[game.homeKey] = (nextRotations[game.homeKey] || 0) + 1;
    nextRotations[game.awayKey] = (nextRotations[game.awayKey] || 0) + 1;
  }
  return {
    sched: nextSchedule,
    rotN: nextRotations,
    leagueDistStats: running.run,
    gameSummaries,
    gameBoxScores,
    narrativeEvents,
  };
}

/**
 * Something that happens once on a fixed day of the calendar, between the games before it
 * and those on or after it (the All-Star games in the break). `run` sees the league as it
 * stands then; it must not change `teams` or draw from the main random stream, so the games
 * around it play exactly as they would without it.
 */
export interface CalendarBreakHook {
  date: string;
  run(state: {
    teams: Teams;
    seasonStats: AccumulatedStats;
    schedule: readonly ScheduleGame[];
  }): void;
}

/** The twice-yearly midseason checkpoints: the end of 交流戦 and the end of August. */
export type MidSeasonCheckpoint = 'interleague' | 'august';

export interface MidSeasonCheckpointRun {
  checkpoint: MidSeasonCheckpoint;
  /** The date of the first game after it (or the season's last day when none follows). */
  date: string;
  shifts: MidSeasonShift[];
}

/**
 * What happens between games on the calendar, beyond the games themselves. Every way of
 * advancing (one game, a week, a month, the season, おまかせ) hands the same context to
 * the same day loop, so the season comes out the same however it is advanced.
 */
export interface SeasonDayContext {
  /** Each club's medical staff shortens an injury the moment it happens. */
  clubFacilities?: ClubFacilitiesMap | null;
  /** Run the midseason checkpoints on their day (an app season does; bare probes don't). */
  midSeasonCheckpoints?: boolean;
  /** Salts the checkpoints' draws, so each save's shifts are its own. */
  worldId?: string;
  /** 采配モード: the user's calls at the 勝負所 of the user's first game in the run (a
   * game watched and managed is played one at a time). */
  userGameChoices?: readonly ManagerChoice[] | null;
  /** 采配モード: how often that game stops (the user's setting). */
  managerFrequency?: ManagerFrequency;
  /** The season's farm games: each day's are played before its first game, once (see
   * playFarmDay), into this ledger, which the run writes in place. */
  farm?: FarmLedger | null;
  /** The starters the user's lineup kept while hurt when the run starts (see
   * lineupFromPlan), so a replacement announced before is not announced again. */
  userLineupHolds?: readonly LineupHold[];
  /** Whether a starter back from injury takes their slot back (default true). */
  restoreInjured?: boolean;
  /** 8a: the most of the user's games this call plays (a part of a longer run plays what
   * is left of the run's games, at most its own size). */
  userGameLimit?: number;
  /** 8a: 自動で止まる条件, asked at every day boundary before the day's first game, the
   * first included (so a run in parts sees what the last part's last day did). A stop ends
   * the run there, at a whole day, as reaching its games would. */
  stopAtDay?: (day: SkipDayView) => SkipStop | null;
}

/** 8a: what a stop condition reads at a day boundary. */
export interface SkipDayView {
  /** The date of the next game to be played. */
  nextDate: string;
  schedule: readonly ScheduleGame[];
  teams: Teams;
  /** The season's stats before the next day: the run's start plus every game played since. */
  seasonStats: AccumulatedStats;
}

/** 8a: why a skip stopped short (自動で止まる条件). */
export interface SkipStop {
  kind: string;
  title: string;
  detail: string;
  /** The day the condition came true: the last day played. */
  date: string;
}

/** 8a: a month with no more of the user's games left than this (a week's skip) is played
 * together with the next one, so 「月末まで」 never does less than 「1週」 (the opening day
 * of a season with one game in March plays through April). */
export const MONTH_SKIP_MIN_GAMES = 6;

/**
 * 8a: where a 「月末まで」 skip ends: the month (1-12) whose last day it plays through, and the
 * user's games it plays (those through that day), or null with none left. It is the month of
 * the user's next game, or the one after when that month has fewer than MONTH_SKIP_MIN_GAMES
 * of them left.
 */
export function monthSkipPlan(
  schedule: readonly ScheduleGame[],
  playerTeam: TeamKey,
): { month: number; games: number } | null {
  const remaining = schedule.filter(
    (game) => !game.played && (game.homeKey === playerTeam || game.awayKey === playerTeam),
  );
  const first = remaining[0]?.date.slice(0, 7);
  if (!first) return null;
  const months = [...new Set(remaining.map((game) => game.date.slice(0, 7)))].sort();
  const inFirst = remaining.filter((game) => game.date.slice(0, 7) === first).length;
  const end = inFirst < MONTH_SKIP_MIN_GAMES && months[1] ? months[1] : first;
  return {
    month: Number(end.slice(5, 7)),
    games: remaining.filter((game) => game.date.slice(0, 7) <= end).length,
  };
}

/** 8a: the user's games a 「月末まで」 skip plays (see monthSkipPlan). */
export function monthSkipTarget(schedule: readonly ScheduleGame[], playerTeam: TeamKey): number {
  return monthSkipPlan(schedule, playerTeam)?.games ?? 0;
}

/**
 * The checkpoints due at a day boundary: before the first game of `nextDate`, or at the
 * season's end (`nextDate` null). Read from the schedule alone, so a checkpoint falls at
 * the same point of the season whichever advance happens to cross it, and is never run
 * twice: 交流戦明け is due once every interleague game is in and no game after the last of
 * them has been played; 8月末 before the first game in September.
 */
export function dueMidSeasonCheckpoints(
  schedule: readonly ScheduleGame[],
  nextDate: string | null,
): MidSeasonCheckpoint[] {
  const due: MidSeasonCheckpoint[] = [];
  const played = schedule.filter((game) => game.played);
  if (!played.length) return due;
  const year = played[0]!.date.slice(0, 4);
  const interleague = schedule.filter((game) => game.isInterleague);
  if (interleague.length && interleague.every((game) => game.played)) {
    const end = interleague.reduce((last, game) => (game.date > last ? game.date : last), '');
    if ((nextDate === null || nextDate > end) && !played.some((game) => game.date > end))
      due.push('interleague');
  }
  const september = `${year}-09-01`;
  if (
    (nextDate === null ? schedule.every((game) => game.played) : nextDate >= september) &&
    !played.some((game) => game.date >= september)
  )
    due.push('august');
  return due;
}

export function skipGames(
  schedule: ScheduleGame[],
  teams: Teams,
  rotationNumbers: Record<TeamKey, number>,
  playerTeam: TeamKey,
  mode: 'next' | 'week' | 'month' | 'season',
  /** Unused: every game reads `seasonStatsSoFar` plus the games played before it in this
   * run. Kept so existing callers keep their argument order. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _accumulatedStats: AccumulatedStats = {},
  seasonStatsSoFar: AccumulatedStats = {},
  pitcherPlan: PitcherPlanInput | null = null,
  /** Manage the user's club's 一軍 registration too (おまかせ進行). */
  manageUserRoster = false,
  /** The user's lineup (the plan), played in the user's games with anyone unavailable
   * replaced (see lineupFromPlan); null lets the AI pick the lineup, as おまかせ進行 does. */
  userLineup: Player[] | null = null,
  /** The user's 作戦方針, used in the user's games only; null plays the standard rules. */
  userTactics: TeamTactics | null = null,
  /** When each club's 一軍 was last reviewed. A run split into several calls passes one
   * map through all of them, so it reviews exactly as one call would. */
  rosterReviews: Map<TeamKey, string> = new Map(),
  /** Runs once, before the first game this skip plays on or after its date. */
  breakHook: CalendarBreakHook | null = null,
  /** Medical staff and midseason checkpoints, run inside the day loop. */
  context: SeasonDayContext = {},
): {
  sched: ScheduleGame[];
  rotN: Record<TeamKey, number>;
  distStats: AccumulatedStats;
  leagueDistStats: AccumulatedStats;
  gameSummaries: Record<string, GameSummary>;
  gameBoxScores: Record<string, GameBoxScore>;
  narrativeEvents: NarrativeEvent[];
  /** Play-by-play of the user's games in this run. */
  playLogs: Record<string, GamePlayLog>;
  /** Every game's box score in this run, in order. Transient: the save keeps only
   * `gameBoxScores`; this lets monthly awards and career firsts see every game. */
  allGameBoxes: GameBoxScore[];
  /** The midseason checkpoints this run crossed, with every club's shifts. */
  midSeasonShifts: MidSeasonCheckpointRun[];
  /** The user's lineup (the plan) as it stands after the run: a starter who left for good
   * is replaced in it, one who is hurt is kept to return (null when the AI picks the lineup). */
  userLineup: Player[] | null;
  /** The starters the plan keeps while hurt, as of the run's last game. */
  lineupHolds: LineupHold[];
  /** Every replacement the run made, in order, each announced once. */
  lineupSubstitutions: LineupSubstitution[];
  /** Every starter the run put back in their slot after an injury, in order. */
  lineupRestorations: LineupRestoration[];
  /** 8a: the condition the run stopped at, before its games were played (null: it ran). */
  stop: SkipStop | null;
} {
  const nextSchedule = [...schedule],
    nextRotations = { ...rotationNumbers };
  let distributedStats: AccumulatedStats = {};
  // The run's own totals and the season so far, kept current one game at a time.
  const running = createRunningSeasonStats(seasonStatsSoFar);
  const gameSummaries: Record<string, GameSummary> = {};
  const gameBoxScores: Record<string, GameBoxScore> = {};
  const narrativeEvents: NarrativeEvent[] = [];
  const playLogs: Record<string, GamePlayLog> = {};
  const allGameBoxes: GameBoxScore[] = [];
  const midSeasonShifts: MidSeasonCheckpointRun[] = [];
  const lineupSubstitutions: LineupSubstitution[] = [];
  const lineupRestorations: LineupRestoration[] = [];
  let plan = userLineup;
  let lineup: Player[] | null = null;
  let holds: LineupHold[] = [...(context.userLineupHolds ?? [])];
  const runCheckpoints = (nextDate: string | null, fallbackDate: string) => {
    if (!context.midSeasonCheckpoints) return;
    for (const checkpoint of dueMidSeasonCheckpoints(nextSchedule, nextDate)) {
      const date = nextDate ?? fallbackDate;
      const mid = applyMidSeasonDevelopment(
        teams,
        running.snapshot(),
        Number(date.slice(0, 4)),
        checkpoint,
        context.worldId ?? '',
      );
      // The loop works on `teams` in place, as the game results do.
      for (const key of Object.keys(mid.teams) as TeamKey[]) teams[key] = mid.teams[key];
      midSeasonShifts.push({ checkpoint, date, shifts: mid.shifts });
    }
  };
  let previousDate: string | null = null;
  // The user's calls apply to the first of the user's games only.
  let managedChoices = context.userGameChoices ?? null;
  const remaining = nextSchedule.filter(
    (game) => !game.played && (game.homeKey === playerTeam || game.awayKey === playerTeam),
  );
  let target =
    mode === 'next'
      ? 1
      : mode === 'week'
        ? Math.min(5, remaining.length)
        : mode === 'month'
          ? monthSkipTarget(nextSchedule, playerTeam)
          : remaining.length;
  if (context.userGameLimit !== undefined) target = Math.min(target, context.userGameLimit);
  let skipped = 0;
  // A skip that reaches the user's last game (or one made after it) plays the rest of the
  // league too: the remaining days hold only other clubs' makeup games, and stopping before
  // them would leave the season unfinished with nothing left for the user to play.
  const finishesSeason = mode === 'season' || remaining.length <= target;
  // The day the user's last game fell on: the rest of that day's games are played too, so a
  // skip never leaves the league half a day behind (results and standings stay whole days).
  let lastDate: string | null = null;
  let pendingBreak = breakHook;
  let stop: SkipStop | null = null;
  for (let index = 0; index < nextSchedule.length; index += 1) {
    const game = nextSchedule[index] as ScheduleGame;
    if (!finishesSeason && skipped >= target && game.date !== lastDate) break;
    if (game.played) continue;
    // The rest of the last day is the other clubs' games only: the user's second game of a
    // doubleheader is the user's next game, to watch or manage like any other.
    if (
      !finishesSeason &&
      skipped >= target &&
      (game.homeKey === playerTeam || game.awayKey === playerTeam)
    )
      continue;
    if (game.date !== previousDate) {
      const stopped = context.stopAtDay?.({
        nextDate: game.date,
        schedule: nextSchedule,
        teams,
        seasonStats: running.season,
      });
      if (stopped) {
        stop = stopped;
        break;
      }
      runCheckpoints(game.date, game.date);
      if (context.farm)
        playFarmDay(
          teams,
          nextSchedule.filter((entry) => entry.date === game.date),
          context.farm,
          game.date,
          context.worldId ?? '',
        );
    }
    previousDate = game.date;
    if (pendingBreak && game.date >= pendingBreak.date) {
      pendingBreak.run({
        teams,
        seasonStats: running.snapshot(),
        schedule: nextSchedule,
      });
      pendingBreak = null;
    }
    manageActiveRosters(
      teams,
      [game.homeKey, game.awayKey],
      game.date,
      rosterReviews,
      manageUserRoster ? null : playerTeam,
      context.farm?.stats ?? null,
    );
    const playerGame = game.homeKey === playerTeam || game.awayKey === playerTeam;
    // Each game plays the plan with whoever is hurt, sent down or gone replaced, and the plan
    // carries from game to game: a week played at once fields exactly the lineups five
    // single games would.
    if (playerGame && plan) {
      const step = advanceLineupPlan(teams[playerTeam], plan, holds, {
        restoreInjured: context.restoreInjured,
      });
      plan = step.plan;
      lineup = step.lineup;
      holds = step.holds;
      lineupSubstitutions.push(...step.substitutions);
      lineupRestorations.push(...step.restorations);
    }
    const homePlan = pitcherPlan && game.homeKey === playerTeam ? pitcherPlan : null,
      awayPlan = pitcherPlan && game.awayKey === playerTeam ? pitcherPlan : null,
      // The season as it stands before this game: 習熟度 and the AI's pitching plans read it,
      // so they keep moving through a long skip as they do game by game. Live: it is read
      // only until this game's box score is built, and the game is added after that.
      seasonStatsBeforeThisGame = running.season,
      result = simulateGame(
        game.homeKey,
        game.awayKey,
        teams,
        game.homeKey === playerTeam ? lineup : null,
        game.awayKey === playerTeam ? lineup : null,
        nextRotations[game.homeKey] || 0,
        nextRotations[game.awayKey] || 0,
        seasonStatsBeforeThisGame,
        homePlan,
        awayPlan,
        game.date,
        'regular',
        {
          ...(userTactics
            ? {
                homeTactics: game.homeKey === playerTeam ? userTactics : null,
                awayTactics: game.awayKey === playerTeam ? userTactics : null,
              }
            : {}),
          // One rule for every club and every way of advancing: a catcher who has started
          // five straight sits when a healthy backup is there, and so does a tired regular
          // (休養日) when someone can play his position.
          allowCatcherRest: true,
          restDays: true,
          ...(playerGame && managedChoices
            ? {
                manager: {
                  teamKey: playerTeam,
                  choices: managedChoices,
                  ...(context.managerFrequency ? { frequency: context.managerFrequency } : {}),
                },
              }
            : {}),
        },
      );
    if (playerGame) managedChoices = null;
    let postGameEvents = result.postGameEvents;
    if (context.clubFacilities && postGameEvents?.injuries.length) {
      const mitigated = applyMedicalInjuryMitigation(postGameEvents, teams, context.clubFacilities);
      for (const key of [game.homeKey, game.awayKey]) teams[key] = mitigated.teams[key];
      postGameEvents = mitigated.events;
    }
    nextSchedule[index] = { ...game, played: true, hs: result.score.home, as: result.score.away };
    narrativeEvents.push(
      ...narrativeEventsFromPostGame(game.id, game.date, postGameEvents, seasonStatsBeforeThisGame),
    );
    const box = buildGameBoxScore(
      result,
      game.id,
      game.date,
      Number(game.date.slice(0, 4)),
      seasonStatsBeforeThisGame,
    );
    running.add(result);
    gameSummaries[game.id] = toSummary(box);
    allGameBoxes.push(box);
    if (playerGame || isNotableGame(box)) gameBoxScores[game.id] = box;
    if (playerGame) {
      playLogs[game.id] = buildPlayLog(game.id, game.date, result);
      distributedStats = accumulateStats(result, playerTeam, distributedStats);
      skipped += 1;
      if (skipped >= target) lastDate = game.date;
    }
    nextRotations[game.homeKey] = (nextRotations[game.homeKey] || 0) + 1;
    nextRotations[game.awayKey] = (nextRotations[game.awayKey] || 0) + 1;
  }
  // A run that finishes the season closes any checkpoint no later game crossed.
  if (nextSchedule.every((game) => game.played) && previousDate) runCheckpoints(null, previousDate);
  return {
    sched: nextSchedule,
    rotN: nextRotations,
    distStats: distributedStats,
    leagueDistStats: running.run,
    gameSummaries,
    gameBoxScores,
    narrativeEvents,
    playLogs,
    allGameBoxes,
    midSeasonShifts,
    userLineup: plan,
    lineupHolds: holds,
    lineupSubstitutions,
    lineupRestorations,
    stop,
  };
}
