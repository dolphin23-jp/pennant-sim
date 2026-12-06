import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { sound } from '../../../audio/sound';
import { TINFO } from '../../../data';
import type { ClubProspectScoutView, Player, TeamKey } from '../../../engine';
import {
  scoutedPotentialText,
  type LotteryDraw,
  type LotteryOutcome,
} from '../../../state/draftBoard';
import { roleLabel } from '../../../state/offseasonView';
import { useSettings } from '../../../state/settings';
import { Button, teamTextColor } from '../../ui';
import { Confetti } from '../../widgets/Confetti';
import { PlayerPortrait } from '../../widgets/PlayerPortrait';
import { TeamCrest } from '../../widgets/TeamCrest';
import { ModalShell } from '../../widgets/ModalShell';

type CeremonyPhase = 'choose' | 'opening' | 'revealed';

const OPENING_MS = 920;

/**
 * Interactive NPB first-round contested lottery stage:
 * 1) Displays the contested prospect and all competing clubs.
 * 2) Lets the user choose one sealed envelope from the lottery box (抽選箱).
 * 3) Unseals the chosen envelope with suspense and stamps 交渉権確定 or 白紙.
 *
 * 8b: the envelope the user chooses decides the user's lot. Until it is chosen there is no
 * `outcome`: `onDraw` draws it (the other clubs take the envelopes left), and the reveal
 * shows which club drew which envelope.
 */
