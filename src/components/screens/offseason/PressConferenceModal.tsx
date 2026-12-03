import { useEffect, useRef, type CSSProperties } from 'react';

import { sound } from '../../../audio/sound';
import { TINFO } from '../../../data';
import {
  buildFaPressQuote,
  buildForeignArrivalQuote,
  type Player,
  type TeamKey,
} from '../../../engine';
import { askText, uiPlayerOverall, roleLabel } from '../../../state/offseasonView';
import { useSettings } from '../../../state/settings';
import { Button, teamTextColor } from '../../ui';
import { PlayerPortrait } from '../../widgets/PlayerPortrait';
import { TeamCrest } from '../../widgets/TeamCrest';
import { useFocusTrap } from '../../widgets/useFocusTrap';

export interface PressConferenceSigning {
  player: Player;
  kind: 'fa' | 'foreign';
  compensationLost: Player | null;
}

/**
 * 入団発表記者会見モーダル
 * Press-backdrop spotlight with camera shutter flashes when signing an FA or foreign player.
 */
export function PressConferenceModal({
  signing,
  playerTeam,
  onClose,
}: {
  signing: PressConferenceSigning;
  playerTeam: TeamKey;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const dialogRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const { player, kind, compensationLost } = signing;
  const info = TINFO[playerTeam];
  const resigned = kind === 'fa' && player.faFrom === playerTeam;
  const former = player.faFrom && player.faFrom !== playerTeam ? TINFO[player.faFrom] : null;
  const terms = askText(player);
  const ovr = uiPlayerOverall(player);
  const pressQuote =
    kind === 'foreign'
      ? buildForeignArrivalQuote(player, playerTeam)
      : buildFaPressQuote({
          player,
          fromTeam: player.faFrom ?? null,
          toTeam: playerTeam,
          salary: player.ask ?? player.salary,
        });

  useFocusTrap(dialogRef, true);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sound.play('shutter');
    sound.play('cheer');
    window.requestAnimationFrame(() => actionsRef.current?.querySelector('button')?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return (
    <div className="ceremony-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="press-conf-title"
        className={`press-conf${reduceEffects ? ' press-conf--calm' : ''}`}
        style={{ '--team-color': info.c } as CSSProperties}
        onClick={(e) => e.stopPropagation()}
      >
        {!reduceEffects && <div className="press-conf__flashes" aria-hidden="true" />}

        <div className="press-conf__backdrop" aria-hidden="true">
          {Array.from({ length: 12 }, (_, idx) => (
            <span key={idx} className="press-conf__logo">
              {idx % 2 === 0 ? info.ab : 'NPB'}
            </span>
          ))}
        </div>

        <div className="press-conf__content">
          <p className="press-conf__eyebrow">
            {resigned
              ? 'CONTRACT EXTENSION · 残留会見'
              : kind === 'foreign'
                ? 'NEW FOREIGN SIGNING · 新外国人入団会見'
                : 'FREE AGENT SIGNING · FA入団発表記者会見'}
          </p>

          <h2 id="press-conf-title" className="press-conf__headline">
            {resigned ? `${player.name} 残留合意！` : `${player.name} 入団決定！`}
          </h2>

          <div className="press-conf__card press-conf__card--portrait">
            <PlayerPortrait player={player} teamKey={playerTeam} size={68} />
            <div className="press-conf__card-body">
              <div className="press-conf__club-row">
                <TeamCrest teamKey={playerTeam} size={28} />
                <div className="press-conf__club" style={{ color: teamTextColor(info.c) }}>
                  {info.n}
                </div>
              </div>
              <div className="press-conf__player-row">
                <strong className="press-conf__name">{player.name}</strong>
                <span className="press-conf__ovr">OVR {ovr}</span>
              </div>
              <div className="press-conf__meta">
                <span>{roleLabel(player)}</span>
                <span>{player.age}歳</span>
                {former && <span>旧所属：{former.ab}</span>}
                {terms && <strong>契約条件：{terms}</strong>}
              </div>
            </div>
          </div>

          <blockquote className="prose-press-quote">{pressQuote}</blockquote>

          {compensationLost && former && (
            <div className="press-conf__comp" role="note">
              人的補償として <strong>{compensationLost.name}</strong>（{roleLabel(compensationLost)}
              ・{compensationLost.age}歳）が{former.n}へ移籍します。
            </div>
          )}

          <div className="press-conf__actions" ref={actionsRef}>
            <Button onClick={onClose} color={info.c}>
              会見を終える
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
