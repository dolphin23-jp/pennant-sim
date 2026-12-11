import { useEffect, useRef, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import type { PostseasonSeries, TeamKey } from '../../../engine';
import { sound } from '../../../audio/sound';
import { seriesRecordText } from '../../../state/postseasonView';
import type { SeasonRecap } from '../../../state/seasonRecap';
import { useSettings } from '../../../state/settings';
import { Button } from '../../ui';
import { CelebrationStage } from '../../widgets/CelebrationStage';
import { useDialog } from '../../widgets/useDialog';

/**
 * 8a: the moment October ends for the user's club in defeat: where it went out and to whom,
 * the owner's word on the season, and the line to next season. Quieter than the celebration
 * of a series won: the team bowing to the stands at dusk behind it, no confetti or
 * fireworks, and it waits to be closed. The full summary stays on the
 * postseason screen below it.
 */
export function SeriesFarewell({
  series,
  team,
  recap,
  suspended = false,
  onClose,
}: {
  /** The series the club lost. */
  series: PostseasonSeries;
  team: TeamKey;
  recap: SeasonRecap;
  /** True while 試合詳細 or 選手詳細 is open over it, so it waits for the user. */
  suspended?: boolean;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const cardRef = useRef<HTMLDivElement>(null);
  const played = useRef(false);
  const info = TINFO[team];
  const opponent = TINFO[series.first === team ? series.second : series.first];

  useDialog(cardRef, { active: !suspended, onClose });

  useEffect(() => {
    if (suspended) return;
    if (!played.current) {
      played.current = true;
      sound.play('lose');
    }
    cardRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, suspended]);

  return (
    <div className="series-celebration series-farewell" role="presentation" onClick={onClose}>
      <CelebrationStage scene="farewell" festive={false} still={reduceEffects} />
      <div
        ref={cardRef}
        tabIndex={-1}
        className="series-celebration__card series-farewell__card"
        role="dialog"
        aria-modal="true"
        aria-label={`${info.n} ${recap.octoberLabel ?? ''}`}
        style={{ '--team-color': info.c } as CSSProperties}
        onClick={(event) => event.stopPropagation()}
      >
        <p className="series-celebration__eyebrow">{recap.year}年 ポストシーズン</p>
        <h2 className="series-celebration__headline series-farewell__headline">
          {recap.octoberLabel}
        </h2>
        <p className="series-celebration__team">{info.n}</p>
        <p className="series-celebration__record">
          {opponent.ab}に{seriesRecordText(series, team)}
        </p>
        <blockquote className="prose-owner-quote series-farewell__quote">
          {recap.ownerQuote}
        </blockquote>
        <p className="series-farewell__next">{recap.nextSeason}</p>
        <Button onClick={onClose} color={info.c}>
          今季の総括を見る
        </Button>
      </div>
    </div>
  );
}
