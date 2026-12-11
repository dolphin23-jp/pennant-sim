import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { CENTRAL, PACIFIC, TINFO } from '../../data';
import {
  effectiveBudget,
  formatManYen,
  REHIRE_TRUST,
  teamStrength,
  type ManagerDismissal,
  type StandingRecord,
  type TeamKey,
  type Teams,
} from '../../engine';
import { useSettings } from '../../state/settings';
import { MASTHEAD } from '../newspaper/newspaperLayout';
import { Button } from '../ui';
import { dismissalKey } from './careerMoments';
import { OfferEnvelope, type EnvelopeState } from './OfferEnvelope';
import { TeamCrest } from './TeamCrest';
import { useDialog } from './useDialog';

/** What the owner says when offering the job, from where the club finished. */
function pitchOf(rank: number | undefined): string {
  if (rank === 6) return '最下位からの再建を、あなたに託したい。';
  if (rank === 5) return '低迷を抜け出すきっかけをつくってほしい。';
  if (rank === 4) return 'あと一歩のAクラスへ、チームを押し上げてほしい。';
  return '新しい風を吹き込んでほしい。';
}

/** The paper lands (spectacle.css paper-drop) about here: the thud. */
const LANDING_MS = 560;
/** The seal breaks and the letter rises out of the envelope. */
const OPENING_MS = 920;

/** Dismissals whose paper has dropped in this session, and the envelopes opened since: a
 * return from the title screen finds the table as it was left. */
const dropped = new Set<string>();
const openedBy = new Map<string, Set<TeamKey>>();

/**
 * The owner has dismissed the manager: the clubs offering the job, one to take. Shown until
 * one is taken (a reload shows it again); the winter opens at the chosen club. First a 号外
 * drops in with the dismissal across it (the newspaper's own drop, spectacle.css); then the
 * offers are dealt onto the table as sealed envelopes, each with its club's crest in the wax.
 * Opening one (a click, Enter or Space on it) breaks the seal and brings out the offer and
 * its button. Under 演出を控えめに the paper stands still and every letter is already open.
 */
