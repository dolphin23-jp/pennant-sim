import { useMemo } from 'react';

import { TINFO } from '../../data';
import {
  analyzeClubStrength,
  formatSignedRuns,
  formatWar,
  type AccumulatedStats,
  type Player,
  type PositionSlotAnalysis,
  type StrengthGrade,
  type TeamKey,
  type Teams,
} from '../../engine';
import { buildClubStrengthSummaryParagraph } from '../../presentation/prose';
import { Card, SectionTitle, TermTooltip } from '../ui';
import { PHONE_TABLE_QUERY, useMediaQuery } from './useMediaQuery';

const GRADE_TONE: Record<StrengthGrade, string> = {
  S: 'strength-grade--s',
  A: 'strength-grade--a',
  B: 'strength-grade--b',
  C: 'strength-grade--c',
  D: 'strength-grade--d',
};

const DIAGNOSIS_TONE: Record<PositionSlotAnalysis['diagnosis'], string> = {
  盤石: 'slot-diag--strong',
  '充実・余剰': 'slot-diag--surplus',
  安定: 'slot-diag--ok',
  層が薄い: 'slot-diag--thin',
  世代交代急務: 'slot-diag--aging',
  最優先補強: 'slot-diag--urgent',
};

function SlotMobileCard({
  row,
  onSelectPlayer,
}: {
  row: PositionSlotAnalysis;
  onSelectPlayer(player: Player): void;
}) {
  return (
    <article className="strength-mobile-card">
      <div className="strength-mobile-card__head">
        <span className={`strength-grade ${GRADE_TONE[row.grade]}`}>{row.grade}</span>
        <strong>{row.label}</strong>
        <span className="strength-mobile-card__rank">12球団{row.leagueRank}位</span>
        <span className={`slot-diag ${DIAGNOSIS_TONE[row.diagnosis]}`}>{row.diagnosis}</span>
      </div>
      <div className="strength-mobile-card__body">
        <div>
          <span className="strength-mobile-card__label">主力：</span>
          {row.starter ? (
            <button
              type="button"
              className="roster-player-button"
              onClick={() => onSelectPlayer(row.starter!)}
            >
              {row.starter.name}
            </button>
          ) : (
            '不在'
          )}
          {row.starter && (
            <span className="strength-mobile-card__sub">
              （{row.starter.age}歳・OVR {row.starterOvr}
              {row.starterWar !== null ? `・WAR ${formatWar(row.starterWar)}` : ''}）
            </span>
          )}
        </div>
        <div>
          <span className="strength-mobile-card__label">将来性({row.futureOutlook})：</span>
          {row.prospect ? (
            <>
              <button
                type="button"
                className="roster-player-button"
                onClick={() => onSelectPlayer(row.prospect!)}
              >
                {row.prospect.name}
              </button>
              <span className="strength-mobile-card__sub">
                （{row.prospect.age}歳・潜在 {row.prospectPotentialOvr}）
              </span>
            </>
          ) : (
            <span className="strength-mobile-card__sub">25歳以下の候補なし</span>
          )}
        </div>
      </div>
    </article>
  );
}

