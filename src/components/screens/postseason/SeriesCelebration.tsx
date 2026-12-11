import { useEffect, useRef, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import { type PostseasonSeries, type TeamKey } from '../../../engine';
import { describeSeriesCelebrationProse } from '../../../presentation/prose';
import { sound } from '../../../audio/sound';
import { seriesRecordText } from '../../../state/postseasonView';
import { useSettings } from '../../../state/settings';
import { Button } from '../../ui';
import {
  CelebrationSeal,
  CelebrationStage,
  CelebrationTrophy,
  type CelebrationScene,
} from '../../widgets/CelebrationStage';
import { Confetti } from '../../widgets/Confetti';
import { TeamCrest } from '../../widgets/TeamCrest';
import { useDialog } from '../../widgets/useDialog';

interface CelebrationCopy {
  headline: string;
  sub: string;
  /** The picture behind it, the prize over the card and the word on the seal. */
  scene: CelebrationScene;
  trophy?: 'cup' | 'pennant';
  seal: string;
}

const FIRST_STAGE: CelebrationCopy = {
  headline: 'ファーストステージ突破！',
  sub: 'クライマックスシリーズ',
  scene: 'firstStage',
  seal: '突破',
};
const FINAL_STAGE: CelebrationCopy = {
  headline: '日本シリーズ進出！',
  sub: 'クライマックスシリーズ制覇',
  scene: 'finalStage',
  trophy: 'pennant',
  seal: '進出',
};
const CELEBRATION: Record<PostseasonSeries['id'], CelebrationCopy> = {
  centralFirst: FIRST_STAGE,
  pacificFirst: FIRST_STAGE,
  centralFinal: FINAL_STAGE,
  pacificFinal: FINAL_STAGE,
  japanSeries: {
    headline: '日本一！',
    sub: '日本シリーズ制覇',
    scene: 'japan',
    trophy: 'cup',
    seal: '日本一',
  },
};

/** How long the celebration stays before it clears itself. */
const CELEBRATION_MS = 6500;

/**
 * The moment the user's club wins a series: the generated picture of the moment behind a
 * gold-framed card, the prize rising over it, fireworks, confetti and the fanfare.
 * 演出を控えめに keeps the picture and the card and drops the motion.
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
      <CelebrationStage scene={copy.scene} still={reduceEffects} />
      {!reduceEffects && <Confetti pieces={series.id === 'japanSeries' ? 72 : 48} />}
      <div
        ref={cardRef}
        tabIndex={-1}
        className={`series-celebration__card celebration-card${copy.trophy ? '' : ' celebration-card--plain'}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${info.n} ${copy.headline}`}
        style={{ '--team-color': info.c } as CSSProperties}
        onClick={(event) => event.stopPropagation()}
      >
        {copy.trophy && <CelebrationTrophy kind={copy.trophy} />}
        <CelebrationSeal>{copy.seal}</CelebrationSeal>
        <TeamCrest teamKey={team} size={50} />
        <p className="series-celebration__eyebrow">
          {year}年 {copy.sub}
        </p>
        <h2 className="series-celebration__headline celebration-ribbon">{copy.headline}</h2>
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
