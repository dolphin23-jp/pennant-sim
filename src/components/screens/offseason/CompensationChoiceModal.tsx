import { useEffect, useRef, useState } from 'react';

import { TINFO } from '../../../data';
import { formatManYen, salaryOf } from '../../../engine';
import type { PendingCompensation, Player } from '../../../engine';
import { uiPlayerOverall, roleLabel } from '../../../state/offseasonView';
import { Button } from '../../ui';
import { useDialog } from '../../widgets/useDialog';

/** The cash option's value in the choice. */
const CASH = 'cash';

/**
 * The user's A/B-rank free agent signed with another club: the user's club chooses its
 * compensation, a player off that club's protected list or cash. It is the club's right, so
 * there is no cancelling; the best fit for the club's needs is offered first.
 */
export function CompensationChoiceModal({
  pending,
  candidates,
  cash,
  remaining,
  onChoosePlayer,
  onChooseCash,
}: {
  pending: PendingCompensation;
  /** The signing club's unprotected players, the best fit for the user's club first. */
  candidates: Player[];
  /** The 金銭補償 on offer. */
  cash: number;
  /** How many compensations are still to choose after this one. */
  remaining: number;
  onChoosePlayer(player: Player): void;
  onChooseCash(): void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [choice, setChoice] = useState<string>(candidates[0]?.id ?? CASH);
  // A choice that must be made: the back button leaves it open.
  useDialog(dialogRef, {});
  useEffect(() => {
    window.requestAnimationFrame(() =>
      dialogRef.current?.querySelector<HTMLInputElement>('input:checked')?.focus(),
    );
  }, [pending.freeAgent.id]);
  const { freeAgent, signingTeam } = pending;
  const club = TINFO[signingTeam].press;
  const chosen = candidates.find((player) => player.id === choice) ?? null;
  const confirm = () => (chosen ? onChoosePlayer(chosen) : onChooseCash());
  return (
    <div className="player-modal-backdrop confirm-backdrop" role="presentation">
      <div
        className="confirm-dialog compensation-choice"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="compensation-choice-title"
        aria-describedby="compensation-choice-message"
      >
        <h2 id="compensation-choice-title" className="confirm-dialog__title">
          FA補償の選択
        </h2>
        <p id="compensation-choice-message" className="confirm-dialog__message">
          {freeAgent.name}（{freeAgent.faRank}ランク）が{club}へ移籍しました。補償として、
          {club}のプロテクト外の選手から1人、または金銭{formatManYen(cash)}を受け取れます。
          {remaining > 0 ? `（このあと${remaining}件の補償が続きます）` : ''}
        </p>
        <fieldset className="compensation-choice__options" aria-label="補償の選択肢">
          {candidates.map((player, index) => (
            <label key={player.id} className="compensation-choice__option">
              <input
                type="radio"
                name="compensation"
                value={player.id}
                checked={choice === player.id}
                onChange={() => setChoice(player.id)}
              />
              <span className="compensation-choice__name">
                {player.name}
                {index === 0 && <span className="compensation-choice__tag">補強ポイント</span>}
              </span>
              <span className="winter-panel__meta">
                <span>{roleLabel(player)}</span>
                <span>{player.age}歳</span>
                <span>OVR {uiPlayerOverall(player)}</span>
                <span>年俸{formatManYen(salaryOf(player))}</span>
              </span>
            </label>
          ))}
          <label className="compensation-choice__option compensation-choice__option--cash">
            <input
              type="radio"
              name="compensation"
              value={CASH}
              checked={chosen == null}
              onChange={() => setChoice(CASH)}
            />
            <span className="compensation-choice__name">金銭補償</span>
            <span className="winter-panel__meta">
              <span>{formatManYen(cash)}を内部留保に</span>
            </span>
          </label>
        </fieldset>
        {!candidates.length && (
          <p className="signing-confirm__note">
            プロテクト外に補償の対象となる選手がいないため、金銭補償のみです。
          </p>
        )}
        <div className="confirm-dialog__actions">
          <Button onClick={confirm} color="var(--color-accent)">
            {chosen ? `${chosen.name}を獲得する` : '金銭補償を受け取る'}
          </Button>
        </div>
      </div>
    </div>
  );
}
