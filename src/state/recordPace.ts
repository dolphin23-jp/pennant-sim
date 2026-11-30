import { CENTRAL } from '../data';
import { qualifiesForRate, STATS_QUALIFICATION } from '../engine';
import type {
  AccumulatedStats,
  PlayerStats,
  StandingRecord,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from '../engine';

/**
 * シーズン記録ペース and 三冠王争い: who is on course for an all-time single-season record,
 * and who leads two of the three crown categories. Built from the saved facts each time;
 * nothing here is stored and nothing draws a random number.
 */

/**
 * Pace is too noisy before this many team games. Against a record book generated on the live
 * engine, a first season from 30 games put about 39 players on record pace (each announced
 * once for the user's club and 推し選手), and only 2.7 of them finished within 5% of the record;
 * from 50 games it is about 23, with the same near-misses and record-breakers (10 new worlds).
 */
export const PACE_MIN_TEAM_GAMES = 50;
/** Shown, and announced once, from this share of the record. */
export const PACE_SHARE = 0.9;
/** The 三冠王争い reads standings, not a projection, so it starts earlier. */
export const CROWN_RACE_MIN_TEAM_GAMES = 30;

interface CountingMetric {
  key: string;
  kind: 'bat' | 'pit';
  label: string;
  unit: string;
}

const COUNTING_METRICS: CountingMetric[] = [
  { key: 'hr', kind: 'bat', label: '本塁打', unit: '本塁打' },
  { key: 'h', kind: 'bat', label: '安打', unit: '安打' },
  { key: 'rbi', kind: 'bat', label: '打点', unit: '打点' },
  { key: 'sb', kind: 'bat', label: '盗塁', unit: '盗塁' },
  { key: 'w', kind: 'pit', label: '勝利', unit: '勝' },
  { key: 'k', kind: 'pit', label: '奪三振', unit: '奪三振' },
  { key: 'sv', kind: 'pit', label: 'セーブ', unit: 'セーブ' },
  { key: 'hld', kind: 'pit', label: 'ホールド', unit: 'ホールド' },
];

/** Rate records are only news at extreme values, and only for qualified players. */
const RATE_METRICS = [
  {
    key: 'avg',
    kind: 'bat' as const,
    label: '打率',
    /** Higher is better; within this of the record, and at least `floor`. */
    margin: 0.01,
    floor: 0.36,
    better: (value: number, than: number) => value > than,
    value: (stats: PlayerStats) =>
      stats.type === 'bat' && stats.ab > 0 ? stats.h / stats.ab : null,
    format: (value: number) => value.toFixed(3).replace(/^0/, ''),
  },
  {
    key: 'era',
    kind: 'pit' as const,
    label: '防御率',
    margin: 0.2,
    floor: 1.5,
    better: (value: number, than: number) => value < than,
    value: (stats: PlayerStats) =>
      stats.type === 'pit' && stats.ip3 > 0 ? (stats.er * 27) / stats.ip3 : null,
    format: (value: number) => value.toFixed(2),
  },
];

const countOf = (stats: PlayerStats | undefined, key: string): number => {
  const value = stats ? (stats as unknown as Record<string, unknown>)[key] : undefined;
  return typeof value === 'number' ? value : 0;
};

export interface SeasonRecordMark {
  value: number;
  holderName: string;
  year: number;
}

export type SeasonRecordBook = Record<string, SeasonRecordMark>;

const recordBookCache = new WeakMap<YearlyPlayerRecords, SeasonRecordBook>();

/** The best completed season ever for each watched metric (rates among qualified seasons). */
export function seasonRecordBook(yearlyStats: YearlyPlayerRecords): SeasonRecordBook {
  const cached = recordBookCache.get(yearlyStats);
  if (cached) return cached;
  const book: SeasonRecordBook = {};
  const consider = (
    key: string,
    value: number,
    holderName: string,
    year: number,
    better: (a: number, b: number) => boolean,
  ) => {
    const current = book[key];
    if (!current || better(value, current.value)) book[key] = { value, holderName, year };
  };
  for (const [yearKey, records] of Object.entries(yearlyStats)) {
    const year = Number(yearKey);
    for (const record of records) {
      for (const metric of COUNTING_METRICS)
        if (record.stats.type === metric.kind)
          consider(
            metric.key,
            countOf(record.stats, metric.key),
            record.playerName,
            year,
            (a, b) => a > b,
          );
      for (const metric of RATE_METRICS) {
        if (record.stats.type !== metric.kind) continue;
        if (!qualifiesForRate(record.stats, STATS_QUALIFICATION.fullSeasonTeamGames)) continue;
        const value = metric.value(record.stats);
        if (value !== null) consider(metric.key, value, record.playerName, year, metric.better);
      }
    }
  }
  recordBookCache.set(yearlyStats, book);
  return book;
}

export interface SeasonPaceEntry {
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  metric: string;
  label: string;
  /** A batting average or ERA rather than a counting stat. */
  rate: boolean;
  /** e.g. "38本塁打" or ".384". */
  currentText: string;
  /** e.g. "56本塁打" while the season is under way; null for rates and a finished season. */
  paceText: string | null;
  recordText: string;
  record: SeasonRecordMark;
  /** How close to the record: pace (or rate) over the record, above 1 when ahead. */
  share: number;
  teamGames: number;
}

export interface PaceSource {
  teams: Teams | null;
  standings: Record<TeamKey, StandingRecord>;
  leagueAccumulated: AccumulatedStats;
  yearlyStats: YearlyPlayerRecords;
}

/**
 * Players on course for a single-season record: from PACE_MIN_TEAM_GAMES club games, a
 * counting stat whose pace over a full season reaches PACE_SHARE of the record, or a
 * qualified batting average or ERA within reach of the best ever. Closest first.
 */
export function buildSeasonPaceWatch(source: PaceSource): SeasonPaceEntry[] {
  if (!source.teams) return [];
  const book = seasonRecordBook(source.yearlyStats);
  const fullSeason = STATS_QUALIFICATION.fullSeasonTeamGames;
  const entries: SeasonPaceEntry[] = [];
  for (const [teamKey, team] of Object.entries(source.teams) as Array<[TeamKey, Teams[TeamKey]]>) {
    const teamGames = source.standings[teamKey]?.g ?? 0;
    if (teamGames < PACE_MIN_TEAM_GAMES) continue;
    const remainingShare = fullSeason / Math.max(teamGames, 1);
    for (const player of [...team.fielders, ...team.pitchers]) {
      const stats = source.leagueAccumulated[player.id];
      if (!stats) continue;
      for (const metric of COUNTING_METRICS) {
        if (stats.type !== metric.kind) continue;
        const record = book[metric.key];
        const current = countOf(stats, metric.key);
        if (!record || record.value <= 0 || current <= 0) continue;
        const pace = Math.round(teamGames >= fullSeason ? current : current * remainingShare);
        if (pace < record.value * PACE_SHARE) continue;
        entries.push({
          playerId: player.id,
          playerName: player.name,
          teamKey,
          metric: metric.key,
          label: metric.label,
          rate: false,
          currentText: `${current}${metric.unit}`,
          paceText: teamGames >= fullSeason ? null : `${pace}${metric.unit}`,
          recordText: `${record.value}${metric.unit}`,
          record,
          share: pace / record.value,
          teamGames,
        });
      }
      for (const metric of RATE_METRICS) {
        if (stats.type !== metric.kind || !qualifiesForRate(stats, teamGames)) continue;
        const record = book[metric.key];
        const value = metric.value(stats);
        if (!record || value === null) continue;
        const nearRecord =
          metric.key === 'era'
            ? value <= Math.min(metric.floor, record.value + metric.margin)
            : value >= Math.max(metric.floor, record.value - metric.margin);
        if (!nearRecord) continue;
        entries.push({
          playerId: player.id,
          playerName: player.name,
          teamKey,
          metric: metric.key,
          label: metric.label,
          rate: true,
          currentText: metric.format(value),
          paceText: null,
          recordText: metric.format(record.value),
          record,
          share: metric.key === 'era' ? record.value / Math.max(value, 0.01) : value / record.value,
          teamGames,
        });
      }
    }
  }
  return entries.sort((first, second) => second.share - first.share);
}

// ---------------------------------------------------------------------------------------
// 三冠王争い

interface CrownCategory {
  label: string;
  /** Higher is better unless `ascending`. */
  value(stats: PlayerStats): number | null;
  ascending?: boolean;
  rate?: boolean;
  format(value: number): string;
}

const BATTING_CROWN: CrownCategory[] = [
  {
    label: '打率',
    rate: true,
    value: (stats) => (stats.type === 'bat' && stats.ab > 0 ? stats.h / stats.ab : null),
    format: (value) => value.toFixed(3).replace(/^0/, ''),
  },
  {
    label: '本塁打',
    value: (stats) => (stats.type === 'bat' ? stats.hr : null),
    format: (value) => String(value),
  },
  {
    label: '打点',
    value: (stats) => (stats.type === 'bat' ? stats.rbi : null),
    format: (value) => String(value),
  },
];

const PITCHING_CROWN: CrownCategory[] = [
  {
    label: '勝利',
    value: (stats) => (stats.type === 'pit' ? stats.w : null),
    format: (value) => String(value),
  },
  {
    label: '防御率',
    rate: true,
    ascending: true,
    value: (stats) => (stats.type === 'pit' && stats.ip3 > 0 ? (stats.er * 27) / stats.ip3 : null),
    format: (value) => value.toFixed(2),
  },
  {
    label: '奪三振',
    value: (stats) => (stats.type === 'pit' ? stats.k : null),
    format: (value) => String(value),
  },
];

export interface CrownRaceCategory {
  label: string;
  rank: number;
  valueText: string;
  /** Behind the leader, e.g. "1差" or ".004差"; null when leading. */
  gapText: string | null;
}

export interface CrownRaceEntry {
  league: 'central' | 'pacific';
  crown: '三冠王' | '投手三冠';
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  categories: CrownRaceCategory[];
}

const EPSILON = 1e-9;

function gapText(category: CrownCategory, leader: number, value: number): string {
  const gap = Math.abs(leader - value);
  if (!category.rate) return `${Math.round(gap)}差`;
  const text = category.ascending ? gap.toFixed(2) : gap.toFixed(3).replace(/^0/, '');
  // Behind by less than the last shown digit.
  return Number(text) === 0 ? '僅差' : `${text}差`;
}

/**
 * Players leading two of the three categories of a crown and in the top three of the
 * third, from CROWN_RACE_MIN_TEAM_GAMES club games. Rates count only for qualified players.
 */
export function buildCrownRace(source: PaceSource): CrownRaceEntry[] {
  if (!source.teams) return [];
  const entries: CrownRaceEntry[] = [];
  for (const league of ['central', 'pacific'] as const) {
    const teamKeys = (Object.keys(source.teams) as TeamKey[]).filter(
      (teamKey) => (CENTRAL as readonly TeamKey[]).includes(teamKey) === (league === 'central'),
    );
    if (
      teamKeys.every((teamKey) => (source.standings[teamKey]?.g ?? 0) < CROWN_RACE_MIN_TEAM_GAMES)
    )
      continue;
    const players = teamKeys.flatMap((teamKey) =>
      [...source.teams![teamKey].fielders, ...source.teams![teamKey].pitchers].map((player) => ({
        player,
        teamKey,
        stats: source.leagueAccumulated[player.id],
        teamGames: source.standings[teamKey]?.g ?? 0,
      })),
    );
    for (const [crown, categories] of [
      ['三冠王', BATTING_CROWN],
      ['投手三冠', PITCHING_CROWN],
    ] as const) {
      const ranked = categories.map((category) => {
        const values = players.flatMap(({ player, stats, teamGames }) => {
          if (!stats) return [];
          if (category.rate && !qualifiesForRate(stats, teamGames)) return [];
          const value = category.value(stats);
          return value === null ? [] : [{ playerId: player.id, value }];
        });
        const better = (a: number, b: number) =>
          category.ascending ? a < b - EPSILON : a > b + EPSILON;
        const leader = values.reduce<number | null>(
          (top, entry) => (top === null || better(entry.value, top) ? entry.value : top),
          null,
        );
        return { category, values, better, leader };
      });
      for (const { player, teamKey, stats } of players) {
        if (!stats) continue;
        const rows = ranked.map(({ category, values, better, leader }) => {
          const own = values.find((entry) => entry.playerId === player.id);
          if (!own || leader === null) return null;
          const rank = 1 + values.filter((entry) => better(entry.value, own.value)).length;
          return {
            label: category.label,
            rank,
            valueText: category.format(own.value),
            gapText: rank === 1 ? null : gapText(category, leader, own.value),
          };
        });
        if (rows.some((row) => row === null)) continue;
        const categoriesRanked = rows as CrownRaceCategory[];
        const leads = categoriesRanked.filter((row) => row.rank === 1).length;
        if (leads < 2 || categoriesRanked.some((row) => row.rank > 3)) continue;
        entries.push({
          league,
          crown,
          playerId: player.id,
          playerName: player.name,
          teamKey,
          categories: categoriesRanked,
        });
      }
    }
  }
  return entries;
}

/** The notice id for one player's pace in one metric and year: announced once. */
export const paceNoticeId = (year: number, playerId: string, metric: string): string =>
  `pace:${year}:${playerId}:${metric}`;

/** 「38本塁打（ペース56本塁打）」, 「打率.384」, or 「61本塁打」 once the season is over. */
export const paceText = (entry: SeasonPaceEntry): string => {
  if (entry.rate) return `${entry.label}${entry.currentText}`;
  return entry.paceText ? `${entry.currentText}（ペース${entry.paceText}）` : entry.currentText;
};

/** 「打率1位・本塁打1位・打点2位（1差）」. */
export const crownCategoriesText = (entry: CrownRaceEntry): string =>
  entry.categories
    .map(
      (category) =>
        `${category.label}${category.rank}位${category.gapText ? `（${category.gapText}）` : ''}`,
    )
    .join('・');
