import type { Player } from '../../../engine';
import type { Notice } from '../../../state/storage';
import { Button, Card, EmptyState, SectionTitle } from '../../ui';

function NoticeList({
  notices,
  players,
  onSelectPlayer,
  variant,
}: {
  notices: Notice[];
  players: Map<string, Player>;
  onSelectPlayer(player: Player): void;
  variant?: 'awakening';
}) {
  return (
    <div className="offseason-notices">
      {notices.map((notice) => {
        const player = notice.playerId ? players.get(notice.playerId) : null;
        const tone =
          variant === 'awakening'
            ? ' offseason-notice--awakening'
            : notice.tone === 'warn'
              ? ' offseason-notice--warn'
              : '';
        return (
          <article key={notice.id} className={`offseason-notice${tone}`}>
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
            <div className="offseason-notice__body">{notice.body}</div>
          </article>
        );
      })}
    </div>
  );
}

/** 成長: the winter's big rating changes and awakenings on the user's club. */
export function GrowthStep({
  growth,
  awakenings,
  players,
  onSelectPlayer,
  onNext,
  accent,
}: {
  growth: Notice[];
  awakenings: Notice[];
  players: Map<string, Player>;
  onSelectPlayer(player: Player): void;
  onNext(): void;
  accent: string;
}) {
  return (
    <div className="offseason-step">
      <Card>
        <SectionTitle>主な成長</SectionTitle>
        <p className="offseason-step__note">
          OVRが3以上変動した選手を最大10名表示します。この内容は翌季の通知にも保存されます。
        </p>
        {growth.length ? (
          <NoticeList notices={growth} players={players} onSelectPlayer={onSelectPlayer} />
        ) : (
          <EmptyState>大きな能力変動はありません。</EmptyState>
        )}
      </Card>
      <Card>
        <SectionTitle>覚醒イベント</SectionTitle>
        {awakenings.length ? (
          <NoticeList
            notices={awakenings}
            players={players}
            onSelectPlayer={onSelectPlayer}
            variant="awakening"
          />
        ) : (
          <EmptyState>覚醒イベントはありません。</EmptyState>
        )}
      </Card>
      <div className="offseason-step__nav">
        <Button onClick={onNext} color={accent}>
          引退管理へ
        </Button>
      </div>
    </div>
  );
}
