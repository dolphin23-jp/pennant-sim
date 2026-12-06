/**
 * A save as this build reads it, from whatever an older build (or an import) wrote: every
 * part is checked on its own, so one unreadable part falls back instead of losing the save.
 */
import { calcStandings, ensureAllTeamsJerseyNumbers } from '../../../engine';
import { normalizeTeamTactics } from '../../../engine/tactics';
import { migrateNarrativeEventsLenient } from '../../../narrative/ledger';
import { migrateArticleArchive } from '../../../narrative/protocol';
import type { NarrativeEventLedger } from '../../../narrative/types';
import { migrateAllStarHistory } from '../../allStarStorage';
import { createEmptyPitcherPlan, type GameSaveData, type SeasonState } from '../types';
import type { Player } from '../../../engine/types';
import {
  migrateClubFacilities,
  migrateCoachingStaff,
  migrateManager,
  migratePitcherPlan,
  migrateRotations,
  migrateTeamsSpecialSchema,
  migrateTradeInquiries,
} from './club';
import {
  migrateAchievementHistory,
  migrateAwardHistory,
  migrateChampionHistory,
  migrateHonorHistory,
  migrateMonthlyMvpHistory,
  migrateRetiredNumbers,
  migrateYearlyStats,
  withEstimatedRunsForGeneratedSeasons,
} from './history';
import { currentYearProgress } from './offseason';
import { RATINGS_REVISION, withCurrentRatings } from './ratings';
import {
  migrateAnnouncedPace,
  migrateFarmLedger,
  migrateMvpPeriodStats,
  migrateNotices,
  migratePlayLogs,
  migrateRandomState,
  migrateRosterReviewDates,
  migrateSchedule,
  migrateStandings,
  migrateStreakLedger,
  migrateMatchupLedger,
} from './season';
import {
  isValidTeamKey,
  migrateAccumulatedStats,
  migrateGameBoxScores,
  migrateGameSummaries,
  migratePlayerArray,
} from './shapes';

