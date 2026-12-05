import { TINFO } from '../../data';
import {
  difficultyRules,
  formatManYen,
  GRADE_LABEL,
  isDismissalRisk,
  managerTenures,
  MID_TERM_LABEL,
  midTermDetail,
  midTermProgress,
  POSTSEASON_REACH_LABEL,
  seasonResultLabel,
  trustLabel,
  trustStepsText,
  type ManagerRecord,
  type ManagerSeason,
  type MidTermGoal,
  type TeamKey,
} from '../../engine';
import { buildOwnerVerdictQuote } from '../../presentation/prose';
import { useOptionalGameState } from '../../state/gameState';
import { Card, SectionTitle } from '../ui';
import { Term } from './Term';

function TrustMeter({ trust, label }: { trust: number; label?: string }) {
  return (
    <div className="manager-trust">
      <div className="manager-trust__row">
        <span>{label ?? <Term id="trust">オーナーの信頼</Term>}</span>
        <strong>
          {trust}・{trustLabel(trust)}
        </strong>
      </div>
      <div
        className="manager-trust__bar"
        role="meter"
        aria-label={`オーナーの信頼度 ${trust}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={trust}
      >
        <div
          className={`manager-trust__fill${trust < 40 ? ' manager-trust__fill--low' : ''}`}
          style={{ width: `${trust}%` }}
        />
      </div>
    </div>
  );
}

/** One season's evaluation: the grade on a scoreboard lamp, goal against result, and the
 * owner's words. */
export function ManagerSeasonCard({ season }: { season: ManagerSeason }) {
  const ctx = useOptionalGameState();
  const teamKey = season.teamKey ?? ctx?.playerTeam ?? 'giants';
  const delta = season.trustAfter - season.trustBefore;
  const steps = trustStepsText(season);
  return (
    <Card ariaLabel={`${season.year}年の監督評価`} className="manager-card">
      <SectionTitle>監督評価</SectionTitle>
      <div className="manager-card__body">
        <div
          className={`manager-card__grade manager-card__grade--${season.grade}`}
          role="img"
          aria-label={`評価 ${season.grade}（${GRADE_LABEL[season.grade]}）`}
        >
          <span aria-hidden="true">{season.grade}</span>
          <small aria-hidden="true">{GRADE_LABEL[season.grade]}</small>
        </div>
        <div className="manager-card__detail">
          <div className="manager-card__line">
            目標「{season.targetLabel}」→ 結果 <strong>{seasonResultLabel(season)}</strong>
          </div>
          <blockquote className="manager-card__comment">
            {buildOwnerVerdictQuote(season, season.trustAfter, teamKey)}
          </blockquote>
          <div className="manager-card__line">
            信頼度 {season.trustBefore} → <strong>{season.trustAfter}</strong>（
            {delta >= 0 ? `+${delta}` : delta}）
            {season.budgetChange !== 0 &&
              (season.reserveGrant
                ? ` ・ 予算は上限、補強資金+${formatManYen(season.reserveGrant)}`
                : ` ・ 来季予算 ${season.budgetChange > 0 ? '+' : ''}${Math.round(season.budgetChange * 100)}%`)}
          </div>
          {steps && <div className="manager-card__line manager-card__line--sub">内訳：{steps}</div>}
          {season.midTerm && (
            <div className="manager-card__line">
              中期計画「{MID_TERM_LABEL[season.midTerm.kind]}」
              {season.midTerm.result === 'achieved' ? 'を達成' : 'は未達'}（信頼度
              {season.midTerm.trust >= 0 ? '+' : ''}
              {season.midTerm.trust}）
            </div>
          )}
          {season.dismissed && (
            <div className="manager-card__line manager-card__line--warn">
              この評価で監督を解任された。
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

const PLAN_RESULT_LABEL: Record<NonNullable<MidTermGoal['result']>, string> = {
  achieved: '達成',
  failed: '未達',
  abandoned: '解任で中断',
};

/** The three-year plan running now, how far a count plan has got, and the plans ended. */
function MidTermPlanSummary({ record }: { record: ManagerRecord }) {
  const ctx = useOptionalGameState();
  const plan = record.midTerm;
  const team = plan && ctx?.teams ? ctx.teams[plan.teamKey] : null;
  const progress = plan && team && ctx ? midTermProgress(plan, team, ctx.leagueAccumulated) : null;
  const ended = record.midTermHistory ?? [];
  if (!plan && !ended.length) return null;
  return (
    <div className="manager-plan" aria-label="中期計画">
      {plan && (
        <p className="manager-card__goal">
          中期計画（{plan.fromYear}〜{plan.toYear}年）：<strong>{MID_TERM_LABEL[plan.kind]}</strong>
          ・{midTermDetail(plan)}
          {progress && `（今季の主力で${progress.count}/${progress.target}人）`}
        </p>
      )}
      {ended.length > 0 && (
        <ul className="manager-plan__history">
          {[...ended].reverse().map((entry) => (
            <li key={`${entry.teamKey}:${entry.fromYear}`}>
              {entry.fromYear}〜{entry.toYear}年 {TINFO[entry.teamKey].ab}「
              {MID_TERM_LABEL[entry.kind]}」
              <strong
                className={
                  entry.result === 'achieved' ? 'manager-plan__done' : 'manager-plan__miss'
                }
              >
                {entry.result ? PLAN_RESULT_LABEL[entry.result] : ''}
                {entry.result === 'achieved' && entry.settledYear
                  ? `（${entry.settledYear}年）`
                  : ''}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The manager's whole tenure: current trust, and every season's goal, result and grade. */
export function ManagerHistoryCard({
  record,
  playerTeam,
}: {
  record: ManagerRecord;
  /** The club the user manages now: the tenure of a save from before clubs could change. */
  playerTeam?: TeamKey | null;
}) {
  const tenures = playerTeam
    ? managerTenures(record, playerTeam, record.expectation?.year ?? 2026)
    : (record.tenures ?? []);
  const severalClubs = tenures.length > 1;
  const dismissalLine = difficultyRules(record.difficulty).dismissalTrust;
  return (
    <Card ariaLabel="監督の歩み" className="manager-card">
      <SectionTitle>監督の歩み</SectionTitle>
      <TrustMeter trust={record.trust} />
      <p className="manager-card__goal">
        難易度：<strong>{difficultyRules(record.difficulty).label}</strong>
        {dismissalLine === null
          ? '（解任なし）'
          : `（シーズン終了時に信頼度${dismissalLine === 0 ? '0' : `${dismissalLine}以下`}で解任）`}
      </p>
      {isDismissalRisk(record.trust, record.difficulty) && (
        <p className="manager-card__goal manager-card__line--warn">
          解任の危機：今季も目標を大きく割ると、オーナーは監督交代に踏み切る。
        </p>
      )}
      <MidTermPlanSummary record={record} />
      {severalClubs && (
        <p className="manager-card__goal" aria-label="指揮した球団">
          {tenures
            .map(
              (tenure) =>
                `${TINFO[tenure.teamKey].ab} ${tenure.fromYear}–${tenure.toYear ?? ''}${tenure.dismissed ? '（解任）' : ''}`,
            )
            .join(' → ')}
        </p>
      )}
      {record.expectation && (
        <p className="manager-card__goal">
          {record.expectation.year}年の目標：<strong>{record.expectation.label}</strong>
          （戦力はリーグ{record.expectation.strengthRank}番手
          {record.expectation.previousRank ? `・昨季${record.expectation.previousRank}位` : ''}）
        </p>
      )}
      {record.history.length > 0 ? (
        <div className="table-scroll">
          <table className="data-table manager-history">
            <thead>
              <tr>
                <th scope="col">年</th>
                {severalClubs && <th scope="col">球団</th>}
                <th scope="col">目標</th>
                <th scope="col">順位</th>
                <th scope="col">ポストシーズン</th>
                <th scope="col">評価</th>
                <th scope="col">信頼度</th>
              </tr>
            </thead>
            <tbody>
              {[...record.history].reverse().map((season) => (
                <tr key={season.year}>
                  <th scope="row">{season.year}</th>
                  {severalClubs && <td>{TINFO[season.teamKey ?? tenures[0]!.teamKey].ab}</td>}
                  <td>{season.targetLabel}</td>
                  <td>{season.finalRank === 1 ? '優勝' : `${season.finalRank}位`}</td>
                  <td>{POSTSEASON_REACH_LABEL[season.postseason]}</td>
                  <td>
                    <span className={`manager-history__grade manager-card__grade--${season.grade}`}>
                      {season.grade}
                    </span>
                  </td>
                  <td>
                    {season.trustAfter}
                    {season.dismissed ? '（解任）' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="manager-card__empty">
          シーズンを終えると、オーナーの評価がここに積み重なります。
        </p>
      )}
    </Card>
  );
}
