import { useEffect, useRef, type CSSProperties } from 'react';

import { sound } from '../../../audio/sound';
import { CENTRAL, TINFO } from '../../../data';
import { type StandingRecord, type TeamKey } from '../../../engine';
import { buildPennantClinchDocumentary } from '../../../presentation/prose';
import { useSettings } from '../../../state/settings';
import { Button } from '../../ui';
import {
  CelebrationSeal,
  CelebrationStage,
  CelebrationTrophy,
} from '../../widgets/CelebrationStage';
import { Confetti } from '../../widgets/Confetti';
import { TeamCrest } from '../../widgets/TeamCrest';
import { useDialog } from '../../widgets/useDialog';

const CELEBRATION_MS = 7500;

/**
 * 祝・リーグ優勝決定！胴上げ＆優勝ペナント演出モーダル
 * Fires once when the user's club clinches the regular-season league pennant.
 */
export function PennantClinchModal({
  team,
  year,
  record,
  suspended = false,
  onClose,
}: {
  team: TeamKey;
  year: number;
  record: StandingRecord;
  suspended?: boolean;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const cardRef = useRef<HTMLDivElement>(null);
  const fanfarePlayed = useRef(false);
  const info = TINFO[team];
  const isCentral = (CENTRAL as readonly TeamKey[]).includes(team);
  const leagueJa = isCentral ? 'セントラル・リーグ' : 'パシフィック・リーグ';
  const leagueEn = isCentral ? 'CENTRAL LEAGUE CHAMPIONS' : 'PACIFIC LEAGUE CHAMPIONS';
  const decided = record.w + record.l;
  const pct = decided > 0 ? (record.w / decided).toFixed(3).replace(/^0/, '') : '.000';
  const documentary = buildPennantClinchDocumentary({
    year,
    teamKey: team,
    wins: record.w,
    losses: record.l,
    draws: record.d,
    isHomeClinch: true,
  });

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
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, suspended]);

  return (
    <div className="series-celebration pennant-celebration" role="presentation" onClick={onClose}>
      <CelebrationStage scene="pennant" still={reduceEffects} />
      {!reduceEffects && <Confetti pieces={64} />}
      <div
        ref={cardRef}
        tabIndex={-1}
        className="series-celebration__card pennant-celebration__card celebration-card"
        role="dialog"
        aria-modal="true"
        aria-label={`${year}年 ${leagueJa}優勝 ${info.n}`}
        style={{ '--team-color': info.c } as CSSProperties}
        onClick={(event) => event.stopPropagation()}
      >
        <CelebrationTrophy kind="pennant" />
        <CelebrationSeal>優勝</CelebrationSeal>
        <div className="pennant-banner" aria-hidden="true">
          <span className="pennant-banner__year">{year}</span>
          <span className="pennant-banner__text">{leagueEn}</span>
        </div>

        <TeamCrest teamKey={team} size={52} />
        <p className="series-celebration__eyebrow">
          {year}年 {leagueJa}制覇
        </p>
        <h2 className="series-celebration__headline celebration-ribbon">祝・リーグ優勝！</h2>
        <p className="series-celebration__team">{info.n}</p>
        <p className="series-celebration__record">
          {record.w}勝{record.l}敗{record.d ? `${record.d}分` : ''}（勝率 {pct}） ・ 歓喜の胴上げ！
        </p>
        <p className="prose-clinch-doc">{documentary}</p>
        <p className="pennant-celebration__sub">
          クライマックスシリーズ ファイナルステージ進出（アドバンテージ1勝）
        </p>
        <Button onClick={onClose} color={info.c}>
          歓喜の輪を閉じる
        </Button>
      </div>
    </div>
  );
}
