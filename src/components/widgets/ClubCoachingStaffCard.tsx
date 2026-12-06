import { useMemo, useState } from 'react';

import {
  displayOVR,
  COACH_ROLE_LABELS,
  evaluateRetiredNumberEligibility,
  type CoachRole,
  type Player,
  type TeamKey,
} from '../../engine';
import { buildRetiredNumberPlaque, describeCoachAppointmentQuote } from '../../presentation/prose';
import { useGameState } from '../../state/gameState';
import { useSettings } from '../../state/settings';
import { useConfirm } from '../ConfirmDialog';
import { Button, Card, EmptyState, SectionTitle } from '../ui';

const ROLES: CoachRole[] = ['batting', 'pitching', 'farm'];

export function ClubCoachingStaffCard({
  teamKey,
  isOwnTeam,
  onSelectPlayer,
}: {
  teamKey: TeamKey;
  isOwnTeam: boolean;
  onSelectPlayer(player: Player): void;
}) {
  const game = useGameState();
  const confirm = useConfirm();
  const { skipConfirmations } = useSettings();
  // 8b: an appointment is confirmed first, and can be taken back the same year.
  const appoint = async (role: CoachRole, player: Player) => {
    if (
      !skipConfirmations &&
      !(await confirm({
        title: `${player.name}を${COACH_ROLE_LABELS[role]}に招聘しますか？`,
        message: `就任中は毎オフに専門分野の能力底上げ指導を行います。${game.season.year}年のうちは、就任を取り消せます。`,
        confirmLabel: '招聘する',
      }))
    )
      return;
    game.appointCoach(role, player);
  };
  const dismiss = async (role: CoachRole, name: string) => {
    if (
      !skipConfirmations &&
      !(await confirm({
        title: `${name}を退任させますか？`,
        message: `${COACH_ROLE_LABELS[role]}は空席になります。OB選手から改めて招聘できます。`,
        confirmLabel: '退任させる',
        danger: true,
      }))
    )
      return;
    game.dismissCoach(role);
  };
  const [selectedCandidateByRole, setSelectedCandidateByRole] = useState<
    Partial<Record<CoachRole, string>>
  >({});

  // Retired alumni associated with this club (or any retired veteran for user's club if alumni list is short)
  const alumniCandidates = useMemo(() => {
    const clubRetired = game.retiredPlayers.filter((p) => p.tk === teamKey);
    const pool = clubRetired.length >= 3 ? clubRetired : game.retiredPlayers;
    return [...pool]
      .sort(
        (a, b) =>
          displayOVR(b, b.isP ? undefined : b.pos) - displayOVR(a, a.isP ? undefined : a.pos),
      )
      .slice(0, 30);
  }, [game.retiredPlayers, teamKey]);

  const clubRetiredNumbers = useMemo(
    () =>
      game.retiredNumbers.filter((r) => r.teamKey === teamKey).sort((a, b) => a.number - b.number),
    [game.retiredNumbers, teamKey],
  );

  // Qualifying retired club legends not yet honored with a retired number
  const legendCandidates = useMemo(() => {
    if (!isOwnTeam) return [];
    const honoredIds = new Set(clubRetiredNumbers.map((r) => r.playerId));
    const honoredNums = new Set(clubRetiredNumbers.map((r) => r.number));
    return game.retiredPlayers
      .filter((p) => p.tk === teamKey && !honoredIds.has(p.id))
      .flatMap((p) => {
        const num = p.jerseyNumber ?? 18;
        if (honoredNums.has(num)) return [];
        const check = evaluateRetiredNumberEligibility(
          p,
          game.leagueCareerAccumulated[p.id],
          game.awardHistory,
        );
        if (!check.eligible) return [];
        return [{ player: p, number: num, ...check }];
      })
      .slice(0, 4);
  }, [
    isOwnTeam,
    clubRetiredNumbers,
    game.retiredPlayers,
    teamKey,
    game.leagueCareerAccumulated,
    game.awardHistory,
  ]);

  return (
    <Card ariaLabel="コーチングスタッフ・永久欠番">
      <SectionTitle>コーチングスタッフ＆球団永久欠番</SectionTitle>
      {isOwnTeam ? (
        <>
          <p className="club-note" style={{ marginTop: 4, marginBottom: 12 }}>
            引退したOB選手を一軍打撃・投手コーチ、二軍育成チーフコーチに招聘できます。就任中は毎オフに専門分野の能力底上げ指導を行います。
          </p>
          <div className="coach-staff-grid">
            {ROLES.map((role) => {
              const appointed = game.coachingStaff[role];
              const rolePool = alumniCandidates.filter((p) =>
                role === 'pitching' ? p.isP : role === 'batting' ? !p.isP : true,
              );
              const chosenId = selectedCandidateByRole[role] ?? rolePool[0]?.id ?? '';
              const chosenPlayer = rolePool.find((p) => p.id === chosenId);

              return (
                <div key={role} className="coach-slot-card">
                  <div className="coach-slot-card__head">
                    <strong>{COACH_ROLE_LABELS[role]}</strong>
                    {appointed && (
                      <span
                        className="coach-slot-card__stars"
                        aria-label={`指導力 ${appointed.boostLevel}`}
                      >
                        {'★'.repeat(appointed.boostLevel)}
                      </span>
                    )}
                  </div>
                  {appointed ? (
                    <div className="coach-slot-card__body">
                      <div className="coach-slot-card__name">
                        {appointed.name}
                        <span className="coach-slot-card__meta">
                          （{appointed.appointedYear}年就任・{appointed.specialtyLabel}）
                        </span>
                      </div>
                      <p className="coach-slot-card__desc">{appointed.description}</p>
                      <p className="prose-coach-quote">
                        {describeCoachAppointmentQuote(appointed)}
                      </p>
                      {appointed.appointedYear === game.season.year ? (
                        <Button
                          color="var(--color-surface-muted)"
                          onClick={() => game.withdrawCoach(role)}
                          ariaLabel={`${COACH_ROLE_LABELS[role]}への${appointed.name}の就任を取り消す`}
                        >
                          就任を取り消す
                        </Button>
                      ) : (
                        <Button
                          color="var(--color-surface-muted)"
                          onClick={() => void dismiss(role, appointed.name)}
                          ariaLabel={`${COACH_ROLE_LABELS[role]}の${appointed.name}を退任させる`}
                        >
                          退任・交代する
                        </Button>
                      )}
                    </div>
                  ) : rolePool.length > 0 ? (
                    <div className="coach-slot-card__body">
                      <span className="coach-slot-card__vacant">空席（OB選手から招聘可能）</span>
                      <div className="coach-slot-card__controls">
                        <select
                          aria-label={`${COACH_ROLE_LABELS[role]}の候補OBを選択`}
                          className="ui-select"
                          value={chosenId}
                          onChange={(e) =>
                            setSelectedCandidateByRole((cur) => ({
                              ...cur,
                              [role]: e.target.value,
                            }))
                          }
                        >
                          {rolePool.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}（{p.isP ? '元投手' : `元${p.pos ?? '野手'}`}）
                            </option>
                          ))}
                        </select>
                        <Button
                          color="var(--color-accent)"
                          disabled={!chosenPlayer}
                          onClick={() => chosenPlayer && void appoint(role, chosenPlayer)}
                          ariaLabel={`${chosenPlayer?.name ?? '候補'}を${COACH_ROLE_LABELS[role]}に任命`}
                        >
                          就任要請
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <EmptyState>招聘可能な引退OB選手がまだいません。</EmptyState>
                  )}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <p className="club-note" style={{ marginTop: 4, marginBottom: 10 }}>
          他球団の永久欠番制定状況を確認できます（コーチ人事は自球団で操作可能です）。
        </p>
      )}

      <div className="club-label club-label--spaced">球団永久欠番</div>
      {clubRetiredNumbers.length > 0 ? (
        <div className="retired-jerseys-grid">
          {clubRetiredNumbers.map((rec) => {
            const pObj = game.retiredPlayers.find((p) => p.id === rec.playerId);
            return (
              <div key={`${rec.teamKey}:${rec.number}`} className="retired-jersey-plaque">
                <div className="retired-jersey-plaque__num">#{rec.number}</div>
                <div className="retired-jersey-plaque__info">
                  {pObj ? (
                    <button
                      type="button"
                      className="roster-player-button"
                      onClick={() => onSelectPlayer(pObj)}
                    >
                      {rec.playerName}
                    </button>
                  ) : (
                    <strong>{rec.playerName}</strong>
                  )}
                  <span className="retired-jersey-plaque__meta">
                    {rec.honoredYear}年制定 ・ {rec.reason}
                  </span>
                  <p className="retired-jersey-plaque__prose">{buildRetiredNumberPlaque(rec)}</p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="club-empty">現在制定されている永久欠番はありません。</div>
      )}

      {isOwnTeam && legendCandidates.length > 0 && (
        <div className="legend-retire-candidates">
          <div className="club-label club-label--spaced">
            永久欠番の制定候補（球団レジェンドOB）
          </div>
          {legendCandidates.map((cand) => (
            <div key={cand.player.id} className="legend-retire-row">
              <div>
                <strong>
                  #{cand.number} {cand.player.name}
                </strong>{' '}
                <span>
                  — {cand.reason}（{cand.careerLine}）
                </span>
              </div>
              <Button
                color="var(--color-accent)"
                onClick={() =>
                  game.retireJerseyNumber({
                    teamKey,
                    number: cand.number,
                    playerId: cand.player.id,
                    playerName: cand.player.name,
                    isPitcher: cand.player.isP,
                    honoredYear: game.season.year,
                    careerLine: cand.careerLine,
                    reason: cand.reason,
                  })
                }
                ariaLabel={`${cand.player.name}の背番号${cand.number}を永久欠番に制定`}
              >
                #{cand.number}を永久欠番にする
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
