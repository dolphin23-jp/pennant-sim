import { useMemo } from 'react';

import { TINFO } from '../../data';
import { buildStorylines, type Player, type TeamKey } from '../../engine';
import { buildNarrativeFeed } from '../../narrative/generate';
import { buildNarrativeMemoryIndex } from '../../narrative/memory';
import { planNarrativeStory } from '../../narrative/story';
import type { NarrativeArticle } from '../../narrative/types';
import { useGameState } from '../../state/gameState';
import { useSpoilerFreeSeason } from '../live/useSpoilerFreeSeason';
import { Button, Card, SectionTitle, teamTextColor } from '../ui';

const shortDate = (date: string) => {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日`;
};

const dayBefore = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
};

/** How many ongoing threads the card lists. */
const STORYLINE_LIMIT = 5;

/**
 * 今日のストーリー: the one story of the latest day that matters most (planNarrativeStory's
 * score, the user's club first), then the threads the season has carried for weeks (連勝,
 * 連続試合安打, 40本塁打へ...). Both read only what the user has seen.
 */
export function StoryDeskCard({ onOpenNews }: { onOpenNews?(): void }) {
  const game = useGameState();
  const { schedule, standings, hiddenGameId } = useSpoilerFreeSeason();

  // The latest day the user has seen the whole of.
  const asOfDate = useMemo(() => {
    const hidden = hiddenGameId ? schedule.find((entry) => entry.id === hiddenGameId) : null;
    if (hidden) return dayBefore(hidden.date);
    const played = schedule.filter((entry) => entry.played).map((entry) => entry.date);
    return played.length ? played.reduce((latest, date) => (date > latest ? date : latest)) : null;
  }, [schedule, hiddenGameId]);

  const lead = useMemo(() => {
    if (!asOfDate) return null;
    const source = {
      gameBoxScores: game.gameBoxScores,
      achievementHistory: game.achievementHistory,
      championHistory: game.championHistory,
      awardHistory: game.awardHistory,
      narrativeEvents: game.narrativeEvents,
      yearlyStats: game.yearlyStats,
    };
    const latest = buildNarrativeFeed(source, { asOfDate, limit: 30 }).articles.filter(
      (article) => article.asOfDate === asOfDate,
    );
    if (!latest.length) return null;
    const memory = buildNarrativeMemoryIndex(source);
    const own = (article: NarrativeArticle) =>
      game.playerTeam && article.teamKeys.includes(game.playerTeam) ? 20 : 0;
    let best: { article: NarrativeArticle; score: number } | null = null;
    for (const article of latest) {
      const score = planNarrativeStory(article, source, memory).score + own(article);
      if (!best || score > best.score) best = { article, score };
    }
    return best?.article ?? null;
  }, [
    asOfDate,
    game.gameBoxScores,
    game.achievementHistory,
    game.championHistory,
    game.awardHistory,
    game.narrativeEvents,
    game.yearlyStats,
    game.playerTeam,
  ]);

  const storylines = useMemo(
    () =>
      game.teams
        ? buildStorylines({
            schedule,
            standings,
            teams: game.teams,
            seasonStats: game.leagueAccumulated,
            // A watched game's streaks wait until its result is shown.
            streaks: hiddenGameId ? null : game.streaks,
            playerTeam: game.playerTeam,
            favorites: game.favorites,
          }).slice(0, STORYLINE_LIMIT)
        : [],
    [
      game.teams,
      schedule,
      standings,
      game.leagueAccumulated,
      game.streaks,
      hiddenGameId,
      game.playerTeam,
      game.favorites,
    ],
  );

  if (!lead && !storylines.length) return null;
  const findPlayer = (playerId: string): Player | null => {
    for (const team of Object.values(game.teams ?? {}))
      for (const player of [...team.fielders, ...team.pitchers])
        if (player.id === playerId) return player;
    return null;
  };
  const gameId =
    lead?.kind === 'gameRecap'
      ? lead.factRefs.find((ref) => ref.kind === 'GAME_RESULT')?.key
      : undefined;
  const facts = lead?.segments.filter((segment) => segment.class === 'FACTUAL').slice(0, 2) ?? [];

  return (
    <Card ariaLabel="今日のストーリー" className="story-desk">
      {lead && asOfDate && (
        <section className="story-desk__lead" aria-label="今日のストーリー">
          <div className="story-desk__kicker">
            <SectionTitle>今日のストーリー</SectionTitle>
            <span className="story-desk__date">{shortDate(asOfDate)}</span>
          </div>
          <h3 className="story-desk__headline">{lead.headline}</h3>
          {facts.map((segment, index) => (
            <p key={index} className="story-desk__fact">
              {segment.text}
            </p>
          ))}
          <div className="story-desk__actions">
            {gameId && (
              <Button
                onClick={() => game.selectGame(gameId)}
                color="var(--color-surface-muted)"
                ariaLabel={`${lead.headline}の試合詳細を開く`}
              >
                試合詳細
              </Button>
            )}
            {onOpenNews && (
              <Button onClick={onOpenNews} color="var(--color-surface-muted)">
                ニュースをすべて見る
              </Button>
            )}
          </div>
        </section>
      )}
      {storylines.length > 0 && (
        <section className="story-desk__threads" aria-label="続いている物語">
          <h4 className="story-desk__threads-title">続いている物語</h4>
          <ul className="story-desk__list">
            {storylines.map((story) => {
              const player = story.playerId ? findPlayer(story.playerId) : null;
              const color = teamTextColor(TINFO[story.teamKey as TeamKey].c);
              return (
                <li
                  key={story.id}
                  className={`story-desk__thread story-desk__thread--${story.kind}`}
                >
                  <span className="story-desk__club" style={{ color }}>
                    {TINFO[story.teamKey].ab}
                  </span>
                  {player ? (
                    <button
                      type="button"
                      className="roster-player-button story-desk__title"
                      onClick={() => game.selectPlayer(player)}
                      aria-label={`${story.title}。${player.name}の詳細を表示`}
                    >
                      {story.title}
                    </button>
                  ) : (
                    <strong className="story-desk__title">{story.title}</strong>
                  )}
                  <span className="story-desk__detail">{story.detail}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </Card>
  );
}
