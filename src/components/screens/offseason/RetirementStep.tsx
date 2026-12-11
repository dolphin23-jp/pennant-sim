import { useState } from 'react';

import type {
  AccumulatedStats,
  ClubCoachingStaff,
  CoachRole,
  Player,
  RetiredJerseyRecord,
  SeasonTitleRecord,
  TeamKey,
  YearlyPlayerRecords,
} from '../../../engine';
import {
  averageText,
  careerPath,
  COACH_ROLE_LABELS,
  earnedRunAverage,
  evaluateRetiredNumberEligibility,
  fieldingContextFromPlayer,
  formatManYen,
  holdPoints,
  playerWar,
} from '../../../engine';
import {
  buildRetirementSpeech,
  describeLegendRetirementMemorial,
} from '../../../presentation/prose';
import {
  contractStatus,
  roleLabel,
  signedNumber,
  uiPlayerOverall,
} from '../../../state/offseasonView';
import { Button, Card, EmptyState, SectionTitle } from '../../ui';
import type { JerseyHonour } from '../../widgets/careerMoments';
import { PlayerStatusBadges } from '../../widgets/PlayerStatusBadges';
import {
  RetirementCeremony,
  type RetirementCeremonySubject,
} from '../../widgets/RetirementCeremony';
import { BatterStatLine, PitcherStatLine } from '../../widgets/StatLine';

function RetirementRow({
  player,
  before,
  accumulated,
  selected,
  disabled = false,
  actionLabel = '引退させる',
  onToggle,
  onSelectPlayer,
}: {
  player: Player;
  /** The same player before this winter's growth. */
  before: Player | undefined;
  accumulated: AccumulatedStats;
  selected: boolean;
  disabled?: boolean;
  actionLabel?: string;
  onToggle(): void;
  /** Opens the player's detail; on the 歩み tab with 'narrative'. */
  onSelectPlayer(player: Player, tab?: 'narrative'): void;
}) {
  const now = uiPlayerOverall(player);
  const previous = before ? uiPlayerOverall(before) : null;
  const change = previous === null ? null : now - previous;
  return (
    <tr className={`retire-table__row${selected ? ' retire-table__row--selected' : ''}`}>
      <td className="retire-table__check">
        <label className="ui-check">
          <input
            type="checkbox"
            checked={selected}
            disabled={disabled && !selected}
            onChange={onToggle}
            aria-label={`${player.name}を${actionLabel}`}
          />
        </label>
      </td>
      <td className="retire-table__player">
        {player.jerseyNumber !== undefined && (
          <span className="jersey-pill">#{player.jerseyNumber}</span>
        )}
        <button
          type="button"
          className="roster-player-button"
          onClick={() => onSelectPlayer(player)}
          aria-label={`${player.name}の詳細を表示`}
        >
          {player.name}
        </button>
        <button
          type="button"
          className="retire-table__story"
          onClick={() => onSelectPlayer(player, 'narrative')}
          aria-label={`${player.name}の歩みを見る`}
        >
          歩み
        </button>
        <PlayerStatusBadges player={player} iconsOnly />
      </td>
      <td className="retire-table__role">{roleLabel(player)}</td>
      <td className="retire-table__age">{player.age}歳</td>
      <td className="retire-table__line">
        {player.isP ? (
          <PitcherStatLine player={player} accumulated={accumulated} />
        ) : (
          <BatterStatLine player={player} accumulated={accumulated} />
        )}
      </td>
      <td className="retire-table__salary">
        {player.salary != null ? formatManYen(player.salary) : '—'}
        <span className="retire-table__contract">{contractStatus(player)}</span>
      </td>
      <td
        className="retire-table__ovr"
        aria-label={
          previous === null
            ? `OVR ${now}`
            : `OVR 今季${previous}から来季${now}（${signedNumber(change ?? 0)}）`
        }
      >
        {previous !== null && <span className="retire-table__ovr-before">{previous}→</span>}
        <strong>{now}</strong>
        {change !== null && (
          <span
            className={`retire-table__ovr-change${change < 0 ? ' retire-table__ovr-change--down' : change > 0 ? ' retire-table__ovr-change--up' : ''}`}
          >
            {signedNumber(change)}
          </span>
        )}
      </td>
    </tr>
  );
}

