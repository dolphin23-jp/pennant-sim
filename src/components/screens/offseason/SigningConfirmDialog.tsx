import { useEffect, useRef } from 'react';

import { FREE_AGENCY_BALANCE, TINFO } from '../../../data';
import { formatManYen } from '../../../engine';
import type { Player } from '../../../engine';
import {
  askText,
  uiPlayerOverall,
  roleLabel,
  roomText,
  type SigningPreview,
} from '../../../state/offseasonView';
import { Button } from '../../ui';
import { useDialog } from '../../widgets/useDialog';

/**
 * Before signing another club's A/B-rank free agent: the terms, and the 人的補償 it
 * brings. The former club's choice is fixed by the rosters and the club's protected list,
 * so the player who would leave (or the cash paid instead) is named here.
 */
export function SigningConfirmDialog({
  player,
  preview,
  budget,
  onConfirm,
  onCancel,
}: {
  player: Player;
  preview: SigningPreview;
  budget: number;
  onConfirm(): void;
  onCancel(): void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  useDialog(dialogRef, { onClose: onCancel });
  useEffect(() => {
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Start on キャンセル: losing a player is not a choice for a stray Enter.
    window.requestAnimationFrame(() => actionsRef.current?.querySelector('button')?.focus());
    return () => {
      window.requestAnimationFrame(() => returnTo?.focus());
    };
  }, []);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onCancel]);

  const former = player.faFrom ? TINFO[player.faFrom] : null;
  const lost = preview.compensation?.player ?? null;
  const room = budget - preview.payroll;
  return (
    <div
      className="player-modal-backdrop confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onCancel();
      }}
    >
      <div
        className="confirm-dialog signing-confirm"
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="signing-confirm-title"
        aria-describedby="signing-confirm-message"
      >
        <h2 id="signing-confirm-title" className="confirm-dialog__title">
          人的補償が発生します
        </h2>
        <div id="signing-confirm-message" className="signing-confirm__body">
          <p className="confirm-dialog__message">
            {player.name}（{player.faRank}ランク）を{askText(player)}で獲得します。
            {former?.ab}は、プロテクト外の選手から1人を人的補償として獲得できます。
          </p>
          {lost ? (
            <div className="signing-confirm__lost">
              <span className="signing-confirm__label">移籍する選手</span>
              <strong>{lost.name}</strong>
              <span>
                {roleLabel(lost)}・{lost.age}歳・OVR {uiPlayerOverall(lost)}
                {lost.salary != null ? `・年俸${formatManYen(lost.salary)}` : ''}
              </span>
            </div>
          ) : (
            <p className="signing-confirm__note">
              プロテクト外に補償の対象となる選手がいないため、選手の移籍はなく、金銭補償
              {formatManYen(preview.cash)}を内部留保から支払います。
            </p>
          )}
          <p className="signing-confirm__note">
            プロテクトリスト（{FREE_AGENCY_BALANCE.protectedPlayers}
            人）と外国人選手は対象外です。補償選手は{former?.ab ?? '相手球団'}
            の補強ポイントで決まります。リストはFA市場の上部で変更できます。
          </p>
          <p className="signing-confirm__room">獲得後 {roomText(room)}</p>
        </div>
        <div className="confirm-dialog__actions" ref={actionsRef}>
          <Button onClick={onCancel} color="var(--color-surface-muted)">
            キャンセル
          </Button>
          <Button onClick={onConfirm} color="var(--color-accent)">
            獲得する
          </Button>
        </div>
      </div>
    </div>
  );
}
