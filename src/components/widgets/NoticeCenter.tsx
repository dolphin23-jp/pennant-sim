import { useState } from 'react';

import { type Player, type TeamKey, type Teams } from '../../engine';
import { describeInjuryContext } from '../../presentation/prose';
import {
  IconBaseball,
  IconBolt,
  IconMedicalCross,
  IconMegaphone,
  IconSparkle,
  IconTrophy,
} from '../icons';
import { isGameDigestNotice, isInjuryNotice, isLeagueNotice } from '../../state/notices';
import { useSettings } from '../../state/settings';
import type { Notice } from '../../state/storage';
import { Button, Card, EmptyState, SectionTitle } from '../ui';
import { keepsakeFromNotice } from './careerMoments';
import { NoticeKeepsake } from './Keepsake';
import { MonthlyMvpCalendar } from './MonthlyMvpCalendar';
import { monthlyMvpCalendar } from './seasonSignals';

/** Notices listed before 「ほかn件」; the rest open on request. */
const NOTICES_SHOWN = 10;

const KIND_ICONS: Record<NonNullable<Notice['kind']>, typeof IconSparkle> = {
  system: IconMegaphone,
  awakening: IconBolt,
  growth: IconSparkle,
  game: IconBaseball,
  achievement: IconTrophy,
  race: IconTrophy,
};

/** A notice of a moment in a career (a milestone, a feat, a first, a move): its player's
 * 歩み is one tap away. */
const isCareerMoment = (notice: Notice) =>
  Boolean(notice.playerId) &&
  (notice.kind === 'achievement' ||
    notice.id.startsWith('fa:') ||
    notice.id.startsWith('firstmark:'));

function noticePlayer(notice: Notice, teams: Teams): Player | null {
  if (!notice.playerId) return null;
  const team = notice.teamKey ? teams[notice.teamKey] : null;
  const scoped = team ? [...team.pitchers, ...team.fielders] : [];
  const scopedMatch = scoped.find((player) => player.id === notice.playerId);
  if (scopedMatch) return scopedMatch;
  for (const candidateTeam of Object.values(teams)) {
    const player = [...candidateTeam.pitchers, ...candidateTeam.fielders].find(
      (candidate) => candidate.id === notice.playerId,
    );
    if (player) return player;
  }
  return null;
}

/** Picks the card's accent (dashboard.css .notice-card--good|warn|info). Another club's news
 * is news, not the club's good news, whatever an older save stored. */
function toneOf(notice: Notice, league: boolean): 'good' | 'warn' | 'info' {
  if (notice.tone === 'good') return league ? 'info' : 'good';
  if (notice.tone === 'warn') return 'warn';
  return 'info';
}

function kindLabel(notice: Notice): string {
  if (isInjuryNotice(notice)) return '故障';
  if (notice.kind === 'awakening') return '覚醒';
  if (notice.kind === 'growth') return '成長';
  if (notice.kind === 'game') return '試合結果';
  if (notice.kind === 'achievement') return '記録';
  if (notice.kind === 'race') return 'ペナント';
  return 'チーム情報';
}

/** 8c: which notices the list shows: all, the club's own, or the league's. */
type NoticeScope = 'all' | 'own' | 'league';
const SCOPE_OPTIONS: ReadonlyArray<[NoticeScope, string, string]> = [
  ['all', 'すべて', 'すべてのお知らせを表示'],
  ['own', '自球団', '自球団のお知らせだけを表示'],
  ['league', '他球団', '他球団の記録・表彰だけを表示'],
];

