/** The season in progress: its schedule, standings, notices and running ledgers. */
import {
  MONTHLY_MVP_PERIODS,
  foldGamesIntoMvpPeriods,
  pruneFinishedMvpPeriods,
} from '../../../engine';
import type {
  FarmLedger,
  FarmLine,
  FarmStats,
  GameBoxScore,
  GamePlayLog,
  MvpPeriodAggregate,
  MvpPeriodTotals,
  PeriodBatterAgg,
  PeriodPitcherAgg,
  RandomState,
  ScheduleGame,
  StandingRecord,
  StreakEntry,
  StreakLedger,
  TeamKey,
} from '../../../engine';
import type { MatchupLedger, MatchupTally } from '../../matchups';
import { teamKeys, type AnnouncedPace, type Notice } from '../types';
import { isRecord, isValidTeamKey } from './shapes';

export const migrateSchedule = (schedule: ScheduleGame[] | undefined): ScheduleGame[] =>
  Array.isArray(schedule)
    ? schedule.map((game) => ({
        ...game,
        originalDate: game.originalDate ?? game.date,
        postponedFrom: game.postponedFrom ?? null,
        doubleHeaderGame:
          game.doubleHeaderGame === 1 || game.doubleHeaderGame === 2 ? game.doubleHeaderGame : null,
      }))
    : [];

function isValidStandingRecord(value: unknown): value is StandingRecord {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<StandingRecord>;
  return (
    typeof raw.w === 'number' &&
    typeof raw.l === 'number' &&
    typeof raw.d === 'number' &&
    typeof raw.rs === 'number' &&
    typeof raw.ra === 'number' &&
    typeof raw.g === 'number'
  );
}

export function migrateStandings(
  value: unknown,
  fallback: () => Record<TeamKey, StandingRecord>,
): Record<TeamKey, StandingRecord> {
  if (!value || typeof value !== 'object') return fallback();
  const raw = value as Record<string, unknown>;
  if (!teamKeys.every((teamKey) => isValidStandingRecord(raw[teamKey]))) return fallback();
  return raw as Record<TeamKey, StandingRecord>;
}

export function migrateNotices(value: unknown): Notice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap<Notice>((candidate, index) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<Notice>;
    if (typeof raw.title !== 'string' || typeof raw.body !== 'string') return [];
    const tone =
      raw.tone === 'good' || raw.tone === 'warn' || raw.tone === 'info' ? raw.tone : undefined;
    const kind =
      raw.kind === 'system' ||
      raw.kind === 'awakening' ||
      raw.kind === 'growth' ||
      raw.kind === 'game' ||
      raw.kind === 'achievement' ||
      raw.kind === 'race'
        ? raw.kind
        : 'system';
    const teamKey =
      typeof raw.teamKey === 'string' && teamKeys.includes(raw.teamKey as TeamKey)
        ? (raw.teamKey as TeamKey)
        : undefined;
    const date = typeof raw.date === 'string' ? raw.date : undefined;
    return [
      {
        id:
          typeof raw.id === 'string' && raw.id.length > 0
            ? raw.id
            : `legacy:${index}:${date ?? 'unknown'}:${raw.title}`,
        title: raw.title,
        body: raw.body,
        tone,
        date,
        kind,
        playerId: typeof raw.playerId === 'string' ? raw.playerId : undefined,
        teamKey,
        gameId: typeof raw.gameId === 'string' ? raw.gameId : undefined,
      },
    ];
  });
}

/** The season's announced pace notices; an older save starts from those still listed
 * (paceNoticeId: `pace:<year>:<player>:<metric>`). */
export function migrateAnnouncedPace(
  value: unknown,
  notices: unknown,
  year: number,
): AnnouncedPace {
  const raw = value && typeof value === 'object' ? (value as Partial<AnnouncedPace>) : null;
  if (raw && Number.isInteger(raw.year) && Array.isArray(raw.ids))
    return {
      year: raw.year as number,
      ids: [...new Set(raw.ids.filter((id): id is string => typeof id === 'string'))],
    };
  const listed = Array.isArray(notices) ? notices : [];
  const ids = listed.flatMap((notice: unknown) => {
    const id = notice && typeof notice === 'object' ? (notice as { id?: unknown }).id : null;
    return typeof id === 'string' && id.startsWith(`pace:${year}:`) ? [id] : [];
  });
  return { year, ids: [...new Set(ids)] };
}

export function migratePlayLogs(value: unknown): Record<string, GamePlayLog> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([, log]) => {
      const raw = log as Partial<GamePlayLog> | null;
      return (
        raw !== null &&
        typeof raw === 'object' &&
        typeof raw.gameId === 'string' &&
        typeof raw.date === 'string' &&
        Array.isArray(raw.halves)
      );
    }),
  ) as Record<string, GamePlayLog>;
}

const BATTER_AGG_FIELDS = ['g', 'ab', 'h', 'd', 't', 'hr', 'rbi', 'bb', 'hbp', 'sf', 'sb'] as const;
const PITCHER_AGG_FIELDS = ['g', 'w', 'l', 'sv', 'hld', 'ip3', 'er', 'k', 'h', 'bb'] as const;

function migratePeriodLines<T extends PeriodBatterAgg | PeriodPitcherAgg>(
  value: unknown,
  fields: readonly string[],
): Record<string, T> {
  const lines: Record<string, T> = {};
  if (!isRecord(value)) return lines;
  for (const [id, candidate] of Object.entries(value)) {
    if (!isRecord(candidate)) continue;
    if (typeof candidate.playerName !== 'string' || !isValidTeamKey(candidate.teamKey)) continue;
    if (!fields.every((field) => Number.isFinite(candidate[field]))) continue;
    const line: Record<string, unknown> = {
      playerId: id,
      playerName: candidate.playerName,
      teamKey: candidate.teamKey,
    };
    for (const field of fields) line[field] = Number(candidate[field]);
    lines[id] = line as unknown as T;
  }
  return lines;
}

