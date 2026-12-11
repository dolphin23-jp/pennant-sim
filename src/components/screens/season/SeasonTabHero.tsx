import type { CSSProperties } from 'react';

import screenClub from '../../../assets/screen-club.webp';
import screenHistory from '../../../assets/screen-history.webp';
import screenLineup from '../../../assets/screen-lineup.webp';
import screenNews from '../../../assets/screen-news.webp';
import screenRanking from '../../../assets/screen-ranking.webp';
import screenResults from '../../../assets/screen-results.webp';
import screenReview from '../../../assets/screen-review.webp';
import screenRoster from '../../../assets/screen-roster.webp';
import screenRotation from '../../../assets/screen-rotation.webp';
import screenSchedule from '../../../assets/screen-schedule.webp';
import screenSquad from '../../../assets/screen-squad.webp';
import screenStandings from '../../../assets/screen-standings.webp';
import screenStats from '../../../assets/screen-stats.webp';
import screenTrade from '../../../assets/screen-trade.webp';
import type { SeasonTab } from '../SeasonScreen';

interface TabHero {
  image: string;
  /** The broadcast-style caption over the title. */
  eyebrow: string;
  title: string;
  lead: string;
  /** Where the picture's subject sits, when the middle is not the best crop. */
  focus?: string;
}

/**
 * Each tab of the season screen opens under its own picture (docs/asset-credits.md), like
 * a broadcast's segment card: where you are, in a line. The dashboard has the next game's
 * card instead.
 */
const HEROES: Record<Exclude<SeasonTab, 'dashboard'>, TabHero> = {
  schedule: {
    image: screenSchedule,
    eyebrow: 'SCHEDULE',
    title: '日程',
    lead: '143試合の道のり。月ごとの対戦カードと結果を追います。',
  },
  gameResults: {
    image: screenResults,
    eyebrow: 'RESULTS',
    title: '試合結果',
    lead: '戦いのあと。スコアと試合の詳細を振り返ります。',
  },
  lineup: {
    image: screenLineup,
    eyebrow: 'LINEUP',
    title: '野手編成',
    lead: '打順と守備位置。誰を何番に置くかで攻撃の形が決まります。',
  },
  rotation: {
    image: screenRotation,
    eyebrow: 'PITCHING STAFF',
    title: '投手編成',
    lead: '先発ローテーションとブルペン。投手の起用を組み立てます。',
  },
  squad: {
    image: screenSquad,
    eyebrow: 'ROSTER MOVES',
    title: '一軍・二軍',
    lead: '一軍の登録と二軍の育成。昇格と降格を見極めます。',
  },
  trade: {
    image: screenTrade,
    eyebrow: 'TRADE DESK',
    title: 'トレード',
    lead: '他球団との交渉。戦力の穴を埋める一手を探します。',
  },
  standings: {
    image: screenStandings,
    eyebrow: 'STANDINGS',
    title: '順位表',
    lead: '12球団の現在地。ゲーム差と残り試合を確かめます。',
  },
  teamReport: {
    image: screenClub,
    eyebrow: 'CLUB OFFICE',
    title: '球団情報',
    lead: '球団の経営と戦力の分析。オーナーの評価もここに。',
  },
  roster: {
    image: screenRoster,
    eyebrow: 'PLAYERS',
    title: '選手一覧',
    lead: '全選手の名鑑。能力と成績で絞り込み、見比べます。',
  },
  stats: {
    image: screenStats,
    eyebrow: 'STATS',
    title: '成績',
    lead: '打者と投手の数字。今季・通算・年度別で見ます。',
  },
  ranking: {
    image: screenRanking,
    eyebrow: 'LEADERS',
    title: 'ランキング',
    lead: 'タイトル争いと人気選手。リーグの主役たち。',
  },
  yearReview: {
    image: screenReview,
    eyebrow: 'SEASON REVIEW',
    title: '年度総括',
    lead: '一年の物語。優勝、個人成績、記録をまとめます。',
  },
  news: {
    image: screenNews,
    eyebrow: 'NEWSROOM',
    title: 'ニュース',
    lead: '試合、移籍、ドラフト。球界の出来事を記事で。',
  },
  history: {
    image: screenHistory,
    eyebrow: 'ARCHIVES',
    title: '歴代記録',
    lead: '球団と球界の歴史。記録、表彰、殿堂入り。',
  },
};

export function SeasonTabHero({ tab }: { tab: SeasonTab }) {
  if (tab === 'dashboard') return null;
  const hero = HEROES[tab];
  return (
    <header
      // A new key per tab replays the picture's slow push-in when the tab changes.
      key={tab}
      className="season-hero"
      style={
        {
          '--season-hero-image': `url("${hero.image}")`,
          '--season-hero-focus': hero.focus ?? 'center',
        } as CSSProperties
      }
    >
      <p className="season-hero__eyebrow">{hero.eyebrow}</p>
      <p className="season-hero__title" aria-hidden="true">
        {hero.title}
      </p>
      <p className="season-hero__lead">{hero.lead}</p>
      {/* A band of light that crosses the picture once as the tab opens (art-direction.css). */}
      <span className="season-hero__sheen" aria-hidden="true" />
    </header>
  );
}
