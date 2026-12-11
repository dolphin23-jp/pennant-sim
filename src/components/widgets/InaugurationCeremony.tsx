import { useEffect, useRef, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { TINFO } from '../../data';
import type { TeamKey } from '../../engine';
import { useSettings } from '../../state/settings';
import { Button, teamTextColor } from '../ui';
import { INAUGURATION_FLASHES, MANAGER_NUMBER, inaugurationQuote } from './careerMoments';
import { ModalShell } from './ModalShell';
import { TeamCrest } from './TeamCrest';
import { UniformBack } from './UniformBack';

/**
 * 新監督 就任会見: the first thing a new game shows, once per world (inauguration.ts). The
 * press room of the signings (press-room.webp, its flashes and step-and-repeat from
 * ceremony.css) with the club's crest on the panel, the manager's uniform (背番号77,
 * MANAGER_NUMBER) held up in front of the table, the club and the season's goal on the card
 * and the new manager's first words. 会見を終える, Escape or a click outside close it, and
 * the first-season guide follows. Under 演出を控えめに the room stands still, without flashes.
 */
export function InaugurationCeremony({
  team,
  year,
  goal,
  onClose,
}: {
  team: TeamKey;
  year: number;
  /** The owner's goal for the season (SeasonExpectation.label), when set. */
  goal: string | null;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const actionsRef = useRef<HTMLDivElement>(null);
  const info = TINFO[team];

  useEffect(() => {
    sound.play('shutter');
    sound.play('fanfare');
    const frame = window.requestAnimationFrame(() =>
      actionsRef.current?.querySelector('button')?.focus(),
    );
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <ModalShell
      onClose={onClose}
      backdropClassName="ceremony-backdrop"
      className={`press-conf inauguration${reduceEffects ? ' press-conf--calm' : ''}`}
      labelledBy="inauguration-title"
      describedBy="inauguration-quote"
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
        {(['left', 'right'] as const).map((side) => (
          <span key={side} className={`inauguration__crest inauguration__crest--${side}`}>
            <TeamCrest teamKey={team} size={64} />
          </span>
        ))}
        <UniformBack
          number={MANAGER_NUMBER}
          size={150}
          className="press-conf__uniform inauguration__uniform"
        />
        {!reduceEffects && (
          <div className="press-conf__volley inauguration__volley">
            {INAUGURATION_FLASHES.map(([x, y, delay, every]) => (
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
        <p className="press-conf__eyebrow">NEW MANAGER · {year}年 新監督就任</p>
        <h2 id="inauguration-title" className="press-conf__headline">
          新監督 就任会見
        </h2>
        <div className="press-conf__card inauguration__card">
          <div className="press-conf__club-row">
            <TeamCrest teamKey={team} size={32} />
            <div className="press-conf__club" style={{ color: teamTextColor(info.c) }}>
              {info.n}
            </div>
          </div>
          <div className="press-conf__meta">
            <span>監督</span>
            <span>背番号{MANAGER_NUMBER}</span>
            <span>{year}年シーズンから指揮</span>
            {goal && <strong>今季の目標：{goal}</strong>}
          </div>
        </div>
        <blockquote id="inauguration-quote" className="prose-press-quote">
          {inaugurationQuote(goal)}
        </blockquote>
        <div className="press-conf__actions" ref={actionsRef}>
          <Button onClick={onClose} color={info.c}>
            会見を終える
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}