/** The saved period totals, or (on saves before them) the ones the kept box scores give. */
export function migrateMvpPeriodStats(
  value: unknown,
  year: number,
  schedule: readonly ScheduleGame[],
  boxScores: Record<string, GameBoxScore>,
): MvpPeriodAggregate {
  if (isRecord(value) && value.year === year && isRecord(value.periods)) {
    const periods: MvpPeriodAggregate['periods'] = {};
    for (const period of MONTHLY_MVP_PERIODS) {
      const totals = value.periods[period];
      if (!isRecord(totals)) continue;
      periods[period] = {
        batters: migratePeriodLines<PeriodBatterAgg>(totals.batters, BATTER_AGG_FIELDS),
        pitchers: migratePeriodLines<PeriodPitcherAgg>(totals.pitchers, PITCHER_AGG_FIELDS),
      } satisfies MvpPeriodTotals;
    }
    return { year, periods };
  }
  const kept = Object.values(boxScores).filter((box) => box.seasonYear === year);
  return pruneFinishedMvpPeriods(foldGamesIntoMvpPeriods(null, year, kept), schedule);
}

const FARM_BATTING_FIELDS = [
  'g',
  'pa',
  'ab',
  'h',
  'd',
  't',
  'hr',
  'r',
  'rbi',
  'bb',
  'hbp',
  'k',
  'sb',
  'sf',
] as const;
const FARM_PITCHING_FIELDS = [
  'g',
  'gs',
  'w',
  'l',
  'sv',
  'ip3',
  'bf',
  'h',
  'hr',
  'bb',
  'k',
  'r',
  'er',
] as const;
const isSaveDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The season's farm ledger; lines that do not read as one are dropped. */
export function migrateFarmLedger(value: unknown): { farm?: FarmLedger } {
  if (!isRecord(value) || !isRecord(value.stats)) return {};
  const stats: FarmStats = {};
  for (const [id, raw] of Object.entries(value.stats)) {
    if (!isRecord(raw)) continue;
    const fields =
      raw.type === 'bat' ? FARM_BATTING_FIELDS : raw.type === 'pit' ? FARM_PITCHING_FIELDS : null;
    if (!fields || !fields.every((field) => Number.isFinite(raw[field]))) continue;
    const line = Object.fromEntries([
      ['type', raw.type],
      ...fields.map((field) => [field, Math.max(0, Number(raw[field]))]),
      ...(isSaveDate(raw.last) ? [['last', raw.last]] : []),
      ...(isSaveDate(raw.lastStart) ? [['lastStart', raw.lastStart]] : []),
    ]);
    stats[id] = line as unknown as FarmLine;
  }
  return { farm: { through: isSaveDate(value.through) ? value.through : null, stats } };
}

/** A saved random stream: three whole numbers in range, or nothing (a fresh stream). */
export function migrateRandomState(value: unknown): { rng?: RandomState } {
  if (!isRecord(value)) return {};
  const word = (raw: unknown) =>
    typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 0xffffffff;
  if (!word(value.seed) || !word(value.state)) return {};
  if (typeof value.uidCount !== 'number' || !Number.isInteger(value.uidCount) || value.uidCount < 0)
    return {};
  return {
    rng: { seed: value.seed as number, state: value.state as number, uidCount: value.uidCount },
  };
}

/** The season's streak ledger; entries that do not read as one are dropped. */
export function migrateStreakLedger(value: unknown): { streaks?: StreakLedger } {
  if (!isRecord(value) || typeof value.year !== 'number') return {};
  const book = (raw: unknown): Record<string, StreakEntry> => {
    if (!isRecord(raw)) return {};
    const entries: Record<string, StreakEntry> = {};
    for (const [id, entry] of Object.entries(raw)) {
      if (
        !isRecord(entry) ||
        typeof entry.playerName !== 'string' ||
        !isValidTeamKey(entry.teamKey) ||
        typeof entry.count !== 'number' ||
        !(entry.count > 0) ||
        !isSaveDate(entry.since) ||
        !isSaveDate(entry.last)
      )
        continue;
      entries[id] = {
        playerName: entry.playerName,
        teamKey: entry.teamKey,
        count: entry.count,
        since: entry.since,
        last: entry.last,
      };
    }
    return entries;
  };
  return {
    streaks: {
      year: value.year,
      hitting: book(value.hitting),
      hitless: book(value.hitless),
      scoreless: book(value.scoreless),
    },
  };
}

/** The season's batter-by-pitcher ledger: pairs that are not six counts are dropped. */
export function migrateMatchupLedger(value: unknown): { matchups?: MatchupLedger } {
  if (!isRecord(value) || typeof value.year !== 'number' || !isRecord(value.pairs)) return {};
  const pairs: Record<string, MatchupTally> = {};
  for (const [key, tally] of Object.entries(value.pairs))
    if (
      Array.isArray(tally) &&
      tally.length === 6 &&
      tally.every((count) => typeof count === 'number' && Number.isFinite(count) && count >= 0)
    )
      pairs[key] = tally as MatchupTally;
  return { matchups: { year: value.year, pairs } };
}

export function migrateRosterReviewDates(value: unknown): {
  rosterReviewDates?: Partial<Record<TeamKey, string>>;
} {
  if (!isRecord(value)) return {};
  const dates = Object.fromEntries(
    Object.entries(value).filter(
      ([key, date]) =>
        isValidTeamKey(key) && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date),
    ),
  ) as Partial<Record<TeamKey, string>>;
  return Object.keys(dates).length ? { rosterReviewDates: dates } : {};
}