/** 引退・戦力外: veterans the user may retire this winter, plus roster cuts for bloated squads. */
export function RetirementStep({
  candidates,
  previous,
  accumulated,
  careerAccumulated = {},
  awardHistory = [],
  yearlyStats = {},
  year = 2026,
  playerTeam,
  coachingStaff = {},
  coachOffers = [],
  retiredNumbers = [],
  onAppointCoach,
  onWithdrawCoachOffer,
  onRetireJersey,
  selectedIds,
  onToggle,
  releasePool = [],
  releaseIds = [],
  onToggleRelease,
  rosterCounts,
  onSelectPlayer,
  onBack,
  onConfirm,
  accent,
}: {
  candidates: Player[];
  /** Players as they were before this winter's growth, by id. */
  previous: Map<string, Player>;
  accumulated: AccumulatedStats;
  careerAccumulated?: AccumulatedStats;
  awardHistory?: readonly SeasonTitleRecord[];
  /** The year-by-year books: the clubs each player played for, for the farewell. */
  yearlyStats?: YearlyPlayerRecords;
  year?: number;
  playerTeam?: TeamKey;
  coachingStaff?: ClubCoachingStaff;
  /** Coaching posts offered to players on the list: they take them up when they retire. */
  coachOffers?: ReadonlyArray<{ role: CoachRole; playerId: string }>;
  retiredNumbers?: readonly RetiredJerseyRecord[];
  onAppointCoach?(role: CoachRole, player: Player): void;
  /** 8b: take back a coaching post offered on this list (nothing is final until 次へ). */
  onWithdrawCoachOffer?(playerId: string): void;
  onRetireJersey?(record: RetiredJerseyRecord): void;
  selectedIds: readonly string[];
  onToggle(playerId: string): void;
  releasePool?: Player[];
  releaseIds?: readonly string[];
  onToggleRelease?(playerId: string): void;
  rosterCounts?: {
    pitchers: number;
    fielders: number;
    minPitchers: number;
    minFielders: number;
  };
  /** Opens the player's detail; on the 歩み tab with 'narrative'. */
  onSelectPlayer(player: Player, tab?: 'narrative'): void;
  onBack(): void;
  onConfirm(): void;
  accent: string;
}) {
  const selectedRetire = candidates.filter((player) => selectedIds.includes(player.id));
  const selectedRelease = releasePool.filter((player) => releaseIds.includes(player.id));
  const count = selectedRetire.length;
  const releaseCount = selectedRelease.length;
  const [releaseOpen, setReleaseOpen] = useState(() =>
    rosterCounts ? rosterCounts.pitchers + rosterCounts.fielders > 63 : false,
  );
  /** J3: the retiree whose 引退セレモニー is on screen. Offered per retiree, not on 次へ: the
   * list can still change until then, and 次へ moves straight on to the FA market. */
  const [ceremony, setCeremony] = useState<RetirementCeremonySubject | null>(null);

  const pitchersAfter = rosterCounts
    ? rosterCounts.pitchers -
      selectedRetire.filter((player) => player.isP).length -
      selectedRelease.filter((player) => player.isP).length
    : 0;
  const fieldersAfter = rosterCounts
    ? rosterCounts.fielders -
      selectedRetire.filter((player) => !player.isP).length -
      selectedRelease.filter((player) => !player.isP).length
    : 0;
  const totalAfter = pitchersAfter + fieldersAfter;

  // 8b: every step's buttons read 「次へ：…」 / 「戻る：…」; this one says what it settles.
  const confirmLabel =
    count && releaseCount
      ? `${count}人引退・${releaseCount}人戦力外で次へ：FA`
      : count
        ? `${count}人を引退させて次へ：FA`
        : releaseCount
          ? `${releaseCount}人を戦力外にして次へ：FA`
          : '次へ：FA';

  return (
    <div className="offseason-step">
      <Card ariaLabel="引退管理">
        <div className="offseason-scene-banner offseason-scene-banner--farewell">
          <p className="offseason-scene-banner__eyebrow">CONTRACT &amp; ROSTER REVIEW</p>
          <SectionTitle>引退管理</SectionTitle>
          <p className="offseason-step__note">
            チェックした選手は今オフで引退します。35歳以上の選手から、衰えの大きい順に最大10人を表示しています。引退選手のコーチ招聘や功労者の永久欠番制定も行えます。
          </p>
        </div>
        {!candidates.length ? (
          <EmptyState>引退を検討する選手はいません。</EmptyState>
        ) : (
          <table className="retire-table">
            <caption className="visually-hidden">引退を検討する選手</caption>
            <thead>
              <tr>
                <th scope="col">引退</th>
                <th scope="col">選手</th>
                <th scope="col">役割</th>
                <th scope="col">年齢</th>
                <th scope="col">今季成績</th>
                <th scope="col">年俸</th>
                <th scope="col" className="retire-table__ovr">
                  OVR（今季→来季）
                </th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((player) => (
                <RetirementRow
                  key={player.id}
                  player={player}
                  before={previous.get(player.id)}
                  accumulated={accumulated}
                  selected={selectedIds.includes(player.id)}
                  onToggle={() => onToggle(player.id)}
                  onSelectPlayer={onSelectPlayer}
                />
              ))}
            </tbody>
          </table>
        )}
        {selectedRetire.length > 0 && (
          <div className="prose-retire-speeches" aria-label="引退予定選手の惜別コメントと処遇">
            {selectedRetire.map((player) => {
              const tk = typeof player.tk === 'string' ? (player.tk as TeamKey) : null;
              const path = careerPath(player, yearlyStats[player.id]);
              const seasons = path.seasons;
              const playerTitles = awardHistory.filter((a) => a.playerId === player.id);
              const speech = buildRetirementSpeech({
                playerId: player.id,
                playerName: player.name,
                isPitcher: player.isP,
                seasons,
                clubs: path.clubs,
                honorsCount: playerTitles.length,
                entry: path.entry,
                mlbSeasons: path.mlbSeasons,
              });
              const primaryCoachRole: CoachRole = player.isP ? 'pitching' : 'batting';
              const offered = coachOffers.find((offer) => offer.playerId === player.id);
              const alreadyCoach =
                Boolean(offered) ||
                Object.values(coachingStaff).some((c) => c?.playerId === player.id);
              const jerseyNum = player.jerseyNumber ?? 18;
              const alreadyRetiredNum =
                playerTeam != null &&
                retiredNumbers.some((r) => r.teamKey === playerTeam && r.number === jerseyNum);
              const careerLineObj = careerAccumulated[player.id];
              const eligibility = evaluateRetiredNumberEligibility(
                player,
                careerLineObj,
                awardHistory,
              );
              const careerWar = playerWar(careerLineObj, fieldingContextFromPlayer(player)) ?? 0;
              const isLegendMemorial =
                seasons >= 10 ||
                playerTitles.length >= 1 ||
                eligibility.eligible ||
                careerWar >= 15;
              const careerText = (() => {
                if (!careerLineObj) return `${seasons}季在籍`;
                if (careerLineObj.type === 'bat') {
                  return `${careerLineObj.g}試合 打率${averageText(careerLineObj.h, careerLineObj.ab)} ${careerLineObj.h}安打 ${careerLineObj.hr}本 ${careerLineObj.rbi}打点`;
                }
                const era = earnedRunAverage(careerLineObj);
                const hp = holdPoints(careerLineObj);
                return `${careerLineObj.g}登板 ${careerLineObj.w}勝${careerLineObj.l}敗${careerLineObj.sv > 0 ? ` ${careerLineObj.sv}S` : ''}${hp > 0 ? ` ${hp}HP` : ''} 防御率${era !== null ? era.toFixed(2) : '-.--'} ${careerLineObj.k}奪三振`;
              })();
              const ceremonyTeam = playerTeam ?? tk;
              const retiredRecord = retiredNumbers.find(
                (r) => r.playerId === player.id && r.teamKey === ceremonyTeam,
              );
              const honour: JerseyHonour | null = retiredRecord
                ? { kind: 'retired', number: retiredRecord.number, reason: retiredRecord.reason }
                : eligibility.eligible && !alreadyRetiredNum && player.jerseyNumber !== undefined
                  ? { kind: 'eligible', number: jerseyNum, reason: eligibility.reason }
                  : null;
              const openCeremony = ceremonyTeam
                ? () =>
                    setCeremony({
                      player,
                      teamKey: ceremonyTeam,
                      career: careerLineObj,
                      seasons,
                      clubs: path.clubs,
                      quote: speech.quote,
                      honour,
                    })
                : null;
              const memorial =
                isLegendMemorial && (tk ?? playerTeam)
                  ? describeLegendRetirementMemorial({
                      player,
                      teamKey: (tk ?? playerTeam) as TeamKey,
                      seasons,
                      careerWar,
                      careerLine: careerText,
                      titles: [...new Set(playerTitles.map((t) => t.titleLabel))],
                      year,
                    })
                  : null;
              return (
                <div
                  key={player.id}
                  className={`prose-mini-quote retire-honor-box${memorial ? ' retire-memorial-card' : ''}`}
                >
                  {memorial && (
                    <div className="retire-memorial-card__banner">
                      <span className="retire-memorial-card__badge">★ {memorial.badge}</span>
                      <h4 className="retire-memorial-card__headline">{memorial.headline}</h4>
                      <p className="retire-memorial-card__body">{memorial.body}</p>
                    </div>
                  )}
                  <strong>
                    引退コメント・
                    {player.jerseyNumber !== undefined ? `#${player.jerseyNumber} ` : ''}
                    {player.name}
                  </strong>
                  <span>{speech.quote}</span>
                  {(openCeremony || onAppointCoach || (onRetireJersey && eligibility.eligible)) && (
                    <div className="retire-honor-actions">
                      {openCeremony && (
                        <Button
                          color={accent}
                          onClick={openCeremony}
                          ariaLabel={`${player.name}の引退セレモニーを見る`}
                          className="retire-ceremony-open"
                        >
                          引退セレモニー
                        </Button>
                      )}
                      {onAppointCoach && !alreadyCoach && (
                        <>
                          <Button
                            color="var(--color-surface-muted)"
                            onClick={() => onAppointCoach(primaryCoachRole, player)}
                            ariaLabel={`${player.name}を${COACH_ROLE_LABELS[primaryCoachRole]}に招聘`}
                          >
                            {COACH_ROLE_LABELS[primaryCoachRole]}に招聘
                          </Button>
                          <Button
                            color="var(--color-surface-muted)"
                            onClick={() => onAppointCoach('farm', player)}
                            ariaLabel={`${player.name}を二軍育成チーフコーチに招聘`}
                          >
                            二軍育成コーチに招聘
                          </Button>
                        </>
                      )}
                      {alreadyCoach && (
                        <span className="exp-gauge-chip exp-gauge-chip--cleared">
                          {offered
                            ? `✓ ${COACH_ROLE_LABELS[offered.role]}に内定（引退の確定で就任${
                                coachingStaff[offered.role]
                                  ? `。現任の${coachingStaff[offered.role]!.name}は退任`
                                  : ''
                              }）`
                            : '✓ コーチ就任内定済'}
                        </span>
                      )}
                      {offered && onWithdrawCoachOffer && (
                        <Button
                          color="var(--color-surface-muted)"
                          onClick={() => onWithdrawCoachOffer(player.id)}
                          ariaLabel={`${player.name}への${COACH_ROLE_LABELS[offered.role]}の内定を取り消す`}
                        >
                          内定を取り消す
                        </Button>
                      )}
                      {onRetireJersey &&
                        playerTeam &&
                        eligibility.eligible &&
                        !alreadyRetiredNum && (
                          <Button
                            color={accent}
                            onClick={() =>
                              onRetireJersey({
                                teamKey: playerTeam,
                                number: jerseyNum,
                                playerId: player.id,
                                playerName: player.name,
                                isPitcher: player.isP,
                                honoredYear: year,
                                careerLine: eligibility.careerLine,
                                reason: eligibility.reason,
                              })
                            }
                            ariaLabel={`${player.name}の背番号${jerseyNum}を永久欠番に制定`}
                          >
                            🏆 背番号#{jerseyNum}を永久欠番に制定（{eligibility.reason}）
                          </Button>
                        )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {onToggleRelease && releasePool.length > 0 && (
        <details
          className="card draft-picked"
          aria-label="戦力外通告"
          open={releaseOpen}
          onToggle={(event) => setReleaseOpen(event.currentTarget.open)}
        >
          <summary className="draft-picked__summary">
            <span className="section-title">
              戦力外通告（34歳以下・単年契約
              {rosterCounts
                ? ` ／ 支配下 投手${pitchersAfter}・野手${fieldersAfter} 計${totalAfter}人`
                : ''}
              ）
            </span>
          </summary>
          <p className="offseason-step__note">
            ドラフトや補強で増えた支配下枠と年俸総額を整理できます（目安63人・最低 投手
            {rosterCounts?.minPitchers ?? 18}人／野手{rosterCounts?.minFielders ?? 22}
            人を維持）。複数年契約・新人・外国人選手は対象外です。
          </p>
          <table className="retire-table">
            <caption className="visually-hidden">戦力外通告の候補選手</caption>
            <thead>
              <tr>
                <th scope="col">戦力外</th>
                <th scope="col">選手</th>
                <th scope="col">役割</th>
                <th scope="col">年齢</th>
                <th scope="col">今季成績</th>
                <th scope="col">年俸</th>
                <th scope="col" className="retire-table__ovr">
                  OVR（今季→来季）
                </th>
              </tr>
            </thead>
            <tbody>
              {releasePool.map((player) => {
                const floorReached = rosterCounts
                  ? player.isP
                    ? pitchersAfter <= rosterCounts.minPitchers
                    : fieldersAfter <= rosterCounts.minFielders
                  : false;
                return (
                  <RetirementRow
                    key={player.id}
                    player={player}
                    before={previous.get(player.id)}
                    accumulated={accumulated}
                    selected={releaseIds.includes(player.id)}
                    disabled={floorReached}
                    actionLabel="戦力外にする"
                    onToggle={() => onToggleRelease(player.id)}
                    onSelectPlayer={onSelectPlayer}
                  />
                );
              })}
            </tbody>
          </table>
        </details>
      )}

      <div className="offseason-step__nav offseason-step__nav--split">
        <Button onClick={onBack} color="var(--color-surface-muted)">
          戻る：成長
        </Button>
        <Button onClick={onConfirm} color={accent}>
          {confirmLabel}
        </Button>
      </div>
      {ceremony && <RetirementCeremony subject={ceremony} onClose={() => setCeremony(null)} />}
    </div>
  );
}
