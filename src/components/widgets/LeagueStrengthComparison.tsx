import { useMemo, useState } from 'react';

import { CENTRAL, TINFO } from '../../data';
import {
  analyzeAllClubs,
  effectiveBudget,
  formatManYen,
  teamPayroll,
  type AccumulatedStats,
  type ClubComparisonRow,
  type PillarGrade,
  type StrengthGrade,
  type TeamKey,
  type Teams,
} from '../../engine';
import { Card, SectionTitle, SegmentedControl, teamTextColor } from '../ui';
import { PHONE_TABLE_QUERY, useMediaQuery } from './useMediaQuery';

type LeagueFilter = 'all' | 'central' | 'pacific';
type SortMetric =
  'overall' | 'lineup' | 'rotation' | 'bullpen' | 'defense' | 'depth' | 'future' | 'room';

const PILLAR_COLUMNS: Array<{ id: PillarGrade['id']; short: string; label: string }> = [
  { id: 'lineup', short: '野手打線', label: '野手打線' },
  { id: 'rotation', short: '先発陣', label: '先発ローテ' },
  { id: 'bullpen', short: '救援陣', label: 'リリーフ・抑え' },
  { id: 'defense', short: '守備力', label: 'センターライン守備' },
  { id: 'depth', short: '選手層', label: '控え・選手層' },
  { id: 'future', short: '将来性', label: '若手・将来性(U25)' },
];

function gradeClass(grade: StrengthGrade): string {
  return `strength-grade strength-grade--${grade.toLowerCase()}`;
}

