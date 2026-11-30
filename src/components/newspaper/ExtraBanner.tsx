import { useMemo, useState } from 'react';

import { buildNarrativeFeed } from '../../narrative/generate';
import type { NarrativeArticleKind } from '../../narrative/types';
import { useGameState } from '../../state/gameState';
import { useOpenNewspaper } from './newspaperContext';

const SEEN_KEY = 'pennant-sim:seenExtras';

function readSeen(): Set<string> {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function markSeen(seen: Set<string>, id: string): Set<string> {
  const next = new Set(seen).add(id);
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-60)));
  } catch {
    // Storage can be unavailable (private windows); the banner then shows again next load.
  }
  return next;
}

/** What the banner leads with: a title, then a pennant, then a feat (特報). */
const EXTRA_PRIORITY: NarrativeArticleKind[] = ['championship', 'pennantClinch', 'achievement'];

/** 号外 for the user's club this year: a pennant or a Japan Series title, or a 特報 for one
 * of its players' feats (ノーヒットノーラン, 完全試合, サイクル安打), until opened or
 * dismissed. */
export function ExtraBanner() {
  const game = useGameState();
  const openNewspaper = useOpenNewspaper();
  const [seen, setSeen] = useState(readSeen);
  const articles = useMemo(() => {
    if (!game.playerTeam) return [];
    const feed = buildNarrativeFeed(
      {
        gameBoxScores: {},
        achievementHistory: game.achievementHistory.filter(
          (event) =>
            event.kind === 'feat' &&
            event.teamKey === game.playerTeam &&
            event.year === game.season.year,
        ),
        // The club's own Japan Series title only: losing the series is not its 号外.
        championHistory: game.championHistory.filter(
          (record) => record.champion === game.playerTeam,
        ),
        awardHistory: [],
        narrativeEvents: game.narrativeEvents,
      },
      {
        kinds: EXTRA_PRIORITY,
        teamKey: game.playerTeam,
        year: game.season.year,
        limit: 10,
      },
    );
    return [...feed.articles].sort(
      (first, second) => EXTRA_PRIORITY.indexOf(first.kind) - EXTRA_PRIORITY.indexOf(second.kind),
    );
  }, [
    game.achievementHistory,
    game.championHistory,
    game.narrativeEvents,
    game.playerTeam,
    game.season.year,
  ]);

  const article = articles.find((candidate) => !seen.has(`${game.worldId}:${candidate.id}`));
  if (!article) return null;
  const key = `${game.worldId}:${article.id}`;
  const stamp = article.kind === 'achievement' ? '特報' : '号外';
  return (
    <div className="extra-banner-row">
      <button
        type="button"
        className="extra-banner"
        onClick={() => {
          setSeen((current) => markSeen(current, key));
          openNewspaper(article);
        }}
      >
        <span className="extra-banner__stamp">{stamp}</span>
        <span className="extra-banner__headline">{article.headline}</span>
        <span aria-hidden="true" className="extra-banner__open">
          紙面を開く ›
        </span>
      </button>
      <button
        type="button"
        className="extra-banner__close"
        aria-label={`${stamp}の案内を閉じる`}
        onClick={() => setSeen((current) => markSeen(current, key))}
      >
        ×
      </button>
    </div>
  );
}
