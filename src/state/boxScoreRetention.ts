import { isPostseasonGameId } from '../engine';
import type { AchievementEvent, GameBoxScore } from '../engine';
import type { ArticleArchive } from '../narrative/protocol';
import type { Notice } from './storage';

/**
 * Seasons whose box scores are all kept: this one and the two before it. Older seasons keep
 * every game's summary (line score, decisions, headline) and the box scores of the games
 * the record books remember (see keepsBoxScore). The box scores are most of a save's size;
 * without this a save grows by a season of them every year, for good.
 */
export const FULL_BOX_SCORE_SEASONS = 3;

/** Feats whose game is history: its box score is kept for good. */
const HISTORIC_EVENT_TYPES = new Set(['perfectGame', 'noHitter', 'combinedNoHitter', 'cycle']);

export interface BoxScoreRetentionSource {
  /** The season being played (or the one the winter leads into). */
  year: number;
  gameBoxScores: Record<string, GameBoxScore>;
  achievementHistory?: readonly AchievementEvent[];
  notices?: readonly Notice[];
  narrativeArticles?: ArticleArchive;
}

function referencedGameIds(source: BoxScoreRetentionSource): Set<string> {
  const ids = new Set<string>();
  for (const event of source.achievementHistory ?? []) if (event.feat) ids.add(event.feat.gameId);
  for (const notice of source.notices ?? []) if (notice.gameId) ids.add(notice.gameId);
  // A recap the user generated prose for stays readable.
  for (const snapshots of Object.values(source.narrativeArticles ?? {}))
    for (const { articleId } of snapshots ?? [])
      if (articleId.startsWith('game:')) ids.add(articleId.slice('game:'.length));
  return ids;
}

/** Whether an older season's game keeps its box score. */
function keepsBoxScore(box: GameBoxScore, referenced: ReadonlySet<string>): boolean {
  return (
    isPostseasonGameId(box.gameId) ||
    referenced.has(box.gameId) ||
    box.notableEvents.some((event) => HISTORIC_EVENT_TYPES.has(event.type))
  );
}

/**
 * The box scores worth keeping: every game of the last FULL_BOX_SCORE_SEASONS seasons, and
 * from older seasons the games the record books remember (postseason games, perfect games,
 * no-hitters and cycles, any feat in the achievements, a game a notice or a saved article
 * points to). The same object when nothing is dropped, so an unchanged save writes nothing.
 */
export function retainedBoxScores(source: BoxScoreRetentionSource): Record<string, GameBoxScore> {
  const oldest = source.year - FULL_BOX_SCORE_SEASONS + 1;
  const entries = Object.entries(source.gameBoxScores);
  if (entries.every(([, box]) => box.seasonYear >= oldest)) return source.gameBoxScores;
  const referenced = referencedGameIds(source);
  let dropped = false;
  const kept: Record<string, GameBoxScore> = {};
  for (const [gameId, box] of entries) {
    if (box.seasonYear >= oldest || keepsBoxScore(box, referenced)) kept[gameId] = box;
    else dropped = true;
  }
  return dropped ? kept : source.gameBoxScores;
}