export function DraftLotteryModal({
  outcome,
  bidders: lotBidders,
  wave,
  prospect,
  scouting,
  playerTeam,
  onDraw,
  onClose,
}: {
  /** The lottery's result; null while the user has still to draw. */
  outcome: LotteryOutcome | null;
  /** The clubs bidding for the prospect (the user's club among them). */
  bidders: readonly TeamKey[];
  wave: number;
  prospect: Player | null;
  /** The club's scouting view of the prospect: the numbers the prospect card shows. */
  scouting: ClubProspectScoutView | null;
  playerTeam: TeamKey;
  /** Draws the lot with the envelope chosen (only while `outcome` is null). */
  onDraw?(envelope: number): void;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstEnvelopeRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  // A lottery already drawn with an envelope (a draft resumed after the draw) opens on its
  // result; an older one still plays its envelope (its result was fixed beforehand).
  const drawnAlready = Boolean(outcome?.draw);
  const [phase, setPhase] = useState<CeremonyPhase>(() =>
    drawnAlready || (outcome && reduceEffects) ? 'revealed' : 'choose',
  );
  const [chosenIndex, setChosenIndex] = useState<number | null>(() =>
    outcome?.draw ? outcome.draw.chosen : outcome && reduceEffects ? 0 : null,
  );

  const bidders = outcome?.bidders?.length
    ? outcome.bidders
    : lotBidders.length
      ? lotBidders
      : [playerTeam];
  const envelopeCount = Math.max(2, outcome?.draw?.envelopes.length ?? bidders.length);
  const won = outcome?.won ?? false;
  const winnerKey = outcome?.winner ?? (won ? playerTeam : bidders[0]!);
  const ownInfo = TINFO[playerTeam];
  const winnerInfo = TINFO[winnerKey];
  const prospectName = prospect?.name ?? outcome?.prospectName ?? '指名候補';
  const lotWave = outcome?.wave ?? wave;
  const roundLabel = lotWave === 1 ? '第1巡選択希望選手' : `外れ1位（第${lotWave}回入札）`;

  useEffect(() => {
    sound.play('chime');
    window.requestAnimationFrame(() => {
      if (firstEnvelopeRef.current) firstEnvelopeRef.current.focus();
      else dialogRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (phase !== 'opening') return;
    const timer = window.setTimeout(() => {
      setPhase('revealed');
      if (won) {
        sound.play('stamp');
        sound.play('fanfare');
      } else {
        sound.play('lose');
      }
    }, OPENING_MS);
    return () => window.clearTimeout(timer);
  }, [phase, won]);

  useEffect(() => {
    if (phase === 'revealed') {
      window.requestAnimationFrame(() => actionsRef.current?.querySelector('button')?.focus());
    }
  }, [phase]);

  const pickEnvelope = (index: number) => {
    if (phase !== 'choose') return;
    sound.unlock();
    setChosenIndex(index);
    // The lot is drawn now, with this envelope; the result arrives with this render.
    if (!outcome) onDraw?.(index);
    if (reduceEffects) {
      setPhase('revealed');
      return;
    }
    sound.play('paper');
    sound.play('drumroll');
    setPhase('opening');
  };

  return (
    // A press beside the card closes it only once the envelope is open; Escape at any time.
    <ModalShell
      onClose={onClose}
      backdropClassName="ceremony-backdrop"
      className={[
        'draft-ceremony',
        `draft-ceremony--${phase}`,
        phase === 'revealed' && (won ? 'draft-ceremony--won' : 'draft-ceremony--lost'),
      ]
        .filter(Boolean)
        .join(' ')}
      labelledBy="draft-ceremony-title"
      style={{ '--team-color': ownInfo.c, '--winner-color': winnerInfo.c } as CSSProperties}
      dialogRef={dialogRef}
      closeOnBackdrop={phase === 'revealed'}
      autoFocus={false}
      backdropContent={phase === 'revealed' && won && !reduceEffects && <Confetti pieces={56} />}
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
            aria-label={
              outcome ? '抽選演出をスキップして結果へ進む' : '封筒をおまかせで引いて、結果へ進む'
            }
          >
            {outcome ? 'スキップ' : 'おまかせで引く'}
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
                {roleLabel(prospect)} ・ {prospect.age}歳 ・ {prospect.draftOrigin ?? 'アマチュア'}
                {scouting &&
                  ` ・ 推定OVR ${scouting.estimatedOvr} ／ 潜在 ${scoutedPotentialText(scouting)}`}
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
            {!outcome && (
              <small className="draft-ceremony__prompt-note">
                選んだ封筒で結果が決まります。残りの封筒は他球団が引きます。
              </small>
            )}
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
              phase === 'revealed' && (won ? 'draft-slip-stage--won' : 'draft-slip-stage--lost'),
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
              {phase === 'opening' || !outcome ? (
                <span className="draft-slip__suspense">開封中…</span>
              ) : won ? (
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

          {phase === 'revealed' && outcome && (
            <div className="draft-ceremony__verdict">
              <strong className="draft-ceremony__verdict-headline">
                {won
                  ? `${ownInfo.n}が${prospectName}の交渉権を獲得！`
                  : `無念… 交渉権は${winnerInfo.n}が獲得`}
              </strong>
              <p className="draft-ceremony__verdict-detail">{outcome.detail}</p>
              {outcome.draw && <LotteryEnvelopes draw={outcome.draw} playerTeam={playerTeam} />}
              {outcome.others.length > 0 && (
                <p className="draft-ceremony__others">
                  他球団の競合結果：{outcome.others.join(' ／ ')}
                </p>
              )}
              <div className="draft-ceremony__actions" ref={actionsRef}>
                <Button onClick={onClose} color={won ? ownInfo.c : 'var(--color-surface-muted)'}>
                  {won ? '第2巡指名へ進む' : '外れ1位指名へ進む'}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
}

/** Which club drew each envelope, the winning lot marked. */
function LotteryEnvelopes({ draw, playerTeam }: { draw: LotteryDraw; playerTeam: TeamKey }) {
  return (
    <ol className="draft-ceremony__lots" aria-label="封筒を引いた球団">
      {draw.envelopes.map((teamKey, index) => {
        const winning = index === draw.winningEnvelope;
        return (
          <li
            key={index}
            className={['draft-ceremony__lot', winning && 'draft-ceremony__lot--winner']
              .filter(Boolean)
              .join(' ')}
          >
            <span className="draft-ceremony__lot-num">くじ {index + 1}</span>
            <TeamCrest teamKey={teamKey} size={14} />
            {TINFO[teamKey].ab}
            {teamKey === playerTeam && <small>（自軍）</small>}
            <span className="draft-ceremony__lot-result">{winning ? '当たり' : '白紙'}</span>
          </li>
        );
      })}
    </ol>
  );
}
