import { useEffect } from 'react';

import { sound } from '../../../audio/sound';
import {
  buildContractRenewalNote,
  describeCoachTrainingComment,
  type Player,
} from '../../../engine';
import { playerOverall, signedNumber } from '../../../state/offseasonView';
import type { Notice } from '../../../state/storage';
import { Button, Card, EmptyState, SectionTitle } from '../../ui';

function NoticeList({
  notices,
  players,
  previous,
  onSelectPlayer,
  variant,
}: {
  notices: Notice[];
  players: Map<string, Player>;
  previous?: Map<string, Player>;
  onSelectPlayer(player: Player): void;
  variant?: 'awakening';
}) {
  return (
    <div className="offseason-notices">
      {notices.map((notice) => {
        const player = notice.playerId ? players.get(notice.playerId) : null;
        const before = notice.playerId ? previous?.get(notice.playerId) : undefined;
        const ovrNow = player ? playerOverall(player) : null;
        const ovrBefore = before ? playerOverall(before) : null;
        const delta = ovrNow !== null && ovrBefore !== null ? ovrNow - ovrBefore : null;
        const coachComment =
          variant !== 'awakening' && player
            ? describeCoachTrainingComment(player.trainPolicy ?? 'balanced', delta ?? 0)
            : null;
        const renewalPresser =
          variant !== 'awakening' && player && before?.salary && player.salary
            ? buildContractRenewalNote(player, before.salary, player.salary, 2026)
            : null;
        const tone =
          variant === 'awakening'
            ? ' offseason-notice--awakening'
            : notice.tone === 'warn'
              ? ' offseason-notice--warn'
              : '';
        return (
          <article key={notice.id} className={`offseason-notice${tone}`}>
            <div className="offseason-notice__head">
              {variant === 'awakening' && (
                <span className="awakening-badge" aria-hidden="true">
                  ⚡ 覚醒
                </span>
              )}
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
              {ovrNow !== null && ovrBefore !== null && delta !== null && delta !== 0 && (
                <span
                  className={`offseason-ovr-jump${delta > 0 ? ' offseason-ovr-jump--up' : ' offseason-ovr-jump--down'}`}
                >
                  OVR {ovrBefore} → <strong>{ovrNow}</strong>（{signedNumber(delta)}）
                </span>
              )}
            </div>
            <div className="offseason-notice__body">{notice.body}</div>
            {coachComment && <div className="prose-coach-comment">{coachComment}</div>}
            {renewalPresser && (
              <div className="prose-mini-quote">
                <strong>{renewalPresser.badge}</strong>
                <span>{renewalPresser.quote}</span>
              </div>
            )}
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
  previous,
  onSelectPlayer,
  onNext,
  accent,
}: {
  growth: Notice[];
  awakenings: Notice[];
  players: Map<string, Player>;
  previous?: Map<string, Player>;
  onSelectPlayer(player: Player): void;
  onNext(): void;
  accent: string;
}) {
  useEffect(() => {
    if (awakenings.length > 0) {
      sound.play('chime');
    }
  }, [awakenings.length]);

  return (
    <div className="offseason-step">
      <Card>
        <div className="offseason-scene-banner offseason-scene-banner--camp">
          <p className="offseason-scene-banner__eyebrow">OFFSEASON WORKOUT &amp; SPRING CAMP</p>
          <SectionTitle>主な成長</SectionTitle>
          <p className="offseason-step__note">
            OVRが3以上変動した選手を最大10名表示します。この内容は翌季の通知にも保存されます。
          </p>
        </div>
        {growth.length ? (
          <NoticeList
            notices={growth}
            players={players}
            previous={previous}
            onSelectPlayer={onSelectPlayer}
          />
        ) : (
          <EmptyState>大きな能力変動はありません。</EmptyState>
        )}
      </Card>
      <Card className={awakenings.length ? 'awakening-card' : undefined}>
        <SectionTitle>覚醒イベント</SectionTitle>
        {awakenings.length ? (
          <NoticeList
            notices={awakenings}
            players={players}
            previous={previous}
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
