// What a meeting of two clubs carries beyond its box score: last October's series, the season
// series so far, and who is facing a former club. Shared by the recaps, the game detail and
// the next-game card, so each tells the same story.
import {
  detectRivalries,
  formerClubsByPlayer,
  isPostseasonGameId,
  type FormerClubIndex,
  type Rivalry,
  type ScheduleGame,
  type TeamKey,
  type YearlyPlayerRecords,
} from '../engine';
import { type DeckStory } from '../presentation/prose';
import type { ChampionRecord } from './storage';

export interface MeetingSource {
  season: { year: number; schedule: readonly ScheduleGame[] };
  championHistory: readonly ChampionRecord[];
  yearlyStats: YearlyPlayerRecords;
}

const formerClubCache = new WeakMap<YearlyPlayerRecords, FormerClubIndex>();

/** Every player's clubs by season, built once per season-record object. */
export function formerClubIndex(yearlyStats: YearlyPlayerRecords): FormerClubIndex {
  let index = formerClubCache.get(yearlyStats);
  if (!index) {
    index = formerClubsByPlayer(yearlyStats);
    formerClubCache.set(yearlyStats, index);
  }
  return index;
}

/** The rivalries of a regular-season meeting on `date` of `year`. A past season's games are
 * not kept, so its meetings carry last October's series only. */
export function meetingRivalries(
  source: MeetingSource,
  meeting: {
    homeKey: TeamKey;
    awayKey: TeamKey;
    date: string;
    year: number;
    gameId?: string;
    /** A recap of the game: the season series counts the game itself. */
    played?: boolean;
  },
): Rivalry[] {
  if (meeting.gameId && isPostseasonGameId(meeting.gameId)) return [];
  return detectRivalries({
    homeKey: meeting.homeKey,
    awayKey: meeting.awayKey,
    date: meeting.date,
    ...(meeting.gameId ? { game: { id: meeting.gameId, through: Boolean(meeting.played) } } : {}),
    schedule: meeting.year === source.season.year ? source.season.schedule : [],
    lastPostseason:
      source.championHistory.find((record) => record.year === meeting.year - 1)?.series ?? null,
  });
}

/** The sports paper's story for a finished game. */
export function deckStoryFor(
  source: MeetingSource,
  box: { homeKey: TeamKey; awayKey: TeamKey; date: string; seasonYear: number; gameId: string },
): DeckStory {
  const current = box.seasonYear === source.season.year && !isPostseasonGameId(box.gameId);
  return {
    // A recap: the season series as it stands after this game, as the 星取表 shows it.
    rivalries: meetingRivalries(source, { ...box, year: box.seasonYear, played: true }),
    formerClubs: formerClubIndex(source.yearlyStats),
    // The record through the game's day: today's standings would misstate an older game.
    recordAfter: (teamKey) => {
      if (!current) return null;
      let w = 0;
      let l = 0;
      for (const game of source.season.schedule) {
        if (!game.played || game.date > box.date || game.hs === null || game.as === null) continue;
        if (game.homeKey !== teamKey && game.awayKey !== teamKey) continue;
        if (game.hs === game.as) continue;
        const won = (game.homeKey === teamKey) === game.hs > game.as;
        if (won) w += 1;
        else l += 1;
      }
      return { w, l };
    },
  };
}