export function TeamStrengthAnalysis({
  teams,
  teamKey,
  statsSource,
  onSelectPlayer,
}: {
  teams: Teams;
  teamKey: TeamKey;
  statsSource: AccumulatedStats;
  onSelectPlayer(player: Player): void;
}) {
  const phone = useMediaQuery(PHONE_TABLE_QUERY);
  const report = useMemo(
    () => analyzeClubStrength(teams, teamKey, statsSource),
    [teams, teamKey, statsSource],
  );
  const club = TINFO[teamKey];
  const analystSummary = useMemo(
    () => buildClubStrengthSummaryParagraph(report, club.n),
    [report, club.n],
  );

  return (
    <Card ariaLabel={`${club.n}の戦力分析と補強ポイント`} className="strength-analysis">
      <div className="strength-analysis__header">
        <div>
          <SectionTitle>戦力分析・補強ポイント診断</SectionTitle>
          <p className="strength-analysis__lead">
            12球団比較での現在戦力・選手層・25歳以下の将来性（潜在OVR）から、ドラフトやFA・トレードの補強ポイントを診断します。
          </p>
        </div>
        <div className="strength-overall">
          <span className="strength-overall__label">総合評価</span>
          <span className={`strength-grade strength-grade--lg ${GRADE_TONE[report.overallGrade]}`}>
            {report.overallGrade}
          </span>
          <span className="strength-overall__rank">12球団 {report.overallRank}位</span>
        </div>
      </div>

      <p className="prose-analyst-summary">{analystSummary}</p>

      {/* 6 Pillars */}
      <div className="strength-pillars" aria-label="部門別評価">
        {report.pillars.map((pillar) => (
          <div key={pillar.id} className="strength-pillar">
            <div className="strength-pillar__top">
              <span className="strength-pillar__label">{pillar.label}</span>
              <span className="strength-pillar__rank">{pillar.rank}位</span>
            </div>
            <div className="strength-pillar__row">
              <span className={`strength-grade ${GRADE_TONE[pillar.grade]}`}>{pillar.grade}</span>
              <div className="strength-pillar__bar" aria-hidden="true">
                <div
                  className="strength-pillar__bar-fill"
                  style={{
                    width: `${Math.min(100, Math.max(15, ((pillar.score - 45) / 38) * 100))}%`,
                    background: club.c,
                  }}
                />
              </div>
              <strong className="strength-pillar__score">{pillar.score.toFixed(0)}</strong>
            </div>
          </div>
        ))}
      </div>

      {/* Actionable Reinforcement Points */}
      {report.reinforcements.length > 0 && (
        <div className="reinforce-box" aria-label="補強ポイント提案">
          <h3 className="reinforce-box__title">現在の補強ポイント・編成メモ</h3>
          <div className="reinforce-list">
            {report.reinforcements.map((item) => (
              <div
                key={`${item.priority}:${item.slot}`}
                className={`reinforce-item reinforce-item--${item.priority}`}
              >
                <div className="reinforce-item__head">
                  <span className={`reinforce-badge reinforce-badge--${item.priority}`}>
                    {item.badge}
                  </span>
                  <strong>{item.headline}</strong>
                </div>
                <p className="reinforce-item__detail">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 11-Slot Positional & Future Matrix */}
      <h3 className="reinforce-box__title">ポジション別 現在戦力 × 将来性一覧</h3>
      {phone ? (
        <div className="strength-mobile-list">
          {report.slots.map((row) => (
            <SlotMobileCard key={row.slot} row={row} onSelectPlayer={onSelectPlayer} />
          ))}
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table strength-table" aria-label="ポジション別戦力分析表">
            <thead>
              <tr>
                <th scope="col" className="strength-table__left">
                  区分
                </th>
                <th scope="col">評価</th>
                <th scope="col" className="strength-table__left">
                  現1番手（主力）
                </th>
                <th scope="col">今季指標</th>
                <th scope="col" className="strength-table__left">
                  控え・層
                </th>
                <th scope="col" className="strength-table__left">
                  <TermTooltip
                    term="若手・将来性"
                    description="25歳以下の候補選手のうち、最も潜在能力の天井（潜在OVR）が高い選手と将来性評価（◎○△×）です。"
                  />
                </th>
                <th scope="col">編成診断</th>
              </tr>
            </thead>
            <tbody>
              {report.slots.map((row) => (
                <tr key={row.slot}>
                  <th scope="row" className="strength-table__left">
                    {row.label}
                  </th>
                  <td>
                    <span className={`strength-grade ${GRADE_TONE[row.grade]}`}>{row.grade}</span>{' '}
                    <small className="strength-table__rank">{row.leagueRank}位</small>
                  </td>
                  <td className="strength-table__left">
                    {row.starter ? (
                      <>
                        <button
                          type="button"
                          className="roster-player-button"
                          onClick={() => onSelectPlayer(row.starter!)}
                        >
                          {row.starter.name}
                        </button>{' '}
                        <span className="strength-table__meta">
                          {row.starter.age}歳・OVR <strong>{row.starterOvr}</strong>
                        </span>
                      </>
                    ) : (
                      <span className="strength-table__meta">不在</span>
                    )}
                  </td>
                  <td className="strength-table__metric">
                    {row.starterWar !== null ? (
                      <>
                        WAR <strong>{formatWar(row.starterWar)}</strong>
                        {row.starterUzr !== null && (
                          <span className="strength-table__submetric">
                            {' '}
                            / UZR {formatSignedRuns(row.starterUzr)}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="strength-table__meta">—</span>
                    )}
                  </td>
                  <td className="strength-table__left">
                    {row.backup ? (
                      <span className="strength-table__meta">
                        <button
                          type="button"
                          className="roster-player-button"
                          onClick={() => onSelectPlayer(row.backup!)}
                        >
                          {row.backup.name}
                        </button>{' '}
                        (OVR {row.backupOvr}) ・ 計{row.candidateCount}名
                      </span>
                    ) : (
                      <span className="strength-table__meta">計{row.candidateCount}名</span>
                    )}
                  </td>
                  <td className="strength-table__left">
                    <span className={`future-mark future-mark--${row.futureOutlook}`}>
                      {row.futureOutlook}
                    </span>{' '}
                    {row.prospect ? (
                      <span className="strength-table__meta">
                        <button
                          type="button"
                          className="roster-player-button"
                          onClick={() => onSelectPlayer(row.prospect!)}
                        >
                          {row.prospect.name}
                        </button>{' '}
                        ({row.prospect.age}歳・潜在<strong>{row.prospectPotentialOvr}</strong>)
                      </span>
                    ) : (
                      <span className="strength-table__meta">U25候補なし</span>
                    )}
                  </td>
                  <td>
                    <span className={`slot-diag ${DIAGNOSIS_TONE[row.diagnosis]}`}>
                      {row.diagnosis}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
