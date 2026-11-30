import { TINFO } from '../data';
import {
  ALL_STAR_BALLOT_CATEGORIES,
  type AllStarBallot,
  type AllStarGameRecord,
  type AllStarMvp,
  type AllStarPosition,
  type AllStarRecord,
  type AllStarSelection,
  type AllStarTeamRecord,
  type BatterLine,
  type GameDecisions,
  type League,
  type PitcherLine,
  type TeamKey,
} from '../engine';

/**
 * Reading the All-Star history (GameSaveData.allStarHistory and each season chunk's
 * `allStar`) back from a save. Saves from before the All-Star game have none; a damaged
 * entry is dropped rather than failing the load.
 */

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const teamKey = (value: unknown): TeamKey | null =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(TINFO, value)
    ? (value as TeamKey)
    : null;
const league = (value: unknown): League | null =>
  value === 'central' || value === 'pacific' ? value : null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const POSITIONS = new Set<string>([
  ...ALL_STAR_BALLOT_CATEGORIES,
  '左翼手',
  '中堅手',
  '右翼手',
  '先発',
  'リリーフ',
  'クローザー',
]);
const KINDS = new Set(['fan', 'players', 'manager']);

function migrateSelection(value: unknown): AllStarSelection | null {
  if (!isObject(value)) return null;
  const playerId = text(value.playerId);
  const name = text(value.name);
  const club = teamKey(value.teamKey);
  if (!playerId || name === null || !club) return null;
  if (!KINDS.has(String(value.kind)) || !POSITIONS.has(String(value.position))) return null;
  return {
    playerId,
    name,
    teamKey: club,
    kind: value.kind as AllStarSelection['kind'],
    position: value.position as AllStarPosition,
    isPitcher: value.isPitcher === true,
    ...(typeof value.votes === 'number' ? { votes: count(value.votes) } : {}),
  };
}

function migrateBallot(value: unknown): AllStarBallot | null {
  if (!isObject(value)) return null;
  const category = ALL_STAR_BALLOT_CATEGORIES.find((entry) => entry === value.category);
  if (!category) return null;
  return {
    category,
    winners: Math.max(1, Math.round(count(value.winners)) || 1),
    entries: list(value.entries).flatMap((candidate) => {
      if (!isObject(candidate)) return [];
      const playerId = text(candidate.playerId);
      const name = text(candidate.name);
      const club = teamKey(candidate.teamKey);
      return playerId && name !== null && club
        ? [{ playerId, name, teamKey: club, votes: count(candidate.votes) }]
        : [];
    }),
  };
}

function migrateTeam(value: unknown): AllStarTeamRecord {
  const raw = isObject(value) ? value : {};
  return {
    ballot: list(raw.ballot).flatMap((entry) => migrateBallot(entry) ?? []),
    roster: list(raw.roster).flatMap((entry) => migrateSelection(entry) ?? []),
  };
}

const BATTER_COUNTS = [
  'ab',
  'r',
  'h',
  'd',
  't',
  'hr',
  'rbi',
  'bb',
  'hbp',
  'k',
  'sb',
  'cs',
  'sh',
  'sf',
  'gdp',
  'e',
  'seasonAvgAfter',
  'seasonHrAfter',
  'seasonRbiAfter',
] as const;
const PITCHER_COUNTS = [
  'appearanceOrder',
  'ip3',
  'pitches',
  'battersFaced',
  'h',
  'hr',
  'bb',
  'hbp',
  'k',
  'r',
  'er',
  'seasonWAfter',
  'seasonLAfter',
  'seasonSvAfter',
  'seasonHldAfter',
  'seasonEraAfter',
] as const;
const POSITION_OF_LINE = new Set([
  '捕手',
  '一塁手',
  '二塁手',
  '三塁手',
  '遊撃手',
  '左翼手',
  '中堅手',
  '右翼手',
  'DH',
]);

function migrateBatterLine(value: unknown): BatterLine | null {
  if (!isObject(value)) return null;
  const playerId = text(value.playerId);
  const name = text(value.name);
  const club = teamKey(value.teamKey);
  if (!playerId || name === null || !club) return null;
  const line = {
    playerId,
    name,
    teamKey: club,
    battingOrder: count(value.battingOrder),
    position: POSITION_OF_LINE.has(String(value.position))
      ? (value.position as BatterLine['position'])
      : null,
  } as BatterLine;
  for (const key of BATTER_COUNTS) line[key] = count(value[key]);
  return line;
}

