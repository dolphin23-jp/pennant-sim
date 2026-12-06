import { TINFO } from '../data';
import { isForeignPlayer } from './foreign';
import type { Player, PlayerSeasonRecord, TeamKey } from './types';

/** How the player came into NPB: a draft pick (or a club's own signing), a player from
 * abroad, or not known (players of the opening world kept no record of it). */
export type CareerEntry = 'draft' | 'foreign' | 'unknown';

/** 8b: the career as a farewell tells it: the NPB clubs in the order the player played for
 * them, the seasons on the books, how the player came in, and the seasons in MLB. */
export interface CareerPath {
  clubs: TeamKey[];
  seasons: number;
  entry: CareerEntry;
  mlbSeasons: number;
}

const isClub = (key: unknown): key is TeamKey => typeof key === 'string' && key in TINFO;

export function careerPath(
  player: Player,
  records: readonly PlayerSeasonRecord[] | undefined,
): CareerPath {
  const seasons = [...(records ?? [])].sort((first, second) => first.year - second.year);
  const clubs: TeamKey[] = [];
  const add = (key: unknown) => {
    if (isClub(key) && !clubs.includes(key)) clubs.push(key);
  };
  // The club the player came in with comes first even when the books start later (a draftee
  // who first played for the top team after a trade).
  add(player.originTeam);
  for (const season of seasons) add(season.teamKey);
  add(player.tk);
  const foreign = isForeignPlayer(player);
  const entry: CareerEntry = foreign
    ? 'foreign'
    : player.draftRound != null || player.draftOrigin != null || player.originTeam != null
      ? 'draft'
      : 'unknown';
  const years = new Set(seasons.map((season) => season.year)).size;
  return {
    clubs,
    seasons: Math.max(1, years, player.serviceYears ?? 0),
    entry,
    mlbSeasons: Math.max(player.mlbSeasons ?? 0, player.mlbStats?.length ?? 0),
  };
}
