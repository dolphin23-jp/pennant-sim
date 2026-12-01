import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { sound } from '../../../audio/sound';
import { TINFO } from '../../../data';
import type { Player, TeamKey } from '../../../engine';
import { potentialOverall, type LotteryOutcome } from '../../../state/draftBoard';
import { playerOverall, roleLabel } from '../../../state/offseasonView';
import { useSettings } from '../../../state/settings';
import { Button, teamTextColor } from '../../ui';
import { Confetti } from '../../widgets/Confetti';
import { PlayerPortrait } from '../../widgets/PlayerPortrait';
import { TeamCrest } from '../../widgets/TeamCrest';
import { useFocusTrap } from '../../widgets/useFocusTrap';

type CeremonyPhase = 'choose' | 'opening' | 'revealed';

const OPENING_MS = 920;

/**
 * Interactive NPB first-round contested lottery stage:
 * 1) Displays the contested prospect and all competing clubs.
 * 2) Lets the user choose one sealed envelope from the lottery box (抽選箱).
 * 3) Unseals the chosen envelope with suspense and stamps 交渉権確定 or 白紙.
 */
export function DraftLotteryModal({
  outcome,
  prospect,
  playerTeam,
  onClose,
}: {
  outcome: LotteryOutcome;
  prospect: Player | null;
  playerTeam: TeamKey;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstEnvelopeRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<CeremonyPhase>(() => (reduceEffects ? 'revealed' : 'choose'));
  const [chosenIndex, setChosenIndex] = useState<number | null>(() => (reduceEffects ? 0 : null));

  const bidders = outcome.bidders?.length ? outcome.bidders : [playerTeam];
  const envelopeCount = Math.max(2, bidders.length);
  const winnerKey = outcome.winner ?? (outcome.won ? playerTeam : bidders[0]!);
  const ownInfo = TINFO[playerTeam];
  const winnerInfo = TINFO[winnerKey];
  const prospectName = prospect?.name ?? outcome.prospectName ?? '指名候補';
  const roundLabel =
    outcome.wave === 1 ? '第1巡選択希望選手' : `外れ1位（第${outcome.wave}回入札）`;

  useFocusTrap(dialogRef, true);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sound.play('chime');
    window.requestAnimationFrame(() => {
      if (firstEnvelopeRef.current) firstEnvelopeRef.current.focus();
      else dialogRef.current?.focus();
    });
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (phase !== 'opening') return;
    const timer = window.setTimeout(() => {
      setPhase('revealed');
      if (outcome.won) {
        sound.play('stamp');
        sound.play('fanfare');
      } else {
        sound.play('lose');
      }
    }, OPENING_MS);
    return () => window.clearTimeout(timer);
  }, [phase, outcome.won]);

  useEffect(() => {
    if (phase === 'revealed') {
      window.requestAnimationFrame(() => actionsRef.current?.querySelector('button')?.focus());
    }
  }, [phase]);

  const pickEnvelope = (index: number) => {
    if (phase !== 'choose') return;
    sound.unlock();
    setChosenIndex(index);
    if (reduceEffects) {
      setPhase('revealed');
      sound.play(outcome.won ? 'stamp' : 'lose');
      return;
    }
    sound.play('paper');
    sound.play('drumroll');
    setPhase('opening');
  };

  return (
    <div
      className="ceremony-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && phase === 'revealed') onClose();
      }}
    >
      {phase === 'revealed' && outcome.won && !reduceEffects && <Confetti pieces={56} />}
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="draft-ceremony-title"
        className={[
          'draft-ceremony',
          `draft-ceremony--${phase}`,
          phase === 'revealed' && (outcome.won ? 'draft-ceremony--won' : 'draft-ceremony--lost'),
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ '--team-color': ownInfo.c, '--winner-color': winnerInfo.c } as CSSProperties}
      >
        <header className="draft-ceremony__header">
          <div>
            <p className="draft-ceremony__eyebrow">NPB DRAFT CONFERENCE · {roundLabel}</p>
            <h2 id="draft-ceremony-title" className="draft-ceremony__title">
              {envelopeCount}球団競合 抽選
            </h2>
          </div>
          {phase !== 'revealed' && (
            <button
              type="button"
              className="draft-ceremony__skip"
              onClick={onClose}
              aria-label="抽選演出をスキップして結果へ進む"
            >
              スキップ
            </button>
          )}
        </header>

        <div className="draft-ceremony__prospect">
          <div className="draft-ceremony__prospect-head">
            {prospect && <PlayerPortrait player={prospect} teamKey={playerTeam} size={62} />}
            <div className="draft-ceremony__prospect-main">
              <span className="draft-ceremony__prospect-tag">選択希望選手</span>
              <strong className="draft-ceremony__prospect-name">{prospectName}</strong>
              {prospect && (
                <span className="draft-ceremony__prospect-meta">
                  {roleLabel(prospect)} ・ {prospect.age}歳 ・{' '}
                  {prospect.draftOrigin ?? 'アマチュア'} ・ 総合 {playerOverall(prospect)} ／ 潜在{' '}
                  {potentialOverall(prospect)}
                </span>
              )}
            </div>
          </div>
          <div className="draft-ceremony__bidders" aria-label="競合球団">
            {bidders.map((teamKey) => {
              const info = TINFO[teamKey];
              const isOwn = teamKey === playerTeam;
              const isWinner = phase === 'revealed' && teamKey === winnerKey;
              return (
                <span
                  key={teamKey}
                  className={[
                    'draft-ceremony__club',
                    isOwn && 'draft-ceremony__club--own',
                    isWinner && 'draft-ceremony__club--winner',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{ '--club-color': info.c, color: teamTextColor(info.c) } as CSSProperties}
                >
                  <TeamCrest teamKey={teamKey} size={18} />
                  {info.ab}
                  {isOwn && <small>自軍</small>}
                </span>
              );
            })}
          </div>
        </div>

        {phase === 'choose' ? (
          <div className="draft-ceremony__box-area">
            <p className="draft-ceremony__prompt" role="status">
              抽選箱から封筒を1つ選んで引いてください（当たりくじ 1枚 ／ 全{envelopeCount}枚）
            </p>
            <div className="draft-ceremony__box" role="group" aria-label="抽選箱の封筒">
              <div className="draft-ceremony__box-rim" aria-hidden="true">
                LOTTERY BOX
              </div>
              <div className="draft-ceremony__envelopes">
                {Array.from({ length: envelopeCount }, (_, index) => (
                  <button
                    key={index}
                    ref={index === 0 ? firstEnvelopeRef : undefined}
                    type="button"
                    className="draft-envelope"
                    onClick={() => pickEnvelope(index)}
                    aria-label={`${index + 1}番目の抽選封筒を引く`}
                  >
                    <span className="draft-envelope__flap" aria-hidden="true" />
                    <span className="draft-envelope__seal" aria-hidden="true">
                      NPB
                    </span>
                    <span className="draft-envelope__num">くじ {index + 1}</span>
                    <span className="draft-envelope__cta">引く</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="draft-ceremony__stage" role="status" aria-live="polite">
            <div
              className={[
                'draft-slip-stage',
                phase === 'opening' && 'draft-slip-stage--opening',
                phase === 'revealed' && 'draft-slip-stage--revealed',
                phase === 'revealed' &&
                  (outcome.won ? 'draft-slip-stage--won' : 'draft-slip-stage--lost'),
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <div className="draft-slip-stage__envelope" aria-hidden="true">
                <span className="draft-slip-stage__flap" />
                <span className="draft-slip-stage__label">
                  {chosenIndex !== null ? `くじ ${chosenIndex + 1}` : '抽選封筒'}
                </span>
              </div>

              <div className="draft-slip">
                {phase === 'opening' ? (
                  <span className="draft-slip__suspense">開封中…</span>
                ) : outcome.won ? (
                  <div className="draft-slip__stamp">
                    <span className="draft-slip__stamp-sub">NPB DRAFT OFFICIAL</span>
                    <strong className="draft-slip__stamp-main">交渉権確定</strong>
                  </div>
                ) : (
                  <div className="draft-slip__blank">
                    <span className="draft-slip__blank-mark">― 白 紙 ―</span>
                  </div>
                )}
              </div>
            </div>

            {phase === 'revealed' && (
              <div className="draft-ceremony__verdict">
                <strong className="draft-ceremony__verdict-headline">
                  {outcome.won
                    ? `${ownInfo.n}が${prospectName}の交渉権を獲得！`
                    : `無念… 交渉権は${winnerInfo.n}が獲得`}
                </strong>
                <p className="draft-ceremony__verdict-detail">{outcome.detail}</p>
                {outcome.others.length > 0 && (
                  <p className="draft-ceremony__others">
                    他球団の競合結果：{outcome.others.join(' ／ ')}
                  </p>
                )}
                <div className="draft-ceremony__actions" ref={actionsRef}>
                  <Button
                    onClick={onClose}
                    color={outcome.won ? ownInfo.c : 'var(--color-surface-muted)'}
                  >
                    {outcome.won ? '第2巡指名へ進む' : '外れ1位指名へ進む'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
