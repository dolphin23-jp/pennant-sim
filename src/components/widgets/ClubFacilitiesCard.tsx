import { TINFO } from '../../data';
import {
  availableFacilityFunds,
  canUpgradeFacility,
  DEPARTMENT_DESCRIPTIONS,
  DEPARTMENT_LABELS,
  effectiveScoutingPower,
  FACILITY_DEPARTMENTS,
  departmentUpkeep,
  facilityEffectSummary,
  facilityUpkeep,
  MAX_FACILITY_LEVEL,
  normalizeClubFacilitiesMap,
  scoutingRankLabel,
  type FacilityDepartment,
  type Team,
  type TeamKey,
  upkeepIncreaseOfUpgrade,
} from '../../engine';
import { describeFacilityStatusProse } from '../../presentation/prose';
import { useGameState } from '../../state/gameState';
import { Button, Card, SectionTitle } from '../ui';

export function ClubFacilitiesCard({
  team,
  teamKey,
  isOwnTeam,
}: {
  team: Team;
  teamKey: TeamKey;
  isOwnTeam: boolean;
}) {
  const game = useGameState();
  if (!game.teams) return null;

  const facilitiesMap = normalizeClubFacilitiesMap(game.clubFacilities, game.teams);
  const fac = facilitiesMap[teamKey];
  const scoutPower = effectiveScoutingPower(team, fac);
  const scoutRank = scoutingRankLabel(scoutPower);
  const available = availableFacilityFunds(team);
  const prose = describeFacilityStatusProse(team, fac, game.season.year);
  const accent = TINFO[teamKey].c;

  return (
    <Card
      ariaLabel={`${TINFO[teamKey].n}の球団設備・フロント投資`}
      className="club-facilities-card"
    >
      <div className="club-facilities-card__head">
        <div>
          <SectionTitle>球団設備・フロント投資</SectionTitle>
          <p className="club-facilities-card__sub">
            スカウト力 <strong>{scoutPower}</strong>（{scoutRank.rank}評価：{scoutRank.label}）
            {isOwnTeam && ` ／ 投資可能余力 ${available.toLocaleString('ja-JP')}万円`}
            {` ／ 年間維持費 ${facilityUpkeep(fac).toLocaleString('ja-JP')}万円`}
          </p>
          {isOwnTeam && (
            <p className="club-facilities-card__sub">
              維持費は毎年オフに内部留保から優先して支払います。払えないと、いちばん高いレベルの部門から1段ずつ縮小します。
            </p>
          )}
        </div>
        <span
          className={`scout-rank-badge scout-rank-badge--${scoutRank.rank.toLowerCase()}`}
          aria-label={`スカウトランク ${scoutRank.rank}`}
        >
          調査網 {scoutRank.rank}
        </span>
      </div>

      <p className="prose-facility-status">{prose}</p>

      <div className="club-facilities-grid">
        {FACILITY_DEPARTMENTS.map((dept: FacilityDepartment) => {
          const lv = fac[dept] ?? 1;
          const check = canUpgradeFacility(team, fac, dept);
          return (
            <div key={dept} className="facility-dept-box">
              <div className="facility-dept-box__top">
                <strong className="facility-dept-box__title">{DEPARTMENT_LABELS[dept]}</strong>
                <span className="facility-dept-box__lv">
                  Lv.{lv} / {MAX_FACILITY_LEVEL}
                </span>
              </div>
              <div
                className="facility-pips"
                aria-label={`レベル ${lv}（最大${MAX_FACILITY_LEVEL}）`}
              >
                {Array.from({ length: MAX_FACILITY_LEVEL }, (_, i) => (
                  <span key={i} className={`facility-pip${i < lv ? ' facility-pip--on' : ''}`} />
                ))}
              </div>
              <p className="facility-dept-box__effect">{facilityEffectSummary(dept, lv)}</p>
              <p className="facility-dept-box__desc">
                維持費 {departmentUpkeep(lv).toLocaleString('ja-JP')}万円／年
                {check.cost !== null &&
                  `（Lv.${lv + 1}で +${upkeepIncreaseOfUpgrade(lv).toLocaleString('ja-JP')}万円）`}
              </p>
              <p className="facility-dept-box__desc">{DEPARTMENT_DESCRIPTIONS[dept]}</p>
              {isOwnTeam && (
                <div className="facility-dept-box__action">
                  {check.cost === null ? (
                    <span className="exp-gauge-chip exp-gauge-chip--cleared">
                      ★ 最高設備レベル到達
                    </span>
                  ) : (
                    <Button
                      color={check.ok ? accent : 'var(--color-surface-muted)'}
                      disabled={!check.ok}
                      onClick={() => game.upgradeFacility(dept)}
                      ariaLabel={`${DEPARTMENT_LABELS[dept]}をLv${lv + 1}へ投資強化（${check.cost.toLocaleString('ja-JP')}万円）`}
                    >
                      Lv.{lv + 1}へ投資（{check.cost.toLocaleString('ja-JP')}万円）
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