export function JobOffersModal({
  dismissal,
  teams,
  standings,
  trust,
  onTake,
  onGoToTitle,
}: {
  dismissal: ManagerDismissal;
  teams: Teams;
  standings: Record<TeamKey, StandingRecord>;
  trust: number;
  onTake(teamKey: TeamKey): void;
  onGoToTitle(): void;
}) {
  const { reduceEffects } = useSettings();
  const dialogRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef(new Map<TeamKey, HTMLElement>());
  const key = dismissalKey(dismissal);
  // Read once, as it opens: the paper drops and the envelopes are dealt the first time only.
  const [dropping] = useState(() => !reduceEffects && !dropped.has(key));
  const [states, setStates] = useState<Partial<Record<TeamKey, EnvelopeState>>>(() => {
    const opened = openedBy.get(key);
    return Object.fromEntries(
      dismissal.offers.map((teamKey) => [
        teamKey,
        reduceEffects || opened?.has(teamKey) ? 'open' : 'sealed',
      ]),
    );
  });
  const timers = useRef<number[]>([]);

  // A choice that must be made: the back button leaves it open.
  useDialog(dialogRef, {});
  useEffect(() => {
    dropped.add(key);
    window.requestAnimationFrame(() =>
      dialogRef.current?.querySelector<HTMLButtonElement>('.job-offer button')?.focus(),
    );
    if (!dropping) return undefined;
    sound.play('paper');
    const thud = window.setTimeout(() => sound.play('stamp'), LANDING_MS);
    return () => window.clearTimeout(thud);
  }, [key, dropping]);
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  // 演出を控えめに turned on while the table is out: whatever is still sealed opens.
  useEffect(() => {
    if (!reduceEffects) return;
    setStates((current) =>
      Object.fromEntries(Object.keys(current).map((teamKey) => [teamKey, 'open'])),
    );
  }, [reduceEffects]);

  const remember = (teamKeys: readonly TeamKey[]) => {
    const opened = openedBy.get(key) ?? new Set<TeamKey>();
    for (const teamKey of teamKeys) opened.add(teamKey);
    openedBy.set(key, opened);
  };

  const open = (teamKeys: readonly TeamKey[], focus: TeamKey | null) => {
    const sealed = teamKeys.filter((teamKey) => states[teamKey] === 'sealed');
    if (!sealed.length) return;
    remember(sealed);
    const settle = reduceEffects ? 'open' : 'opening';
    setStates((current) => ({
      ...current,
      ...Object.fromEntries(sealed.map((teamKey) => [teamKey, settle])),
    }));
    // Focus goes to the letter as it comes out, so Tab goes on to its button.
    if (focus) window.requestAnimationFrame(() => sectionRefs.current.get(focus)?.focus());
    if (reduceEffects) return;
    sound.play('paper');
    timers.current.push(
      window.setTimeout(
        () =>
          setStates((current) => ({
            ...current,
            ...Object.fromEntries(sealed.map((teamKey) => [teamKey, 'open'])),
          })),
        OPENING_MS,
      ),
    );
  };

  const leaving = TINFO[dismissal.teamKey];
  const strengthRank = (teamKey: TeamKey) => {
    const league = CENTRAL.includes(teamKey) ? CENTRAL : PACIFIC;
    return (
      [...league]
        .sort((first, second) => teamStrength(teams[second]) - teamStrength(teams[first]))
        .indexOf(teamKey) + 1
    );
  };
  const sealedCount = dismissal.offers.filter((teamKey) => states[teamKey] === 'sealed').length;
  return (
    <div className="player-modal-backdrop player-modal-backdrop--top" role="presentation">
      <div
        className={`player-modal job-offers${dropping ? ' job-offers--dropping' : ''}`}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-offers-title"
        aria-describedby="job-offers-lead"
        tabIndex={-1}
      >
        <div className="player-modal__body job-offers__body">
          <div className="dismissal-paper-wrap">
            <article
              className={`paper dismissal-paper${dropping ? '' : ' dismissal-paper--still'}`}
              style={{ '--paper-team': leaving.c } as CSSProperties}
            >
              <header className="paper__masthead">
                <div>
                  <div className="paper__title">{MASTHEAD}</div>
                  <div className="paper__date">{dismissal.year}年オフ</div>
                </div>
                <div className="paper__edition">号外</div>
              </header>
              <h1 className="dismissal-paper__headline" id="job-offers-title">
                <span className="dismissal-paper__club">{leaving.n}</span>
                <span className="dismissal-paper__banner">監督解任</span>
              </h1>
              <p className="dismissal-paper__sub">
                {`オーナーが今季限りでの退任を通告\u3000信頼度${trust}`}
              </p>
            </article>
          </div>
          <p className="job-offers__lead" id="job-offers-lead">
            {leaving.n}の監督を解任されました。信頼度は{trust}
            。オーナーは今季限りでの退任を通告しました。監督就任の打診が
            {dismissal.offers.length}
            球団から封書で届いています。開封して条件を確かめ、選んだ球団でオフシーズンから指揮を執ります（オーナーの信頼度は
            {REHIRE_TRUST}から）。
          </p>
          {sealedCount > 1 && (
            <div className="job-offers__open-all">
              <button
                type="button"
                className="job-offers__open-all-button"
                onClick={() => open(dismissal.offers, null)}
              >
                すべて開封する
              </button>
            </div>
          )}
          <div className="job-offers__list">
            {dismissal.offers.map((teamKey, index) => {
              const club = teams[teamKey];
              const info = TINFO[teamKey];
              const standing = standings[teamKey];
              return (
                <OfferEnvelope
                  key={teamKey}
                  ref={(element) => {
                    if (element) sectionRefs.current.set(teamKey, element);
                    else sectionRefs.current.delete(teamKey);
                  }}
                  teamKey={teamKey}
                  index={index}
                  state={states[teamKey] ?? 'open'}
                  dealt={dropping}
                  onOpen={() => open([teamKey], teamKey)}
                >
                  <div className="job-offer__head">
                    <TeamCrest teamKey={teamKey} size={40} />
                    <div>
                      <div className="job-offer__name">{info.n}</div>
                      <div className="job-offer__league">
                        {CENTRAL.includes(teamKey) ? 'セ・リーグ' : 'パ・リーグ'}
                      </div>
                    </div>
                  </div>
                  <dl className="job-offer__facts">
                    <div>
                      <dt>今季</dt>
                      <dd>
                        {standing?.rank ?? '-'}位
                        {standing ? `（${standing.w}勝${standing.l}敗${standing.d}分）` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt>戦力</dt>
                      <dd>リーグ{strengthRank(teamKey)}番手</dd>
                    </div>
                    <div>
                      <dt>編成資金</dt>
                      <dd>{formatManYen(effectiveBudget(club))}</dd>
                    </div>
                  </dl>
                  <p className="job-offer__pitch">オーナー「{pitchOf(standing?.rank)}」</p>
                  <Button
                    onClick={() => onTake(teamKey)}
                    color={info.c}
                    ariaLabel={`${info.n}の監督に就任する`}
                  >
                    この球団の監督に就任
                  </Button>
                </OfferEnvelope>
              );
            })}
          </div>
          <p className="job-offers__note">
            タイトルへ戻っても、この打診は次に再開したときに残っています。
            <Button onClick={onGoToTitle} color="var(--color-surface-muted)">
              タイトルへ戻る
            </Button>
          </p>
        </div>
      </div>
    </div>
  );
}