function migratePitcherLine(value: unknown): PitcherLine | null {
  if (!isObject(value)) return null;
  const playerId = text(value.playerId);
  const name = text(value.name);
  const club = teamKey(value.teamKey);
  if (!playerId || name === null || !club) return null;
  const decision = ['W', 'L', 'S', 'H'].includes(String(value.decision))
    ? (value.decision as PitcherLine['decision'])
    : null;
  const line = {
    playerId,
    name,
    teamKey: club,
    role: value.role === 'start' ? 'start' : 'relief',
    decision,
  } as PitcherLine;
  for (const key of PITCHER_COUNTS) line[key] = count(value[key]);
  return line;
}

function migrateDecisions(value: unknown): GameDecisions {
  const raw = isObject(value) ? value : {};
  return {
    winnerId: text(raw.winnerId),
    winnerText: text(raw.winnerText),
    loserId: text(raw.loserId),
    loserText: text(raw.loserText),
    saveId: text(raw.saveId),
    saveText: text(raw.saveText),
  };
}

function migrateMvp(value: unknown): AllStarMvp | null {
  if (!isObject(value)) return null;
  const playerId = text(value.playerId);
  const name = text(value.name);
  const club = teamKey(value.teamKey);
  if (!playerId || name === null || !club) return null;
  return {
    playerId,
    name,
    teamKey: club,
    league: league(value.league) ?? TINFO[club].lg,
    summary: text(value.summary) ?? '',
  };
}

function migrateGame(value: unknown): AllStarGameRecord | null {
  if (!isObject(value)) return null;
  const date = text(value.date);
  const venue = teamKey(value.venue);
  const home = league(value.home);
  const away = league(value.away);
  if (!date || !venue || !home || !away || home === away) return null;
  const inning = (score: unknown): number | null =>
    typeof score === 'number' && Number.isFinite(score) ? score : null;
  return {
    number: Math.max(1, Math.round(count(value.number)) || 1),
    date,
    venue,
    home,
    away,
    homeScore: count(value.homeScore),
    awayScore: count(value.awayScore),
    homeHits: count(value.homeHits),
    awayHits: count(value.awayHits),
    homeErrors: count(value.homeErrors),
    awayErrors: count(value.awayErrors),
    innings: list(value.innings).map((entry) => ({
      home: isObject(entry) ? inning(entry.home) : null,
      away: isObject(entry) ? (inning(entry.away) ?? 0) : 0,
    })),
    decisions: migrateDecisions(value.decisions),
    batterLines: list(value.batterLines).flatMap((entry) => migrateBatterLine(entry) ?? []),
    pitcherLines: list(value.pitcherLines).flatMap((entry) => migratePitcherLine(entry) ?? []),
    highlights: list(value.highlights).filter(
      (entry): entry is string => typeof entry === 'string',
    ),
    mvp: migrateMvp(value.mvp),
  };
}

/** One year's All-Star record, or null when it is unreadable. */
export function migrateAllStarRecord(value: unknown): AllStarRecord | null {
  if (!isObject(value) || !Number.isInteger(value.year)) return null;
  const leagues = isObject(value.leagues) ? value.leagues : {};
  return {
    year: value.year as number,
    leagues: { central: migrateTeam(leagues.central), pacific: migrateTeam(leagues.pacific) },
    games: list(value.games).flatMap((entry) => migrateGame(entry) ?? []),
  };
}

/** A season chunk's All-Star record, when it has a readable one for that year. */
export function seasonAllStar(value: unknown, year: number): { allStar?: AllStarRecord } {
  const record = value === undefined ? null : migrateAllStarRecord(value);
  return record?.year === year ? { allStar: record } : {};
}

/** The All-Star history, one record per year (the first kept), oldest first. */
export function migrateAllStarHistory(value: unknown): AllStarRecord[] {
  const byYear = new Map<number, AllStarRecord>();
  for (const entry of list(value)) {
    const record = migrateAllStarRecord(entry);
    if (record && !byYear.has(record.year)) byYear.set(record.year, record);
  }
  return [...byYear.values()].sort((first, second) => first.year - second.year);
}
