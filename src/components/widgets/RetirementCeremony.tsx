import { useEffect, useRef, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { TINFO } from '../../data';
import type { Player, PlayerStats, TeamKey } from '../../engine';
import { useSettings } from '../../state/settings';
import {
  jerseyHonourLine,
  retirementTotals,
  type CeremonyFigure,
  type JerseyHonour,
} from './careerMoments';
import { ModalShell } from './ModalShell';
import { TeamCrest } from './TeamCrest';
import { UniformBack } from './UniformBack';
import { useCountUp } from './useCountUp';

/** When the lights are down and the spotlight has settled: the totals start counting. */
const COUNT_FROM_MS = 2300;
/** Each total starts a little after the one before it. */
const COUNT_STAGGER_MS = 160;
/** The crowd rises as the spotlight lands on the mound. */
const CHEER_AT_MS = 1500;

/** Who is retiring, and what the ceremony says of the career. */
export interface RetirementCeremonySubject {
  player: Player;
  /** The club holding the ceremony (the user's). */
  teamKey: TeamKey;
  /** NPB career totals; without them the ceremony shows the seasons alone. */
  career: PlayerStats | undefined;
  seasons: number;
  /** Every club the player played for, first to last. */
  clubs: readonly TeamKey[];
  /** The farewell words (buildRetirementSpeech). */
  quote: string;
  /** The number retired with the player, or qualified to be. */
  honour: JerseyHonour | null;
}

function FigureValue({
  figure,
  index,
  run,
}: {
  figure: CeremonyFigure;
  index: number;
  run: boolean;
}) {
  const shown = useCountUp(figure.value, run, 1500, COUNT_FROM_MS + index * COUNT_STAGGER_MS);
  return <>{shown.toLocaleString('ja-JP')}</>;
}

/**
 * 引退セレモニー: the stadium at night (retirement-ceremony.webp) goes dark, a spotlight
 * comes across and settles on the player alone on the mound, the uniform with the player's
 * name and number stands beside the picture, and the career totals count up under the name;
 * a number retired with the player (or one that qualifies) is said under them, then the
 * farewell words. Click, Escape or セレモニーを終える close it. Under 演出を控えめに it is a
 * still card: the lights already down, the figures already up (career-moments.css).
 */
export function RetirementCeremony({
  subject,
  onClose,
}: {
  subject: RetirementCeremonySubject;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const closeRef = useRef<HTMLButtonElement>(null);
  const { player, teamKey, career, seasons, clubs, quote, honour } = subject;
  const club = TINFO[teamKey];
  const totals = retirementTotals(career);
  const number = player.jerseyNumber;
  const run = !reduceEffects;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus());
    if (!run) {
      sound.play('chime');
      return () => window.cancelAnimationFrame(frame);
    }
    const cheer = window.setTimeout(() => sound.play('cheer'), CHEER_AT_MS);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(cheer);
    };
  }, [run]);

  const path = clubs.map((key) => TINFO[key]?.press ?? key).join('→');

  return (
    <ModalShell
      onClose={onClose}
      backdropClassName={`retire-ceremony${run ? '' : ' retire-ceremony--still'}`}
      className="retire-ceremony__dialog"
      labelledBy="retire-ceremony-title"
      describedBy="retire-ceremony-career"
      style={{ '--team-color': club.c } as CSSProperties}
      closeOnBackdrop="click"
      autoFocus={false}
      // A click anywhere ends it, the card included.
      dialogProps={{ onClick: onClose }}
      backdropContent={
        <div className="retire-ceremony__stage" aria-hidden="true">
          <div className="retire-ceremony__scene">
            <div className="retire-ceremony__photo" />
            <div className="retire-ceremony__lights-out" />
            <div className="retire-ceremony__beam" />
            <div className="retire-ceremony__pool" />
          </div>
        </div>
      }
    >
      <div className="retire-ceremony__card">
        <p className="retire-ceremony__eyebrow">
          <TeamCrest teamKey={teamKey} size={20} />
          <span>{club.n} 引退セレモニー</span>
        </p>
        <div className="retire-ceremony__nameplate">
          {number !== undefined && (
            <UniformBack
              number={number}
              name={player.name}
              size={132}
              className="retire-ceremony__uniform"
            />
          )}
          <div className="retire-ceremony__who">
            <h2 id="retire-ceremony-title" className="retire-ceremony__name">
              {player.name}
            </h2>
            <p className="retire-ceremony__meta">
              {number !== undefined && <span>背番号{number}</span>}
              <span>プロ{seasons}年</span>
              {path && <span>{path}</span>}
            </p>
          </div>
        </div>
        <p id="retire-ceremony-career" className="visually-hidden">
          {totals ? totals.spoken : `プロ${seasons}年の現役生活`}
          {honour ? `。${jerseyHonourLine(honour)}` : ''}
        </p>
        {totals && (
          <>
            <dl className="retire-ceremony__figures" aria-hidden="true">
              {totals.figures.map((figure, index) => (
                <div
                  key={figure.key}
                  className="retire-ceremony__figure"
                  style={{ '--i': index } as CSSProperties}
                >
                  <dt>通算{figure.label}</dt>
                  <dd>
                    <FigureValue figure={figure} index={index} run={run} />
                  </dd>
                </div>
              ))}
            </dl>
            <p className="retire-ceremony__rate" aria-hidden="true">
              {totals.rate.label} <strong>{totals.rate.text}</strong>
            </p>
          </>
        )}
        {honour && (
          <p
            className={`retire-ceremony__honour retire-ceremony__honour--${honour.kind}`}
            aria-hidden="true"
          >
            <span className="retire-ceremony__honour-mark">{honour.number}</span>
            {jerseyHonourLine(honour)}
          </p>
        )}
        <blockquote className="retire-ceremony__quote">{quote}</blockquote>
        <div className="retire-ceremony__actions">
          <button ref={closeRef} type="button" className="retire-ceremony__close" onClick={onClose}>
            セレモニーを終える
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
