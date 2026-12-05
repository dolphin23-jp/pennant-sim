/** The world's history: past seasons' records, titles, honors and achievements. */
import {
  GAME_FEAT_LABEL,
  MONTHLY_MVP_PERIODS,
  POSTSEASON_HONOR_IDS,
  REGULAR_SEASON_HONOR_IDS,
  dedupeAchievements,
  estimatedRuns,
  estimatedRunsAllowed,
} from '../../../engine';
import type {
  AccumulatedStats,
  AchievementEvent,
  AchievementFeatPrevious,
  MonthlyMvpPeriod,
  MonthlyMvpRecord,
  PlayerStats,
  PostseasonSeriesOutcome,
  RetiredJerseyRecord,
  SeasonHonorId,
  SeasonHonorRecord,
  SeasonTitleRecord,
  TeamKey,
  TeamStatLine,
  YearlyPlayerRecords,
} from '../../../engine';
import {
  teamKeys,
  type ChampionLineupEntry,
  type ChampionRecord,
  type GameSaveData,
} from '../types';
import { CENTRAL } from '../../../data';
import { isRecord, isValidTeamKey, migrateStatLine } from './shapes';

export function migrateYearlyStats(value: unknown): YearlyPlayerRecords {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const output: YearlyPlayerRecords = {};
  for (const [year, entries] of Object.entries(value)) {
    if (!Array.isArray(entries)) continue;
    output[year] = entries.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const record = entry as Record<string, unknown>;
      if (
        typeof record.playerId !== 'string' ||
        typeof record.playerName !== 'string' ||
        typeof record.year !== 'number' ||
        typeof record.age !== 'number' ||
        typeof record.teamKey !== 'string' ||
        !teamKeys.includes(record.teamKey as TeamKey) ||
        typeof record.teamName !== 'string' ||
        typeof record.teamAbbreviation !== 'string' ||
        typeof record.isPitcher !== 'boolean' ||
        typeof record.ovr !== 'number' ||
        !record.params ||
        typeof record.params !== 'object' ||
        !record.stats ||
        typeof record.stats !== 'object'
      ) {
        return [];
      }
      const stats = migrateStatLine(record.stats);
      if (!stats) return [];
      return [{ ...record, stats } as unknown as YearlyPlayerRecords[string][number]];
    });
  }
  return output;
}

/**
 * The generated pre-game history once left runs out of its seasons: batting lines with home
 * runs and no runs, pitching lines with earned runs and no runs allowed. Live play can produce
 * neither (a home run is a run; earned runs are runs), so only those generated seasons match.
 * They get the generator's own estimate, without randomness (estimatedRuns from the rest of the
 * batting line, estimatedRunsAllowed from earned runs), and each player's career lines take
 * the same difference, so career and season totals stay in step. A line it has filled in no
 * longer matches, so running it again changes nothing.
 */
export function withEstimatedRunsForGeneratedSeasons<
  T extends Pick<GameSaveData, 'yearlyStats' | 'careerAccumulated' | 'leagueCareerAccumulated'>,
>(data: T): T {
  const added = new Map<string, { type: PlayerStats['type']; runs: number }>();
  let yearlyStats: YearlyPlayerRecords | null = null;
  for (const [year, records] of Object.entries(data.yearlyStats)) {
    let changed: YearlyPlayerRecords[string] | null = null;
    records.forEach((record, index) => {
      const stats = record.stats;
      const runs =
        stats.type === 'bat'
          ? stats.r < stats.hr
            ? estimatedRuns(stats)
            : null
          : stats.r < stats.er
            ? estimatedRunsAllowed(stats.er)
            : null;
      if (runs === null || runs === stats.r) return;
      changed ??= [...records];
      changed[index] = { ...record, stats: { ...stats, r: runs } };
      const entry = added.get(record.playerId) ?? { type: stats.type, runs: 0 };
      if (entry.type === stats.type) entry.runs += runs - stats.r;
      added.set(record.playerId, entry);
    });
    if (changed) (yearlyStats ??= { ...data.yearlyStats })[year] = changed;
  }
  if (!yearlyStats) return data;
  const withRuns = (careers: AccumulatedStats): AccumulatedStats => {
    const next = { ...careers };
    for (const [playerId, entry] of added) {
      const line = next[playerId];
      if (line && line.type === entry.type) next[playerId] = { ...line, r: line.r + entry.runs };
    }
    return next;
  };
  return {
    ...data,
    yearlyStats,
    careerAccumulated: withRuns(data.careerAccumulated),
    leagueCareerAccumulated: withRuns(data.leagueCareerAccumulated),
  };
}