export function LeagueStrengthComparison({
  teams,
  ownTeam,
  statsSource,
  onSelectClub,
}: {
  teams: Teams;
  ownTeam: TeamKey;
  statsSource: AccumulatedStats;
  onSelectClub(teamKey: TeamKey): void;
}) {
  const phone = useMediaQuery(PHONE_TABLE_QUERY);
  const [leagueFilter, setLeagueFilter] = useState<LeagueFilter>('all');
  const [sortBy, setSortBy] = useState<SortMetric>('overall');

  const rows = useMemo(() => {
    const base = analyzeAllClubs(teams, statsSource).map((row) => {
      const club = teams[row.teamKey];
      const room = effectiveBudget(club) - teamPayroll(club);
      return { ...row, room };
    });
    const filtered = base.filter((row) => {
      if (leagueFilter === 'all') return true;
      const isCentral = (CENTRAL as readonly TeamKey[]).includes(row.teamKey);
      return leagueFilter === 'central' ? isCentral : !isCentral;
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === 'overall') return a.overallRank - b.overallRank;
      if (sortBy === 'room') return b.room - a.room;
      return b.pillars[sortBy].score - a.pillars[sortBy].score;
    });
  }, [teams, statsSource, leagueFilter, sortBy]);

  return (
    <Card ariaLabel="12球団戦力一括比較" className="league-strength">
      <div className="league-strength__header">
        <div>
          <SectionTitle>12球団 総合戦力・補強ポイント一括比較</SectionTitle>
          <p className="league-strength__lead">
            全12球団の6項目戦力スコア・実質予算余力・最優先補強ポイントを横断比較できます。球団名を押すと詳細レポートへ切り替わります。
          </p>
        </div>
        <div className="league-strength__controls">
          <SegmentedControl<LeagueFilter>
            ariaLabel="比較するリーグの切り替え"
            value={leagueFilter}
            onChange={setLeagueFilter}
            options={[
              { id: 'all', label: '12球団' },
              { id: 'central', label: 'セ・リーグ' },
              { id: 'pacific', label: 'パ・リーグ' },
            ]}
          />
          <label className="league-strength__sort">
            並び替え
            <select
              aria-label="12球団比較の並び替え項目"
              className="ui-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortMetric)}
            >
              <option value="overall">総合順位</option>
              {PILLAR_COLUMNS.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.label}
                </option>
              ))}
              <option value="room">実質予算余力</option>
            </select>
          </label>
        </div>
      </div>

      {phone ? (
        <div className="league-strength__cards" role="list" aria-label="12球団戦力一覧">
          {rows.map((row: ClubComparisonRow & { room: number }) => {
            const info = TINFO[row.teamKey];
            const isOwn = row.teamKey === ownTeam;
            return (
              <div
                role="listitem"
                key={row.teamKey}
                className={`league-strength__card${isOwn ? ' league-strength__card--own' : ''}`}
              >
                <div className="league-strength__card-top">
                  <button
                    type="button"
                    className="roster-player-button"
                    style={{ color: teamTextColor(info.c) }}
                    onClick={() => onSelectClub(row.teamKey)}
                  >
                    {row.overallRank}位 {info.n}
                  </button>
                  <span className={gradeClass(row.overallGrade)}>
                    総合 {row.overallGrade}（{row.overallScore.toFixed(1)}）
                  </span>
                </div>
                <div className="league-strength__card-pillars">
                  {PILLAR_COLUMNS.map((col) => {
                    const p = row.pillars[col.id];
                    return (
                      <span key={col.id} className="league-strength__mini-pillar">
                        {col.short}: <strong>{p.grade}</strong> ({p.score.toFixed(0)})
                      </span>
                    );
                  })}
                </div>
                <div className="league-strength__card-meta">
                  <span>
                    実質余力：
                    <strong
                      className={
                        row.room >= 0 ? 'league-strength__room--ok' : 'league-strength__room--over'
                      }
                    >
                      {row.room >= 0
                        ? formatManYen(row.room)
                        : `-${formatManYen(Math.abs(row.room))}`}
                    </strong>
                  </span>
                  <span>補強：{row.topNeed ? row.topNeed.slotLabel : '盤石'}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="league-strength__table-wrap">
          <table className="league-strength__table">
            <thead>
              <tr>
                <th scope="col">順位</th>
                <th scope="col">球団</th>
                <th scope="col">
                  <button
                    type="button"
                    className="league-strength__th-btn"
                    onClick={() => setSortBy('overall')}
                  >
                    総合評価
                  </button>
                </th>
                {PILLAR_COLUMNS.map((col) => (
                  <th key={col.id} scope="col">
                    <button
                      type="button"
                      className="league-strength__th-btn"
                      onClick={() => setSortBy(col.id)}
                    >
                      {col.short}
                    </button>
                  </th>
                ))}
                <th scope="col">
                  <button
                    type="button"
                    className="league-strength__th-btn"
                    onClick={() => setSortBy('room')}
                  >
                    実質余力
                  </button>
                </th>
                <th scope="col">最優先補強</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const info = TINFO[row.teamKey];
                const isOwn = row.teamKey === ownTeam;
                return (
                  <tr key={row.teamKey} className={isOwn ? 'league-strength__tr--own' : undefined}>
                    <td className="league-strength__num">{row.overallRank}位</td>
                    <td>
                      <button
                        type="button"
                        className="roster-player-button"
                        style={{ color: teamTextColor(info.c) }}
                        onClick={() => onSelectClub(row.teamKey)}
                      >
                        {info.n}
                      </button>
                    </td>
                    <td>
                      <span className={gradeClass(row.overallGrade)}>{row.overallGrade}</span>{' '}
                      <span className="league-strength__score">{row.overallScore.toFixed(1)}</span>
                    </td>
                    {PILLAR_COLUMNS.map((col) => {
                      const p = row.pillars[col.id];
                      return (
                        <td key={col.id}>
                          <span className={gradeClass(p.grade)}>{p.grade}</span>{' '}
                          <span className="league-strength__score">{p.score.toFixed(0)}</span>
                        </td>
                      );
                    })}
                    <td
                      className={
                        row.room >= 0 ? 'league-strength__room--ok' : 'league-strength__room--over'
                      }
                    >
                      {row.room >= 0
                        ? formatManYen(row.room)
                        : `-${formatManYen(Math.abs(row.room))}`}
                    </td>
                    <td className="league-strength__need">
                      {row.topNeed ? (
                        <>
                          <strong>{row.topNeed.slotLabel}</strong>
                          <span className="league-strength__need-badge">{row.topNeed.badge}</span>
                        </>
                      ) : (
                        '盤石'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