export function migrateSaveData(raw: unknown): GameSaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const legacy = withCurrentRatings(raw as Partial<GameSaveData>);
  const migratedTeams = migrateTeamsSpecialSchema(legacy.teams);
  if (!migratedTeams) return null;
  const retiredNumbers = migrateRetiredNumbers(legacy.retiredNumbers);
  const coachingStaff = migrateCoachingStaff(legacy.coachingStaff);
  const teams = ensureAllTeamsJerseyNumbers(migratedTeams, retiredNumbers ?? []);
  const clubFacilities = migrateClubFacilities(legacy.clubFacilities, teams);
  const monthlyMvpHistory = migrateMonthlyMvpHistory(legacy.monthlyMvpHistory);
  const narrative = migrateNarrativeEventsLenient(legacy.narrativeEvents);
  const narrativeQuarantine = mergeQuarantine(legacy.narrativeQuarantine, narrative.rejected);

  const season: SeasonState = {
    year: Number(legacy.season?.year ?? 2026),
    schedule: migrateSchedule(legacy.season?.schedule),
  };
  const playerTeam = isValidTeamKey(legacy.playerTeam) ? legacy.playerTeam : null;
  const viewTeam = isValidTeamKey(legacy.viewTeam) ? legacy.viewTeam : playerTeam;
  const gameBoxScores = migrateGameBoxScores(legacy.gameBoxScores);

  return withEstimatedRunsForGeneratedSeasons({
    worldId:
      typeof legacy.worldId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(legacy.worldId)
        ? legacy.worldId
        : undefined,
    narrativeArticles: migrateArticleArchive(legacy.narrativeArticles),
    teams,
    playerTeam,
    viewTeam,
    season,
    rotN: migrateRotations(legacy.rotN),
    lineup: migratePlayerArray(legacy.lineup),
    lineupPlan: migratePlayerArray(legacy.lineupPlan),
    lineupAutoRestore: legacy.lineupAutoRestore !== false,
    autoFrontOffice: legacy.autoFrontOffice !== false,
    pitcherPlan: migratePitcherPlan(legacy.pitcherPlan ?? createEmptyPitcherPlan()),
    tactics: normalizeTeamTactics(legacy.tactics),
    standings: migrateStandings(legacy.standings, () => calcStandings(season.schedule)),
    accumulated: migrateAccumulatedStats(legacy.accumulated),
    leagueAccumulated: migrateAccumulatedStats(legacy.leagueAccumulated),
    careerAccumulated: migrateAccumulatedStats(legacy.careerAccumulated),
    leagueCareerAccumulated: migrateAccumulatedStats(legacy.leagueCareerAccumulated),
    yearlyStats: migrateYearlyStats(legacy.yearlyStats),
    ...departedPlayers(legacy.retiredPlayers, legacy.overseasPlayers),
    notices: migrateNotices(legacy.notices),
    championHistory: migrateChampionHistory(legacy.championHistory),
    awardHistory: migrateAwardHistory(legacy.awardHistory),
    achievementHistory: migrateAchievementHistory(legacy.achievementHistory),
    honorHistory: migrateHonorHistory(legacy.honorHistory),
    allStarHistory: migrateAllStarHistory(legacy.allStarHistory),
    gameSummaries: migrateGameSummaries(legacy.gameSummaries),
    gameBoxScores,
    mvpPeriodStats: migrateMvpPeriodStats(
      legacy.mvpPeriodStats,
      season.year,
      season.schedule,
      gameBoxScores,
    ),
    recentPlayLogs: migratePlayLogs(legacy.recentPlayLogs),
    ...migrateRosterReviewDates(legacy.rosterReviewDates),
    ...migrateFarmLedger(legacy.farm),
    ...migrateStreakLedger(legacy.streaks),
    ...migrateMatchupLedger(legacy.matchups),
    ...migrateRandomState(legacy.rng),
    manager: migrateManager(legacy.manager),
    favorites: Array.isArray(legacy.favorites)
      ? legacy.favorites.filter((id): id is string => typeof id === 'string')
      : [],
    ...(coachingStaff ? { coachingStaff } : {}),
    ...(retiredNumbers ? { retiredNumbers } : {}),
    ...migrateTradeInquiries(legacy.tradeInquiries),
    ...(clubFacilities ? { clubFacilities } : {}),
    ...(monthlyMvpHistory ? { monthlyMvpHistory } : {}),
    announcedPace: migrateAnnouncedPace(legacy.announcedPace, legacy.notices, season.year),
    narrativeEvents: narrative.ledger,
    ...(narrativeQuarantine ? { narrativeQuarantine } : {}),
    ...currentYearProgress(legacy, season.year),
    ts: legacy.ts,
    uiVersion: 2,
    ratingsRevision: RATINGS_REVISION,
  });
}

/**
 * The retired and the players in MLB. 7d: a save from before kept every player who left for
 * MLB among the retired as well; a player in MLB is one of them only.
 */
function departedPlayers(
  retired: unknown,
  overseas: unknown,
): { retiredPlayers: Player[]; overseasPlayers: Player[] } {
  const overseasPlayers = migratePlayerArray(overseas);
  const abroad = new Set(overseasPlayers.map((player) => player.id));
  return {
    retiredPlayers: migratePlayerArray(retired).filter((player) => !abroad.has(player.id)),
    overseasPlayers,
  };
}

export function mergedNarrative(
  quarantine: unknown,
  events: NarrativeEventLedger,
  rejectedEarlier: unknown[],
): Pick<GameSaveData, 'narrativeEvents' | 'narrativeQuarantine'> {
  const { ledger, rejected } = migrateNarrativeEventsLenient(events);
  const narrativeQuarantine = mergeQuarantine(quarantine, [...rejectedEarlier, ...rejected]);
  return { narrativeEvents: ledger, ...(narrativeQuarantine ? { narrativeQuarantine } : {}) };
}

function mergeQuarantine(previous: unknown, rejected: unknown[]): unknown[] | undefined {
  const merged = [...(Array.isArray(previous) ? previous : []), ...rejected];
  if (rejected.length)
    console.warn(`${rejected.length} narrative event(s) failed validation and were quarantined.`);
  return merged.length ? merged : undefined;
}