export function NoticeCenter({
  notices,
  teams,
  playerTeam,
  onSelectPlayer,
  onOpenPlayerStory,
  onSelectGame,
  onOpenGameResults,
  onDismiss,
  onClear,
}: {
  notices: Notice[];
  teams: Teams;
  /** The user's club: another club's notices are labelled and can be listed apart. */
  playerTeam?: TeamKey | null;
  onSelectPlayer(player: Player): void;
  /** Opens a player's detail on the 歩み tab, from a notice of a career moment. */
  onOpenPlayerStory?(player: Player): void;
  onSelectGame?(gameId: string): void;
  /** Opens the 試合結果 tab, from a skip's digest of game results. */
  onOpenGameResults?(): void;
  onDismiss(noticeId: string): void;
  onClear(): void;
}) {
  const { hiddenNoticeKinds } = useSettings();
  const [showAll, setShowAll] = useState(false);
  const [scope, setScope] = useState<NoticeScope>('all');
  const isLeague = (notice: Notice) => (playerTeam ? isLeagueNotice(notice, playerTeam) : false);
  const shownKinds = notices.filter((notice) => !hiddenNoticeKinds.has(notice.kind ?? 'system'));
  const hasLeague = shownKinds.some(isLeague);
  const visibleNotices = shownKinds.filter((notice) =>
    scope === 'all' || !hasLeague ? true : (scope === 'league') === isLeague(notice),
  );
  const listed = showAll ? visibleNotices : visibleNotices.slice(0, NOTICES_SHOWN);
  const hiddenCount = visibleNotices.length - NOTICES_SHOWN;

  return (
    <Card ariaLabel="お知らせ">
      <div className="notice-center__header">
        <div>
          <SectionTitle>お知らせ</SectionTitle>
          <div className="notice-center__lead">
            ペナントの動き、故障や覚醒、記録、試合結果など自球団の出来事と、他球団の記録・表彰を新しい順に並べます。他球団の知らせには「他球団」と付けます。同じ日程で進めた分は、大事な知らせから順に並べます。
          </div>
          {hasLeague && (
            <div
              className="segmented-control notice-center__scope"
              role="group"
              aria-label="お知らせの範囲"
            >
              {SCOPE_OPTIONS.map(([id, label, ariaLabel]) => (
                <button
                  key={id}
                  type="button"
                  className={`segmented-control__option${scope === id ? ' segmented-control__option--selected' : ''}`}
                  aria-pressed={scope === id}
                  aria-label={ariaLabel}
                  onClick={() => setScope(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {notices.length > 0 && (
          <Button
            onClick={onClear}
            color="var(--color-surface-muted)"
            ariaLabel="すべての通知を削除"
          >
            すべて削除
          </Button>
        )}
      </div>

      {!visibleNotices.length ? (
        <EmptyState>
          {shownKinds.length
            ? scope === 'own'
              ? '自球団のお知らせはありません。'
              : '他球団のお知らせはありません。'
            : notices.length
              ? '設定で非表示にした種類以外の通知はありません。'
              : '新しいお知らせはありません。'}
        </EmptyState>
      ) : (
        <>
          <div
            role="log"
            aria-live="polite"
            aria-label="新着のお知らせ"
            className="notice-center__list"
          >
            {listed.map((notice) => {
              const player = noticePlayer(notice, teams);
              const KindIcon = isInjuryNotice(notice)
                ? IconMedicalCross
                : KIND_ICONS[notice.kind ?? 'system'];
              const digest = isGameDigestNotice(notice);
              const story = player !== null && isCareerMoment(notice);
              const league = isLeague(notice);
              // A monthly MVP turns a calendar page to its month beside the notice.
              const calendar = monthlyMvpCalendar(notice.id);
              // A career first sets its keepsake ball down beside the notice, tagged.
              const keepsake = calendar ? null : keepsakeFromNotice(notice);
              return (
                <article
                  key={notice.id}
                  className={`notice-card notice-card--${toneOf(notice, league)}${calendar ? ' notice-card--mmvp' : ''}${keepsake ? ' notice-card--keepsake' : ''}`}
                >
                  {calendar && <MonthlyMvpCalendar noticeId={notice.id} calendar={calendar} />}
                  {keepsake && <NoticeKeepsake noticeId={notice.id} writing={keepsake} />}
                  <div className="notice-card__main">
                    <div className="notice-card__head">
                      <span className="notice-card__kind">
                        <KindIcon size={11} />
                        {kindLabel(notice)}
                      </span>
                      {league && <span className="notice-card__scope">他球団</span>}
                      {player ? (
                        <button
                          type="button"
                          className="roster-player-button"
                          aria-label={`${notice.title}。${player.name}の詳細を表示`}
                          onClick={() => onSelectPlayer(player)}
                        >
                          {notice.title}
                        </button>
                      ) : (
                        <strong>{notice.title}</strong>
                      )}
                      {notice.date && <span className="notice-card__date">{notice.date}</span>}
                    </div>
                    <div className="notice-card__body">{notice.body}</div>
                    {isInjuryNotice(notice) && player && (
                      <div className="prose-injury-note">
                        {describeInjuryContext({
                          teamKey: notice.teamKey ?? 'giants',
                          playerId: player.id,
                          name: player.name,
                          isP: player.isP,
                          severity: player.injurySeverity ?? 'mid',
                          days: player.injuryDays ?? 10,
                          permanentChanges: [],
                        })}
                      </div>
                    )}
                    {((notice.gameId && onSelectGame) ||
                      (digest && onOpenGameResults) ||
                      (story && onOpenPlayerStory)) && (
                      <div className="notice-card__links">
                        {story && onOpenPlayerStory && (
                          <button
                            type="button"
                            className="roster-player-button notice-card__game"
                            aria-label={`${player!.name}の歩みを見る`}
                            onClick={() => onOpenPlayerStory(player!)}
                          >
                            歩みを見る
                          </button>
                        )}
                        {notice.gameId && onSelectGame && (
                          <button
                            type="button"
                            className="roster-player-button notice-card__game"
                            aria-label={
                              digest
                                ? `${notice.title}の注目の試合を表示`
                                : `${notice.title}の試合詳細を表示`
                            }
                            onClick={() => onSelectGame(notice.gameId!)}
                          >
                            {digest ? '注目の試合' : '試合を見る'}
                          </button>
                        )}
                        {digest && onOpenGameResults && (
                          <button
                            type="button"
                            className="roster-player-button notice-card__game"
                            onClick={onOpenGameResults}
                          >
                            試合結果一覧
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="notice-card__actions">
                    <button
                      type="button"
                      className="notice-card__dismiss"
                      aria-label={`${notice.title}の通知を削除`}
                      onClick={() => onDismiss(notice.id)}
                    >
                      ×
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {hiddenCount > 0 && (
            <button
              type="button"
              className="notice-center__more"
              aria-expanded={showAll}
              onClick={() => setShowAll((current) => !current)}
            >
              {showAll ? `最新${NOTICES_SHOWN}件だけ表示` : `ほか${hiddenCount}件を表示`}
            </button>
          )}
        </>
      )}
    </Card>
  );
}