export function migrateAwardHistory(value: unknown): SeasonTitleRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<SeasonTitleRecord>;
    if (
      typeof raw.year !== 'number' ||
      (raw.league !== 'central' && raw.league !== 'pacific') ||
      typeof raw.titleId !== 'string' ||
      typeof raw.titleLabel !== 'string' ||
      typeof raw.playerId !== 'string' ||
      typeof raw.playerName !== 'string' ||
      typeof raw.teamKey !== 'string' ||
      !teamKeys.includes(raw.teamKey as TeamKey) ||
      typeof raw.value !== 'number' ||
      typeof raw.displayValue !== 'string'
    ) {
      return [];
    }
    return [raw as SeasonTitleRecord];
  });
}

const HONOR_IDS = new Set<string>([...REGULAR_SEASON_HONOR_IDS, ...POSTSEASON_HONOR_IDS]);

export function migrateHonorHistory(value: unknown): SeasonHonorRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<SeasonHonorRecord>;
    if (
      typeof raw.year !== 'number' ||
      (raw.league !== 'central' && raw.league !== 'pacific') ||
      !HONOR_IDS.has(String(raw.honorId)) ||
      (raw.position != null && typeof raw.position !== 'string') ||
      typeof raw.playerId !== 'string' ||
      typeof raw.playerName !== 'string' ||
      !teamKeys.includes(raw.teamKey as TeamKey) ||
      typeof raw.summary !== 'string'
    )
      return [];
    return [raw as SeasonHonorRecord];
  });
}

function migrateChampionLineup(value: unknown): ChampionLineupEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<ChampionLineupEntry>;
    if (
      typeof raw.playerId !== 'string' ||
      typeof raw.playerName !== 'string' ||
      typeof raw.pos !== 'string' ||
      typeof raw.isPitcher !== 'boolean'
    ) {
      return [];
    }
    return [
      {
        playerId: raw.playerId,
        playerName: raw.playerName,
        pos: raw.pos,
        isPitcher: raw.isPitcher,
      },
    ];
  });
  return entries.length ? entries : undefined;
}

function migrateTeamStatLine(value: unknown): TeamStatLine | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<TeamStatLine>;
  if (
    typeof raw.avg !== 'number' ||
    typeof raw.hr !== 'number' ||
    typeof raw.sb !== 'number' ||
    typeof raw.era !== 'number' ||
    typeof raw.k !== 'number'
  ) {
    return undefined;
  }
  return { avg: raw.avg, hr: raw.hr, sb: raw.sb, era: raw.era, k: raw.k };
}

function migrateChampionRecordSeries(
  value: unknown,
): { w: number; l: number; d: number } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<{ w: number; l: number; d: number }>;
  if (typeof raw.w !== 'number' || typeof raw.l !== 'number' || typeof raw.d !== 'number') {
    return undefined;
  }
  return { w: raw.w, l: raw.l, d: raw.d };
}

function migrateInterleagueRecord(value: unknown): ChampionRecord['interleague'] {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<NonNullable<ChampionRecord['interleague']>>;
  const series = migrateChampionRecordSeries(raw);
  if (!series || !isValidTeamKey(raw.champion)) return undefined;
  return { champion: raw.champion, ...series };
}

function migrateVacantHonors(value: unknown): SeasonHonorId[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = value.filter((id): id is SeasonHonorId => HONOR_IDS.has(String(id)));
  return ids.length ? ids : undefined;
}

