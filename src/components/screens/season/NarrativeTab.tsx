import { useOpenNewspaper } from '../../newspaper/newspaperContext';
import { FRONT_PAGE_KINDS } from '../../newspaper/newspaperLayout';
import { AiArticle } from './AiArticle';
import { loadNarrativeConnection, saveNarrativeConnection } from '../../../narrative/connection';
import { narrativeArticleService, validProxyUrl } from '../../../narrative/service';
import { useMemo, useState, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import {
  buildNarrativeFeed,
  buildNarrativeMemoryIndex,
  withoutDoubledDecisionLabels,
  type NarrativeArticle,
  type NarrativeArticleKind,
} from '../../../narrative';
import { useGameState } from '../../../state/gameState';
import { availableReviewYears } from '../../../state/yearReview';
import { Button, EmptyState, PageIntro, SegmentedControl, teamTextColor } from '../../ui';

const KIND_LABEL: Record<NarrativeArticleKind, string> = {
  gameRecap: '試合',
  achievement: '記録',
  championship: '日本一',
  seasonAwards: '表彰',
  seasonReview: '総括',
  pennantClinch: 'リーグ優勝',
  transaction: '移籍',
  draft: 'ドラフト',
  career: 'キャリア',
  injury: '故障',
  development: '成長',
  playerProfile: '選手名鑑',
  draftProfile: '候補名鑑',
  careerRetrospective: 'キャリア回顧',
};

type FeedCategory =
  | 'all'
  | 'games'
  | 'records'
  | 'history'
  | 'transaction'
  | 'draft'
  | 'career'
  | 'injury'
  | 'development'
  | 'seasonReview';

const CATEGORY_OPTIONS: ReadonlyArray<readonly [FeedCategory, string]> = [
  ['all', 'すべて'],
  ['games', '試合'],
  ['records', '記録・表彰'],
  ['history', '球界史'],
  ['transaction', '移籍・引退'],
  ['draft', 'ドラフト'],
  ['career', 'キャリア'],
  ['injury', '故障'],
  ['development', '成長'],
  ['seasonReview', '総括'],
];

const CATEGORY_KINDS: Record<Exclude<FeedCategory, 'all'>, NarrativeArticleKind[]> = {
  transaction: ['transaction'],
  draft: ['draft'],
  career: ['career'],
  injury: ['injury'],
  development: ['development'],
  seasonReview: ['seasonReview', 'pennantClinch'],
  games: ['gameRecap'],
  records: ['achievement', 'seasonAwards'],
  history: [
    'championship',
    'pennantClinch',
    'seasonReview',
    'transaction',
    'draft',
    'career',
    'injury',
    'development',
  ],
};

function ArticleCard({ article, debug }: { article: NarrativeArticle; debug: boolean }) {
  const primaryTeam = article.teamKeys[0] ? TINFO[article.teamKeys[0]] : null;
  const openNewspaper = useOpenNewspaper();
  return (
    <article
      className={`card news-article${primaryTeam ? ' news-article--team' : ''}`}
      aria-label={`${article.publishedAt} ${article.headline}`}
      style={primaryTeam ? ({ '--article-team-color': primaryTeam.c } as CSSProperties) : undefined}
    >
      <div className="news-article__meta">
        <div className="news-article__tags">
          <span className="news-article__kind">{KIND_LABEL[article.kind]}</span>
          {article.teamKeys.slice(0, 2).map((teamKey) => (
            <span
              key={teamKey}
              className="news-article__team"
              style={{ color: teamTextColor(TINFO[teamKey].c) }}
            >
              {TINFO[teamKey].ab}
            </span>
          ))}
        </div>
        <time className="news-article__date">{article.publishedAt}</time>
      </div>

      <h3 className="news-article__headline">{article.headline}</h3>
      {article.dek && <div className="news-article__dek">{article.dek}</div>}
      <div className="news-article__body">
        {article.segments.map((segment, index) => (
          <p
            key={`${article.id}:${index}`}
            className={
              segment.class === 'COLOR'
                ? 'news-article__segment--color'
                : segment.class === 'ANALYTICAL'
                  ? 'news-article__segment--analytical'
                  : undefined
            }
          >
            {withoutDoubledDecisionLabels(segment.text)}
          </p>
        ))}
      </div>
      {FRONT_PAGE_KINDS.has(article.kind) && (
        <button type="button" className="paper-open" onClick={() => openNewspaper(article)}>
          紙面で読む
        </button>
      )}
      {debug && (
        <div className="news-article__version">
          archive v{article.generatorVersion} / as of {article.asOfDate}
        </div>
      )}
    </article>
  );
}

export function NarrativeTab() {
  const game = useGameState();
  const [connection, setConnection] = useState(loadNarrativeConnection);
  const [draftConnection, setDraftConnection] = useState(connection);
  const [connectionStatus, setConnectionStatus] = useState('');
  const source = useMemo(
    () => ({
      gameBoxScores: game.gameBoxScores,
      achievementHistory: game.achievementHistory,
      championHistory: game.championHistory,
      awardHistory: game.awardHistory,
      narrativeEvents: game.narrativeEvents,
      yearlyStats: game.yearlyStats,
    }),
    [
      game.gameBoxScores,
      game.achievementHistory,
      game.championHistory,
      game.awardHistory,
      game.narrativeEvents,
      game.yearlyStats,
    ],
  );
  const memory = useMemo(
    () =>
      buildNarrativeMemoryIndex({
        yearlyStats: game.yearlyStats,
        narrativeEvents: game.narrativeEvents,
        championHistory: game.championHistory,
      }),
    [game.yearlyStats, game.narrativeEvents, game.championHistory],
  );
  const [category, setCategory] = useState<FeedCategory>('all');
  const [myTeamOnly, setMyTeamOnly] = useState(false);
  const [yearFilter, setYearFilter] = useState<number | null>(null);
  const feedYears = useMemo(
    () =>
      availableReviewYears(
        {
          championHistory: game.championHistory,
          awardHistory: game.awardHistory,
          achievementHistory: game.achievementHistory,
          narrativeEvents: game.narrativeEvents,
          yearlyStats: game.yearlyStats,
          leagueCareerAccumulated: {},
        },
        game.season.year,
      ),
    [
      game.championHistory,
      game.awardHistory,
      game.achievementHistory,
      game.narrativeEvents,
      game.yearlyStats,
      game.season.year,
    ],
  );
  const [visibleCount, setVisibleCount] = useState(40);

  const filterKinds = category === 'all' ? undefined : CATEGORY_KINDS[category];
  const feed = useMemo(
    () =>
      buildNarrativeFeed(
        {
          gameBoxScores: game.gameBoxScores,
          achievementHistory: game.achievementHistory,
          championHistory: game.championHistory,
          awardHistory: game.awardHistory,
          narrativeEvents: game.narrativeEvents,
        },
        {
          kinds: filterKinds,
          teamKey: myTeamOnly ? (game.playerTeam ?? undefined) : undefined,
          year: yearFilter ?? undefined,
          limit: visibleCount,
        },
      ),
    [
      filterKinds,
      game.achievementHistory,
      game.awardHistory,
      game.championHistory,
      game.gameBoxScores,
      game.narrativeEvents,
      game.playerTeam,
      myTeamOnly,
      yearFilter,
      visibleCount,
    ],
  );

  const setCategoryAndReset = (next: FeedCategory) => {
    setCategory(next);
    setVisibleCount(40);
  };

  return (
    <div className="news-tab">
      <PageIntro
        title="ニュース・アーカイブ"
        lead="試合、移籍、ドラフト、選手の成長。積み重なる球界の歴史を振り返ります。"
      >
        <details className="disclosure news-tab__ai">
          <summary>AI記事の設定</summary>
          <div className="news-tab__ai-body">
            <p>
              日本一、大記録、引退、大型移籍など、過去のキャリアや球団史と結びつける価値がある出来事だけをOpenAIで特集化します。試合記事は常に標準記事で、AIトークンを使いません。
            </p>
            <label className="ui-check">
              <input
                type="checkbox"
                checked={draftConnection.enabled}
                onChange={(e) =>
                  setDraftConnection({ ...draftConnection, enabled: e.target.checked })
                }
              />
              AI記事を使う
            </label>
            <label className="ui-field">
              記事サービスURL
              <input
                type="url"
                className="ui-input"
                value={draftConnection.url}
                placeholder="https://your-worker.workers.dev/"
                onChange={(e) => setDraftConnection({ ...draftConnection, url: e.target.value })}
              />
            </label>
            <label className="ui-field">
              記事サービス利用トークン
              <input
                type="password"
                className="ui-input"
                autoComplete="off"
                value={draftConnection.token}
                onChange={(e) => setDraftConnection({ ...draftConnection, token: e.target.value })}
              />
            </label>
            <small>
              OpenAI API
              keyではありません。利用トークンはこのタブを再読み込みすると消去されます。生成済み記事はセーブに残ります。
            </small>
            <div className="news-tab__ai-actions">
              <Button
                onClick={() => {
                  const url = draftConnection.url.trim().replace(/\/$/, '') + '/';
                  if (draftConnection.enabled && !validProxyUrl(url)) {
                    setConnectionStatus('HTTPSのサービスURLを入力してください。');
                    return;
                  }
                  if (
                    draftConnection.token &&
                    (/^sk-/.test(draftConnection.token) ||
                      !/^[A-Za-z0-9_-]{32,256}$/.test(draftConnection.token))
                  ) {
                    setConnectionStatus('記事サービス用のトークンを確認してください。');
                    return;
                  }
                  const next = { ...draftConnection, url };
                  narrativeArticleService.cancelQueued();
                  saveNarrativeConnection(next);
                  setConnection(next);
                  setConnectionStatus('設定を適用しました。');
                }}
              >
                設定を適用
              </Button>
              <span role="status">{connectionStatus}</span>
            </div>
          </div>
        </details>
      </PageIntro>

      <div aria-label="ニュース絞り込み" className="news-tab__filters">
        <SegmentedControl<FeedCategory>
          ariaLabel="記事の種類"
          value={category}
          onChange={setCategoryAndReset}
          options={CATEGORY_OPTIONS.map(([id, label]) => ({
            id,
            label,
            ariaLabel: `${label}の記事を表示`,
          }))}
        />
        <button
          type="button"
          className={`segmented-control__option${myTeamOnly ? ' segmented-control__option--selected' : ''}`}
          aria-pressed={myTeamOnly}
          aria-label="自球団の記事だけを表示"
          onClick={() => {
            setMyTeamOnly((current) => !current);
            setVisibleCount(40);
          }}
        >
          自球団のみ
        </button>
        <label className="ui-field ui-field--inline">
          年
          <select
            className="ui-select"
            value={yearFilter ?? ''}
            onChange={(event) => {
              setYearFilter(event.target.value ? Number(event.target.value) : null);
              setVisibleCount(40);
            }}
            aria-label="記事の年で絞り込む"
          >
            <option value="">すべての年</option>
            {feedYears.map((year) => (
              <option key={year} value={year}>
                {year}年
              </option>
            ))}
          </select>
        </label>
        <span className="news-tab__count">{feed.total}件</span>
      </div>

      {feed.articles.length === 0 ? (
        <EmptyState>
          条件に一致する記事はまだありません。シーズンを進めると記事が蓄積されます。
        </EmptyState>
      ) : (
        <div className="news-tab__feed">
          {feed.articles.map((article) => (
            <AiArticle
              key={`${game.worldId}:${article.id}`}
              template={article}
              source={source}
              memory={memory}
              connection={connection}
            >
              {(rendered) => <ArticleCard article={rendered} debug={game.debugMode} />}
            </AiArticle>
          ))}
        </div>
      )}

      {feed.articles.length < feed.total && (
        <div className="news-tab__more">
          <Button
            onClick={() => setVisibleCount((current) => current + 40)}
            color="var(--color-surface-muted)"
            ariaLabel="さらに40件の記事を表示"
          >
            さらに読む
          </Button>
        </div>
      )}
    </div>
  );
}
