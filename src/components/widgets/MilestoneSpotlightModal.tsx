import { useEffect, useRef, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { TINFO } from '../../data';
import {
  ACHIEVEMENT_KIND_LABEL,
  NICHIBEI_PREFIX,
  achievementValueText,
  featPreviousText,
  type AchievementEvent,
} from '../../engine';
import { useSettings } from '../../state/settings';
import { Button, teamTextColor } from '../ui';
import { CelebrationStage } from './CelebrationStage';
import { Confetti } from './Confetti';
import { TeamCrest } from './TeamCrest';
import { useCountUp } from './useCountUp';
import { useDialog } from './useDialog';

/** A whole-number figure counts up on the plate; 「史上初」 or a rate is shown as it is. */
const WHOLE_NUMBER = /^\d+$/;

function shortJapaneseDate(date: string): string {
  const parts = date.split('-').map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    return `${parts[0]}年${parts[1]}月${parts[2]}日`;
  }
  return date;
}

/**
 * 偉業達成・大記録メモリアル記念プレート演出
 * Ballpark commemorative plaque shown when an own-club player achieves a major milestone or feat.
 */
export function MilestoneSpotlightModal({
  event,
  extraCount = 0,
  suspended = false,
  onOpenPlayer,
  onClose,
}: {
  event: AchievementEvent;
  extraCount?: number;
  suspended?: boolean;
  onOpenPlayer?(playerId: string): void;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const cardRef = useRef<HTMLDivElement>(null);
  const playedRef = useRef(false);
  const info = TINFO[event.teamKey];
  const valueText = achievementValueText(event);
  const countable = WHOLE_NUMBER.test(valueText);
  const counted = useCountUp(
    countable ? Number(valueText) : 0,
    countable && !reduceEffects && !suspended,
    1150,
    380,
  );
  const figureText = countable ? String(counted) : valueText;
  const kindBadge = ACHIEVEMENT_KIND_LABEL[event.kind];
  const headline =
    event.kind === 'feat'
      ? `${event.metricLabel}達成！`
      : event.kind === 'seasonRecord' || event.kind === 'careerRecord'
        ? `${event.metricLabel} 新記録樹立！`
        : event.metricLabel.startsWith(NICHIBEI_PREFIX)
          ? `祝・${NICHIBEI_PREFIX}${valueText}${event.metricLabel.slice(NICHIBEI_PREFIX.length)}達成！`
          : `祝・通算${valueText}${event.metricLabel.replace(/^通算/, '')}達成！`;

  useDialog(cardRef, { active: !suspended, onClose });

  useEffect(() => {
    if (suspended) return;
    if (!playedRef.current) {
      playedRef.current = true;
      sound.play('stamp');
      sound.play(event.kind === 'feat' ? 'fanfare' : 'win');
    }
    cardRef.current?.focus();
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        keyEvent.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [event.kind, onClose, suspended]);

  return (
    <div className="ceremony-backdrop milestone-stage" role="presentation" onClick={onClose}>
      {/* The battery's embrace behind a feat, the commemorative ball behind a record or a
          milestone (showpiece.css). */}
      <CelebrationStage
        scene={event.kind === 'feat' ? 'feat' : 'milestone'}
        still={reduceEffects}
      />
      {!reduceEffects && <Confetti pieces={44} />}
      <div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="milestone-plaque-title"
        className={`milestone-plaque milestone-plaque--${event.kind === 'feat' ? 'feat' : 'record'}`}
        style={{ '--team-color': info.c } as CSSProperties}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="milestone-plaque__frame">
          {/* The brass plate, cut from the generated plaque: the figure and the headline are
              engraved on it, and a glint crosses it once it has landed. */}
          <div className="milestone-plaque__brass">
            <div className="milestone-plaque__crest">
              <span className="milestone-plaque__kind">{kindBadge}</span>
              <span className="milestone-plaque__date">{shortJapaneseDate(event.date)}</span>
            </div>

            <p
              className={`milestone-plaque__figure${countable ? ' milestone-plaque__figure--count' : ''}`}
              aria-hidden="true"
            >
              {figureText}
            </p>

            <h2 id="milestone-plaque-title" className="milestone-plaque__headline">
              {headline}
            </h2>
            <span className="milestone-plaque__glint" aria-hidden="true" />
          </div>

          <div className="milestone-plaque__player">
            <TeamCrest teamKey={event.teamKey} size={28} />
            <span
              className="milestone-plaque__club"
              style={{ color: teamTextColor(info.c) } as CSSProperties}
            >
              {info.n}
            </span>
            <strong className="milestone-plaque__name">{event.playerName}</strong>
          </div>

          {event.previousHolderName && event.previousValue != null && (
            <p className="milestone-plaque__record-prev">
              従来の記録：{event.previousHolderName}（{event.previousValue}）を更新
            </p>
          )}

          {event.feat && (
            <p className="milestone-plaque__record-prev">
              対 {TINFO[event.feat.opponentKey].n}戦
              {event.feat.occurrence > 0 ? ` ・ 史上${event.feat.occurrence}度目の快挙` : ''}
              {featPreviousText(event.feat, event.year)
                ? ` ・ ${featPreviousText(event.feat, event.year)}`
                : ''}
            </p>
          )}

          {extraCount > 0 && (
            <p className="milestone-plaque__more">ほか {extraCount}件の記録達成があります</p>
          )}

          <div className="milestone-plaque__actions">
            {onOpenPlayer && (
              <Button
                onClick={() => {
                  const id = event.playerId;
                  onClose();
                  onOpenPlayer(id);
                }}
                color="var(--color-surface-muted)"
              >
                選手カードを見る
              </Button>
            )}
            <Button onClick={onClose} color={info.c}>
              記念ボードを閉じる
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
