import { useEffect, useRef, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import type { PostseasonSeries, TeamKey } from '../../../engine';
import { sound } from '../../../audio/sound';
import { seriesRecordText } from '../../../state/postseasonView';
import { useSettings } from '../../../state/settings';
import { Button } from '../../ui';
import { Confetti } from '../../widgets/Confetti';

const FIRST_STAGE = { headline: 'ファーストステージ突破！', sub: 'クライマックスシリーズ' };
const FINAL_STAGE = { headline: '日本シリーズ進出！', sub: 'クライマックスシリーズ制覇' };
const CELEBRATION: Record<PostseasonSeries['id'], { headline: string; sub: string }> = {
  centralFirst: FIRST_STAGE,
  pacificFirst: FIRST_STAGE,
  centralFinal: FINAL_STAGE,
  pacificFinal: FINAL_STAGE,
  japanSeries: { headline: '日本一！', sub: '日本シリーズ制覇' },
};

/** How long the celebration stays before it clears itself. */
const CELEBRATION_MS = 6500;

/**
 * The moment the user's club wins a series: a banner in the club's colors, confetti and
 * the fanfare. 演出を控えめに keeps the banner and drops the confetti.
 */
export function SeriesCelebration({
  series,
  team,
  year,
  onClose,
}: {
  series: PostseasonSeries;
  team: TeamKey;
  year: number;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const cardRef = useRef<HTMLDivElement>(null);
  const info = TINFO[team];
  const opponent = TINFO[series.first === team ? series.second : series.first];
  const copy = CELEBRATION[series.id];

  useEffect(() => {
    sound.play('fanfare');
    cardRef.current?.focus();
    const timer = window.setTimeout(onClose, CELEBRATION_MS);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return (
    <div className="series-celebration" role="presentation" onClick={onClose}>
      {!reduceEffects && <Confetti />}
      <div
        ref={cardRef}
        tabIndex={-1}
        className="series-celebration__card"
        role="dialog"
        aria-modal="true"
        aria-label={`${info.n} ${copy.headline}`}
        style={{ '--team-color': info.c } as CSSProperties}
        onClick={(event) => event.stopPropagation()}
      >
        <p className="series-celebration__eyebrow">
          {year}年 {copy.sub}
        </p>
        <h2 className="series-celebration__headline">{copy.headline}</h2>
        <p className="series-celebration__team">{info.n}</p>
        <p className="series-celebration__record">
          {opponent.ab}に{seriesRecordText(series, team)}
        </p>
        <Button onClick={onClose} color={info.c}>
          閉じる
        </Button>
      </div>
    </div>
  );
}
