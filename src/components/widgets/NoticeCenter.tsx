import type { Player, Teams } from '../../engine';
import { IconBaseball, IconBolt, IconMegaphone, IconSparkle, IconTrophy } from '../icons';
import { useSettings } from '../../state/settings';
import type { Notice } from '../../state/storage';
import { Button, Card, EmptyState, SectionTitle } from '../ui';

const KIND_ICONS: Record<NonNullable<Notice['kind']>, typeof IconSparkle> = {
  system: IconMegaphone,
  awakening: IconBolt,
  growth: IconSparkle,
  game: IconBaseball,
  achievement: IconTrophy,
  race: IconTrophy,
};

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

/** Picks the card's accent (dashboard.css .notice-card--good|warn|info). */
function toneOf(notice: Notice): 'good' | 'warn' | 'info' {
  if (notice.tone === 'good') return 'good';
  if (notice.tone === 'warn') return 'warn';
  return 'info';
}

function kindLabel(notice: Notice): string {
  if (notice.kind === 'awakening') return '覚醒';
  if (notice.kind === 'growth') return '成長';
  if (notice.kind === 'game') return '試合結果';
  if (notice.kind === 'achievement') return '記録';
  if (notice.kind === 'race') return 'ペナント';
  return 'チーム情報';
}

export function NoticeCenter({
  notices,
  teams,
  onSelectPlayer,
  onSelectGame,
  onDismiss,
  onClear,
}: {
  notices: Notice[];
  teams: Teams;
  onSelectPlayer(player: Player): void;
  onSelectGame?(gameId: string): void;
  onDismiss(noticeId: string): void;
  onClear(): void;
}) {
  const { hiddenNoticeKinds } = useSettings();
  const visibleNotices = notices.filter(
    (notice) => !hiddenNoticeKinds.has(notice.kind ?? 'system'),
  );

  return (
    <Card ariaLabel="チーム通知センター">
      <div className="notice-center__header">
        <div>
          <SectionTitle>チームのお知らせ</SectionTitle>
          <div className="notice-center__lead">
            覚醒やオフシーズンの大きな能力変動を記録します。
          </div>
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
          {notices.length
            ? '設定で非表示にした種類以外の通知はありません。'
            : '新しいチーム情報はありません。'}
        </EmptyState>
      ) : (
        <div
          role="log"
          aria-live="polite"
          aria-label="新着チーム情報"
          className="notice-center__list"
        >
          {visibleNotices.slice(0, 20).map((notice) => {
            const player = noticePlayer(notice, teams);
            const KindIcon = KIND_ICONS[notice.kind ?? 'system'];
            return (
              <article key={notice.id} className={`notice-card notice-card--${toneOf(notice)}`}>
                <div className="notice-card__main">
                  <div className="notice-card__head">
                    <span className="notice-card__kind">
                      <KindIcon size={11} />
                      {kindLabel(notice)}
                    </span>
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
                </div>
                <div className="notice-card__actions">
                  {notice.gameId && onSelectGame && (
                    <button
                      type="button"
                      className="roster-player-button notice-card__game"
                      aria-label={`${notice.title}の試合詳細を表示`}
                      onClick={() => onSelectGame(notice.gameId!)}
                    >
                      試合を見る
                    </button>
                  )}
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
      )}
    </Card>
  );
}
