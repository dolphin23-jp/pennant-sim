import { useEffect, useRef, type CSSProperties } from 'react';

import { sound } from '../../../audio/sound';
import { TINFO } from '../../../data';
import { type Player, type TeamKey } from '../../../engine';
import { buildFaPressQuote, buildForeignArrivalQuote } from '../../../presentation/prose';
import { askText, uiPlayerOverall, roleLabel } from '../../../state/offseasonView';
import { useSettings } from '../../../state/settings';
import { Button, teamTextColor } from '../../ui';
import { PlayerPortrait } from '../../widgets/PlayerPortrait';
import { TeamCrest } from '../../widgets/TeamCrest';
import { ModalShell } from '../../widgets/ModalShell';
import { UniformBack } from '../../widgets/UniformBack';

export interface PressConferenceSigning {
  player: Player;
  kind: 'fa' | 'foreign';
  compensationLost: Player | null;
}

/** The photographers' flashes in the press room, by where each camera stands in
 * press-room.webp (x, y in %), when it first fires (ms) and how often it fires again (ms):
 * staggered and uneven, so they read as a volley rather than a beat. */
const FLASHES: ReadonlyArray<readonly [x: number, y: number, delay: number, every: number]> = [
  [12, 80, 120, 2300],
  [27, 77, 210, 3100],
  [52, 73, 260, 2700],
  [69, 74, 330, 3500],
  [37, 83, 390, 2900],
  [82, 78, 450, 2500],
  [94, 75, 520, 3300],
  [21, 88, 610, 3700],
  [61, 86, 680, 2600],
  [76, 90, 760, 3900],
  [45, 91, 900, 3400],
  [8, 92, 1040, 2800],
];

/**
 * 入団発表記者会見モーダル
 * The press room (press-room.webp): the new number held up and unfolded in front of the
 * table while the photographers' flashes go off in an uneven volley (ceremony.css), when
 * signing an FA or foreign player. Under reduced effects the room and the uniform stand
 * still and there are no flashes.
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

  useEffect(() => {
    sound.play('shutter');
    sound.play('cheer');
    window.requestAnimationFrame(() => actionsRef.current?.querySelector('button')?.focus());
  }, []);

  return (
    // Focus starts on 会見を終える.
    <ModalShell
      onClose={onClose}
      backdropClassName="ceremony-backdrop"
      className={`press-conf${reduceEffects ? ' press-conf--calm' : ''}`}
      labelledBy="press-conf-title"
      style={{ '--team-color': info.c } as CSSProperties}
      closeOnBackdrop="click"
      autoFocus={false}
    >
      <div className="press-conf__backdrop" aria-hidden="true">
        <div className="press-conf__panel">
          {Array.from({ length: 12 }, (_, idx) => (
            <span key={idx} className="press-conf__logo">
              {idx % 2 === 0 ? info.ab : 'NPB'}
            </span>
          ))}
        </div>
        {player.jerseyNumber !== undefined && (
          <UniformBack
            number={player.jerseyNumber}
            name={player.name}
            size={150}
            className="press-conf__uniform"
          />
        )}
        {!reduceEffects && (
          <div className="press-conf__volley">
            {FLASHES.map(([x, y, delay, every]) => (
              <i
                key={`${x}:${y}`}
                style={
                  {
                    '--x': `${x}%`,
                    '--y': `${y}%`,
                    '--delay': `${delay}ms`,
                    '--every': `${every}ms`,
                  } as CSSProperties
                }
              />
            ))}
          </div>
        )}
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
              {player.jerseyNumber !== undefined && <span>背番号{player.jerseyNumber}</span>}
              {former && <span>旧所属：{former.ab}</span>}
              {terms && <strong>契約条件：{terms}</strong>}
            </div>
          </div>
        </div>

        <blockquote className="prose-press-quote">{pressQuote}</blockquote>

        {compensationLost && former && (
          <div className="press-conf__comp" role="note">
            人的補償として <strong>{compensationLost.name}</strong>（{roleLabel(compensationLost)}・
            {compensationLost.age}歳）が{former.n}へ移籍します。
          </div>
        )}

        <div className="press-conf__actions" ref={actionsRef}>
          <Button onClick={onClose} color={info.c}>
            会見を終える
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}
