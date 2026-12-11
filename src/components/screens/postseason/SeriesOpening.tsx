import { useEffect, useRef, type CSSProperties } from 'react';

import { sound } from '../../../audio/sound';
import { TINFO } from '../../../data';
import type { TeamKey } from '../../../engine';
import { useSettings } from '../../../state/settings';
import { TeamCrest } from '../../widgets/TeamCrest';
import type { SeriesOpeningCopy, SeriesOpeningSide } from './seriesOpening';

/** How long the card stays before it clears itself. */
const OPENING_MS = 3500;

function Club({
  side,
  own,
  align,
}: {
  side: SeriesOpeningSide;
  own: boolean;
  align: 'left' | 'right';
}) {
  const info = TINFO[side.team];
  return (
    <div
      className={`series-opening__club series-opening__club--${align}${own ? ' series-opening__club--own' : ''}`}
      style={{ '--club-color': info.c } as CSSProperties}
    >
      <TeamCrest teamKey={side.team} size={88} className="series-opening__crest" />
      <span className="series-opening__seed">{side.seed}</span>
      <span className="series-opening__name">{info.n}</span>
    </div>
  );
}

/**
 * ポストシーズンの開幕カード: as a series (CS ファーストステージ, CS ファイナルステージ, 日本シリーズ)
 * is about to start, the park at night with both clubs lined up on the foul lines, the
 * kohaku bunting and fireworks over it (postseason-opening.webp), the series' title, both
 * clubs' crests and names, and its format and advantage (season-moments.css). It clears
 * itself after a few seconds, or on a click or Escape. Under 演出を控えめに it shows the same
 * card standing still.
 */
export function SeriesOpening({
  copy,
  ownTeam,
  onDone,
}: {
  copy: SeriesOpeningCopy;
  ownTeam: TeamKey | null;
  onDone(): void;
}) {
  const { reduceEffects } = useSettings();
  const doneRef = useRef(onDone);
  const sounded = useRef(false);
  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    if (!sounded.current) {
      sounded.current = true;
      sound.play(copy.own ? 'fanfare' : 'cheer');
    }
    const timer = window.setTimeout(() => doneRef.current(), OPENING_MS);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') doneRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [copy.own]);

  const [left, right] = copy.sides;
  return (
    <div
      className={`series-opening${reduceEffects ? ' series-opening--still' : ''}${copy.own ? ' series-opening--own' : ''}`}
      role="presentation"
      onClick={() => doneRef.current()}
    >
      <div className="series-opening__photo" aria-hidden="true" />
      <span className="series-opening__firework" aria-hidden="true" />
      <div className="series-opening__stage" aria-hidden="true">
        <p className="series-opening__eyebrow">{copy.eyebrow}</p>
        <h2 className="series-opening__title">{copy.title}</h2>
        <div className="series-opening__clubs">
          <Club side={left} own={left.team === ownTeam} align="left" />
          <span className="series-opening__vs">VS</span>
          <Club side={right} own={right.team === ownTeam} align="right" />
        </div>
        <ul className="series-opening__terms">
          {copy.terms.map((term) => (
            <li key={term}>{term}</li>
          ))}
        </ul>
      </div>
      <p className="visually-hidden" role="status">
        {copy.label}。{copy.terms.join('。')}
      </p>
    </div>
  );
}
