import { useEffect, useRef, type CSSProperties } from 'react';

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
import { Button } from '../ui';
import { TeamCrest } from './TeamCrest';
import { useDialog } from './useDialog';

/** What the owner says when offering the job, from where the club finished. */
function pitchOf(rank: number | undefined): string {
  if (rank === 6) return '最下位からの再建を、あなたに託したい。';
  if (rank === 5) return '低迷を抜け出すきっかけをつくってほしい。';
  if (rank === 4) return 'あと一歩のAクラスへ、チームを押し上げてほしい。';
  return '新しい風を吹き込んでほしい。';
}

/**
 * The owner has dismissed the manager: the clubs offering the job, one to take. Shown until
 * one is taken (a reload shows it again); the winter opens at the chosen club.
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
  const dialogRef = useRef<HTMLDivElement>(null);
  // A choice that must be made: the back button leaves it open.
  useDialog(dialogRef, {});
  useEffect(() => {
    window.requestAnimationFrame(() =>
      dialogRef.current?.querySelector<HTMLButtonElement>('.job-offer button')?.focus(),
    );
  }, []);
  const leaving = TINFO[dismissal.teamKey];
  const strengthRank = (teamKey: TeamKey) => {
    const league = CENTRAL.includes(teamKey) ? CENTRAL : PACIFIC;
    return (
      [...league]
        .sort((first, second) => teamStrength(teams[second]) - teamStrength(teams[first]))
        .indexOf(teamKey) + 1
    );
  };
  return (
    <div className="player-modal-backdrop player-modal-backdrop--top" role="presentation">
      <div
        className="player-modal job-offers"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-offers-title"
        aria-describedby="job-offers-lead"
        tabIndex={-1}
      >
        <header className="player-modal__header">
          <div>
            <p className="job-offers__eyebrow">{dismissal.year}年オフ・監督解任</p>
            <h1 className="player-modal__title" id="job-offers-title">
              {leaving.n}の監督を解任されました
            </h1>
          </div>
        </header>
        <div className="player-modal__body">
          <p className="job-offers__lead" id="job-offers-lead">
            信頼度は{trust}。オーナーは今季限りでの退任を通告しました。監督就任の打診が
            {dismissal.offers.length}
            球団から届いています。選んだ球団でオフシーズンから指揮を執ります（オーナーの信頼度は
            {REHIRE_TRUST}から）。
          </p>
          <div className="job-offers__list">
            {dismissal.offers.map((teamKey) => {
              const club = teams[teamKey];
              const info = TINFO[teamKey];
              const standing = standings[teamKey];
              return (
                <section
                  key={teamKey}
                  className="card job-offer"
                  style={{ '--team-choice-color': info.c } as CSSProperties}
                  aria-label={`${info.n}からの打診`}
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
                </section>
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