const SERIES_IDS = new Set<string>([
  'centralFirst',
  'pacificFirst',
  'centralFinal',
  'pacificFinal',
  'japanSeries',
]);

function migrateSeriesOutcomes(value: unknown): PostseasonSeriesOutcome[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const outcomes = value.flatMap((candidate): PostseasonSeriesOutcome[] => {
    if (!isRecord(candidate)) return [];
    const { id, winner, loser, winnerWins, loserWins, advantageTo } = candidate;
    if (
      !SERIES_IDS.has(String(id)) ||
      !isValidTeamKey(winner) ||
      !isValidTeamKey(loser) ||
      typeof winnerWins !== 'number' ||
      typeof loserWins !== 'number'
    )
      return [];
    return [
      {
        id: id as PostseasonSeriesOutcome['id'],
        winner,
        loser,
        winnerWins,
        loserWins,
        ...(isValidTeamKey(advantageTo) ? { advantageTo } : {}),
      },
    ];
  });
  return outcomes.length ? outcomes : undefined;
}

export function migrateChampionHistory(value: unknown): ChampionRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<ChampionRecord>;
    if (typeof raw.year !== 'number' || !isValidTeamKey(raw.champion)) return [];
    // A runner-up from the champion's own league cannot have met it in the Japan Series:
    // early fictional histories drew one from any club, so it is not shown.
    const runnerUp =
      isValidTeamKey(raw.runnerUp) &&
      CENTRAL.includes(raw.runnerUp) !== CENTRAL.includes(raw.champion)
        ? raw.runnerUp
        : null;
    return [
      {
        year: raw.year,
        champion: raw.champion,
        runnerUp,
        keyBatters: Array.isArray(raw.keyBatters)
          ? raw.keyBatters.filter((entry): entry is string => typeof entry === 'string')
          : undefined,
        keyPitchers: Array.isArray(raw.keyPitchers)
          ? raw.keyPitchers.filter((entry): entry is string => typeof entry === 'string')
          : undefined,
        lineup: migrateChampionLineup(raw.lineup),
        teamStats: migrateTeamStatLine(raw.teamStats),
        record: migrateChampionRecordSeries(raw.record),
        interleague: migrateInterleagueRecord(raw.interleague),
        vacantHonors: migrateVacantHonors(raw.vacantHonors),
        series: migrateSeriesOutcomes(raw.series),
      },
    ];
  });
}

const FEAT_TYPES = new Set<string>(Object.keys(GAME_FEAT_LABEL));

function migrateAchievementFeat(value: unknown): AchievementEvent['feat'] | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<NonNullable<AchievementEvent['feat']>>;
  if (
    !FEAT_TYPES.has(String(raw.type)) ||
    typeof raw.gameId !== 'string' ||
    !isValidTeamKey(raw.opponentKey) ||
    typeof raw.occurrence !== 'number' ||
    typeof raw.playerCount !== 'number'
  )
    return undefined;
  const pitcherNames = Array.isArray(raw.pitcherNames)
    ? raw.pitcherNames.filter((name): name is string => typeof name === 'string')
    : undefined;
  const previous = raw.previous as Partial<AchievementFeatPrevious> | undefined;
  const validPrevious =
    previous &&
    typeof previous.playerName === 'string' &&
    isValidTeamKey(previous.teamKey) &&
    typeof previous.year === 'number' &&
    typeof previous.date === 'string'
      ? {
          playerName: previous.playerName,
          teamKey: previous.teamKey,
          year: previous.year,
          date: previous.date,
        }
      : null;
  return {
    type: raw.type as NonNullable<AchievementEvent['feat']>['type'],
    gameId: raw.gameId,
    opponentKey: raw.opponentKey,
    postseason: raw.postseason === true,
    occurrence: raw.occurrence,
    playerCount: raw.playerCount,
    ...(pitcherNames?.length ? { pitcherNames } : {}),
    ...(validPrevious ? { previous: validPrevious } : {}),
  };
}

