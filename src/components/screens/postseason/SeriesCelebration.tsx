import { useEffect, useRef, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import { type PostseasonSeries, type TeamKey } from '../../../engine';
import { describeSeriesCelebrationProse } from '../../../presentation/prose';
import { sound } from '../../../audio/sound';
import { seriesRecordText } from '../../../state/postseasonView';
import { useSettings } from '../../../state/settings';
import { Button } from '../../ui';
import { Confetti } from '../../widgets/Confetti';
import { TeamCrest } from '../../widgets/TeamCrest';
import { useDialog } from '../../widgets/useDialog';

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
  suspended = false,
  onClose,
}: {
  series: PostseasonSeries;
  team: TeamKey;
  year: number;
  /** True while 試合詳細 or 選手詳細 is open over the celebration, so it waits for the user. */
  suspended?: boolean;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const cardRef = useRef<HTMLDivElement>(null);
  const fanfarePlayed = useRef(false);
  const info = TINFO[team];
  const opponent = TINFO[series.first === team ? series.second : series.first];
  const copy = CELEBRATION[series.id];
  const prose = describeSeriesCelebrationProse(series, team, year);

  useDialog(cardRef, { active: !suspended, onClose });

  useEffect(() => {
    if (suspended) return;
    if (!fanfarePlayed.current) {
      fanfarePlayed.current = true;
      sound.play('fanfare');
    }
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
  }, [onClose, suspended]);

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
        <TeamCrest teamKey={team} size={50} />
        <p className="series-celebration__eyebrow">
          {year}年 {copy.sub}
        </p>
        <h2 className="series-celebration__headline">{copy.headline}</h2>
        <p className="series-celebration__team">{info.n}</p>
        <p className="series-celebration__record">
          {opponent.ab}に{seriesRecordText(series, team)}
        </p>
        <p className="prose-series-celebration">{prose}</p>
        <Button onClick={onClose} color={info.c}>
          閉じる
        </Button>
      </div>
    </div>
  );
}
