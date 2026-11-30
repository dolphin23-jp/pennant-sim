import type { NarrativeArticle } from '../../narrative/types';
import { useGameState } from '../../state/gameState';

/** '2026-05-30' as 2026年5月30日; anything else as it is. */
function dateText(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return match ? `${match[1]}年${Number(match[2])}月${Number(match[3])}日` : date;
}

/** When a profile was written: 「2026年5月30日時点」, or the archive details in debug mode. */
export function ArticleDateLine({
  article,
}: {
  article: Pick<NarrativeArticle, 'publishedAt' | 'asOfDate'>;
}) {
  const { debugMode } = useGameState();
  return (
    <div className="article-date-line">
      {debugMode
        ? `${article.publishedAt} / as of ${article.asOfDate}`
        : `${dateText(article.asOfDate)}時点`}
    </div>
  );
}
