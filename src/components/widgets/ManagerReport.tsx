import { TINFO } from '../../data';
import {
  buildOwnerVerdictQuote,
  difficultyRules,
  GRADE_LABEL,
  isDismissalRisk,
  managerTenures,
  POSTSEASON_REACH_LABEL,
  seasonResultLabel,
  trustLabel,
  type ManagerRecord,
  type ManagerSeason,
  type TeamKey,
} from '../../engine';
import { useOptionalGameState } from '../../state/gameState';
import { Card, SectionTitle } from '../ui';

function TrustMeter({ trust, label }: { trust: number; label?: string }) {
  return (
    <div className="manager-trust">
      <div className="manager-trust__row">
        <span>{label ?? 'オーナーの信頼'}</span>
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
              ` ・ 来季予算 ${season.budgetChange > 0 ? '+' : ''}${Math.round(season.budgetChange * 100)}%`}
          </div>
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
          : `（シーズン終了時に信頼度${dismissalLine}以下で解任）`}
      </p>
      {isDismissalRisk(record.trust, record.difficulty) && (
        <p className="manager-card__goal manager-card__line--warn">
          解任の危機：今季も目標を大きく割ると、オーナーは監督交代に踏み切る。
        </p>
      )}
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
          （戦力はリーグ{record.expectation.strengthRank}番手）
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
