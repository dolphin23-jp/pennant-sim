import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { sound } from '../../../audio/sound';
import { TINFO } from '../../../data';
import type { SeasonHonorRecord, SeasonTitleRecord, TeamKey } from '../../../engine';
import { useSettings } from '../../../state/settings';
import { Confetti } from '../../widgets/Confetti';
import { ModalShell } from '../../widgets/ModalShell';
import { TeamCrest } from '../../widgets/TeamCrest';
import {
  buildCeremonyAwards,
  ceremonyCue,
  ceremonyShelves,
  ceremonyStepMs,
  ceremonyWinnersLine,
  type CeremonyAward,
} from './ceremonyAwards';

/** The curtain-up before the first award, while the drum rolls. */
const OPENING_MS = 1500;

/** What the spotlight shows for one award: the league, the award, who won it and with what. */
function AwardWords({ award }: { award: CeremonyAward }) {
  return (
    <div className="awards-ceremony__words-inner">
      <span className="awards-ceremony__eyebrow">{award.eyebrow}</span>
      <strong className="awards-ceremony__award">{award.label}</strong>
      {award.layout === 'roster' ? (
        <ul className="awards-ceremony__roster">
          {award.winners.map((winner) => (
            <li key={`${winner.position ?? ''}:${winner.playerId}`}>
              <span className="awards-ceremony__pos">{winner.position ?? '-'}</span>
              <span className="awards-ceremony__roster-name">{winner.playerName}</span>
              <span className="awards-ceremony__roster-team">{TINFO[winner.teamKey].ab}</span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="awards-ceremony__winners">
          {award.winners.map((winner) => (
            <li
              key={winner.playerId}
              className="awards-ceremony__winner"
              style={{ '--team-color': TINFO[winner.teamKey].c } as CSSProperties}
            >
              <span className="awards-ceremony__name">{winner.playerName}</span>
              <span className="awards-ceremony__team">
                <TeamCrest teamKey={winner.teamKey} size={18} />
                {TINFO[winner.teamKey].n}
              </span>
              <span className="awards-ceremony__detail">{winner.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The close: every trophy handed out tonight on its section's shelf, winners underneath. */
function CeremonyFinale({ awards }: { awards: readonly CeremonyAward[] }) {
  const shelves = useMemo(() => ceremonyShelves(awards), [awards]);
  return (
    <div className="awards-ceremony__finale">
      {shelves.map((shelf) => (
        <section
          key={shelf.section}
          className="awards-ceremony__shelf"
          aria-label={`${shelf.label}の受賞者`}
        >
          <h3 className="awards-ceremony__shelf-label">{shelf.label}</h3>
          <ol className="awards-ceremony__lineup">
            {shelf.awards.map((award, index) => (
              <li
                key={award.key}
                className="awards-ceremony__item"
                style={{ '--i': award.trophy, '--n': Math.min(index, 14) } as CSSProperties}
              >
                <span className="awards-ceremony__mini-trophy" aria-hidden="true" />
                <span className="awards-ceremony__item-label">{award.label}</span>
                <span className="awards-ceremony__item-names">{ceremonyWinnersLine(award)}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/**
 * 表彰式: the season's awards handed out one at a time on the awards stage (award-stage.webp).
 * For each, a spotlight swings across the curtain and settles, the award's trophy rises into
 * its light, and the award, the winner, the club and the figures appear; the next is called
 * after a couple of seconds, or at once with 次へ or a press on the stage. スキップ goes
 * straight to the close, where every trophy shown stands on a shelf with its winners. The
 * drum rolls before the first award; the MVP-class honours get the fanfare, the rest a chime.
 * Escape, 閉じる or the back button close it. Under 演出を控えめに it opens on the first award
 * and holds still: no curtain-up, no swing or rise, and nothing moves on until 次へ.
 */
export function AwardsCeremony({
  year,
  awards,
  onClose,
}: {
  year: number;
  awards: readonly CeremonyAward[];
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const finale = awards.length;
  const start = reduceEffects ? 0 : -1;
  const [step, setStep] = useState(start);
  const [playing, setPlaying] = useState(!reduceEffects);
  const closeRef = useRef<HTMLButtonElement>(null);
  const sounded = useRef<number | null>(null);
  const award = step >= 0 && step < finale ? awards[step] : undefined;
  const atFinale = step >= finale;

  // One sound per step, however often the effect runs for it.
  useEffect(() => {
    if (sounded.current === step) return;
    sounded.current = step;
    if (step < 0) sound.play('drumroll');
    else if (award) sound.play(ceremonyCue(award));
    else sound.play('cheer');
  }, [step, award]);

  useEffect(() => {
    if (!playing || atFinale) return;
    const timer = window.setTimeout(
      () => setStep((current) => Math.min(current + 1, finale)),
      award ? ceremonyStepMs(award) : OPENING_MS,
    );
    return () => window.clearTimeout(timer);
  }, [playing, atFinale, award, finale, step]);

  // At the close the buttons change: focus goes to 閉じる rather than to nowhere.
  useEffect(() => {
    if (!atFinale) return;
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [atFinale]);

  const next = () => setStep((current) => Math.min(current + 1, finale));
  const restart = () => {
    sounded.current = null;
    setStep(start);
    setPlaying(!reduceEffects);
  };

  return (
    <ModalShell
      onClose={onClose}
      backdropClassName="awards-ceremony"
      className={`awards-ceremony__dialog${atFinale ? ' awards-ceremony__dialog--finale' : ''}`}
      label={`${year}年度 表彰式`}
      closeOnBackdrop={false}
      backdropContent={
        <>
          <div className="awards-ceremony__stage" aria-hidden="true" />
          {atFinale && !reduceEffects && <Confetti pieces={44} />}
        </>
      }
    >
      <header className="awards-ceremony__head">
        <p className="awards-ceremony__title">
          <span>NPB AWARDS</span> {year}年度 表彰式
        </p>
        <button
          type="button"
          className="awards-ceremony__close"
          onClick={onClose}
          aria-label="表彰式を閉じる"
        >
          ×
        </button>
      </header>
      {/* A press on the stage calls the next award, as 次へ does. */}
      <div
        className={`awards-ceremony__main${award?.layout === 'roster' ? ' awards-ceremony__main--roster' : ''}`}
        onClick={atFinale ? undefined : next}
      >
        {award && (
          // The light swings in from alternate sides, award by award.
          <div
            key={award.key}
            className="awards-ceremony__spot"
            style={{ '--sweep': step % 2 ? 1 : -1 } as CSSProperties}
            aria-hidden="true"
          >
            <span className="awards-ceremony__beam" />
            <span className="awards-ceremony__pool" />
            <span
              className="awards-ceremony__trophy"
              style={{ '--i': award.trophy } as CSSProperties}
            />
            <span className="awards-ceremony__glint" />
          </div>
        )}
        <div className="awards-ceremony__words" role="status">
          {award ? (
            <AwardWords key={award.key} award={award} />
          ) : atFinale ? (
            <div className="awards-ceremony__words-inner">
              <span className="awards-ceremony__eyebrow">{year}年度</span>
              <strong className="awards-ceremony__award">受賞者一覧</strong>
            </div>
          ) : (
            <div className="awards-ceremony__words-inner awards-ceremony__opening">
              <span className="awards-ceremony__eyebrow">NPB AWARDS {year}</span>
              <strong className="awards-ceremony__award">{year}年度 表彰式</strong>
              <span className="awards-ceremony__detail">全{finale}部門</span>
            </div>
          )}
        </div>
        {atFinale && <CeremonyFinale awards={awards} />}
      </div>
      <footer className="awards-ceremony__controls">
        <span className="awards-ceremony__count">
          {atFinale || step < 0 ? `全${finale}部門` : `${step + 1} / ${finale}`}
        </span>
        {atFinale ? (
          <>
            <button type="button" className="awards-ceremony__button" onClick={restart}>
              最初から
            </button>
            <button
              ref={closeRef}
              type="button"
              className="awards-ceremony__button awards-ceremony__button--primary"
              onClick={onClose}
            >
              閉じる
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="awards-ceremony__button"
              onClick={() => setPlaying((current) => !current)}
            >
              {playing ? '一時停止' : '自動で進む'}
            </button>
            <button
              type="button"
              className="awards-ceremony__button"
              onClick={() => setStep(finale)}
            >
              スキップ
            </button>
            <button
              type="button"
              className="awards-ceremony__button awards-ceremony__button--primary"
              onClick={next}
            >
              次へ
            </button>
          </>
        )}
      </footer>
    </ModalShell>
  );
}

/**
 * 「表彰式を見る」: opens the ceremony for a season's titles and honours, the user's league
 * first. Nothing to hand out, no button. The awards are fixed as it opens, so a postseason
 * game finishing behind it cannot shift the order mid-ceremony.
 */
export function AwardsCeremonyButton({
  year,
  titles,
  honors,
  ownTeam,
  className,
}: {
  year: number;
  titles: readonly SeasonTitleRecord[];
  honors: readonly SeasonHonorRecord[];
  ownTeam?: TeamKey | null;
  className?: string;
}) {
  const [shown, setShown] = useState<CeremonyAward[] | null>(null);
  const awards = useMemo(
    () => buildCeremonyAwards({ titles, honors, ownTeam }),
    [titles, honors, ownTeam],
  );
  if (!awards.length) return null;
  return (
    <>
      <button
        type="button"
        className={`awards-ceremony-open${className ? ` ${className}` : ''}`}
        onClick={() => setShown(awards)}
      >
        <span className="awards-ceremony-open__cup" aria-hidden="true" />
        表彰式を見る
      </button>
      {shown && <AwardsCeremony year={year} awards={shown} onClose={() => setShown(null)} />}
    </>
  );
}