const ACHIEVEMENT_KINDS = new Set<string>(['milestone', 'seasonRecord', 'careerRecord', 'feat']);

/** Records extended over several skips used to be appended once per skip; they load as
 * one entry each (see mergeAchievements). */
export function migrateAchievementHistory(value: unknown): AchievementEvent[] {
  if (!Array.isArray(value)) return [];
  const events = value.flatMap((candidate): AchievementEvent[] => {
    if (!candidate || typeof candidate !== 'object') return [];
    const raw = candidate as Partial<AchievementEvent>;
    if (
      typeof raw.id !== 'string' ||
      !ACHIEVEMENT_KINDS.has(String(raw.kind)) ||
      typeof raw.playerId !== 'string' ||
      typeof raw.playerName !== 'string' ||
      !isValidTeamKey(raw.teamKey) ||
      typeof raw.metricLabel !== 'string' ||
      typeof raw.value !== 'number' ||
      typeof raw.year !== 'number' ||
      typeof raw.date !== 'string'
    ) {
      return [];
    }
    const feat = raw.kind === 'feat' ? migrateAchievementFeat(raw.feat) : undefined;
    return [
      {
        id: raw.id,
        kind: raw.kind as AchievementEvent['kind'],
        playerId: raw.playerId,
        playerName: raw.playerName,
        teamKey: raw.teamKey,
        metricLabel: raw.metricLabel,
        value: raw.value,
        previousValue: typeof raw.previousValue === 'number' ? raw.previousValue : null,
        previousHolderName:
          typeof raw.previousHolderName === 'string' ? raw.previousHolderName : null,
        year: raw.year,
        date: raw.date,
        ...(feat ? { feat } : {}),
      },
    ];
  });
  return dedupeAchievements(events);
}

export function migrateRetiredNumbers(value: unknown): RetiredJerseyRecord[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const records = value.flatMap((candidate): RetiredJerseyRecord[] => {
    if (!isRecord(candidate)) return [];
    if (
      !isValidTeamKey(candidate.teamKey) ||
      typeof candidate.number !== 'number' ||
      typeof candidate.playerId !== 'string' ||
      typeof candidate.playerName !== 'string' ||
      typeof candidate.honoredYear !== 'number' ||
      typeof candidate.careerLine !== 'string' ||
      typeof candidate.reason !== 'string'
    ) {
      return [];
    }
    return [
      {
        teamKey: candidate.teamKey,
        number: candidate.number,
        playerId: candidate.playerId,
        playerName: candidate.playerName,
        isPitcher: Boolean(candidate.isPitcher),
        honoredYear: candidate.honoredYear,
        careerLine: candidate.careerLine,
        reason: candidate.reason,
      },
    ];
  });
  return records.length ? records : undefined;
}

export function migrateMonthlyMvpHistory(value: unknown): MonthlyMvpRecord[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const validPeriods = new Set<string>(MONTHLY_MVP_PERIODS);
  const records = value.flatMap((candidate): MonthlyMvpRecord[] => {
    if (!isRecord(candidate)) return [];
    if (
      typeof candidate.year !== 'number' ||
      typeof candidate.period !== 'string' ||
      !validPeriods.has(candidate.period) ||
      (candidate.league !== 'central' && candidate.league !== 'pacific') ||
      (candidate.kind !== 'bat' && candidate.kind !== 'pit') ||
      typeof candidate.playerId !== 'string' ||
      typeof candidate.playerName !== 'string' ||
      !isValidTeamKey(candidate.teamKey) ||
      typeof candidate.summary !== 'string'
    ) {
      return [];
    }
    return [
      {
        year: candidate.year,
        period: candidate.period as MonthlyMvpPeriod,
        league: candidate.league,
        kind: candidate.kind,
        playerId: candidate.playerId,
        playerName: candidate.playerName,
        teamKey: candidate.teamKey,
        summary: candidate.summary,
      },
    ];
  });
  return records.length ? records : undefined;
}
