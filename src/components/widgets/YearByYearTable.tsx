import type { CSSProperties } from 'react';

import { TINFO } from '../../data';
import {
  batterWar,
  battingAverage,
  earnedRunAverage,
  formatRate,
  formatWar,
  holdPoints,
  inningsText,
  mergeStatLine,
  ops,
  pitcherWar,
  whip,
  type BatterStats,
  type FieldingContext,
  type PitcherStats,
  type PlayerStats,
  type YearlyRow,
} from '../../engine';
import { teamTextColor } from '../ui';

const rate = (value: number | null) => (value === null ? '―' : formatRate(value));
const fixed = (value: number | null, digits = 2) => (value === null ? '―' : value.toFixed(digits));

interface Column<T extends PlayerStats> {
  label: string;
  /** For a screen reader and a hover: what an abbreviation stands for. */
  title?: string;
  value(stats: T, war: number): string;
}

const BATTER_COLUMNS: Column<BatterStats>[] = [
  { label: '試合', value: (stats) => String(stats.g) },
  { label: '打席', value: (stats) => String(stats.pa) },
  { label: '打率', value: (stats) => rate(battingAverage(stats)) },
  { label: '安打', value: (stats) => String(stats.h) },
  { label: '本塁打', value: (stats) => String(stats.hr) },
  { label: '打点', value: (stats) => String(stats.rbi) },
  { label: '盗塁', value: (stats) => String(stats.sb) },
  { label: '四球', value: (stats) => String(stats.bb) },
  { label: '三振', value: (stats) => String(stats.k) },
  { label: 'OPS', title: '出塁率＋長打率', value: (stats) => rate(ops(stats)) },
  { label: 'WAR', title: '勝利貢献度', value: (_stats, war) => formatWar(war) },
];

const PITCHER_COLUMNS: Column<PitcherStats>[] = [
  { label: '登板', value: (stats) => String(stats.g) },
  { label: '先発', value: (stats) => String(stats.gs) },
  { label: '勝', value: (stats) => String(stats.w) },
  { label: '敗', value: (stats) => String(stats.l) },
  { label: 'S', title: 'セーブ', value: (stats) => String(stats.sv) },
  {
    label: 'HP',
    title: 'ホールドポイント（ホールド＋救援勝利）',
    value: (stats) => String(holdPoints(stats)),
  },
  { label: '投球回', value: (stats) => inningsText(stats.ip3) },
  { label: '防御率', value: (stats) => fixed(earnedRunAverage(stats)) },
  { label: '奪三振', value: (stats) => String(stats.k) },
  {
    label: 'WHIP',
    title: '1投球回あたりの被安打＋与四球',
    value: (stats) => fixed(whip(stats)),
  },
  { label: 'WAR', title: '勝利貢献度', value: (_stats, war) => formatWar(war) },
];

const warOf = (stats: PlayerStats, context?: FieldingContext) =>
  stats.type === 'pit' ? pitcherWar(stats) : batterWar(stats, context);

/**
 * 年度別成績 as one table, a season to a row, oldest first, with the career line at the foot:
 * a fifteen-year veteran's seasons read down a column instead of across fifteen cards. The
 * season of the highest WAR is marked 自己最高. The career line sums the rows shown, so it
 * always agrees with them.
 */
export function YearByYearTable({
  rows,
  isPitcher,
  fallbackContext,
  peakYear,
  totalLabel = '通算',
  ariaLabel = '年度別成績の表',
}: {
  /** As yearlyRows returns them (newest first). */
  rows: readonly YearlyRow[];
  isPitcher: boolean;
  fallbackContext?: FieldingContext;
  /** The year of the career-high WAR, marked when there are two seasons or more. */
  peakYear?: number | null;
  /** The foot row's label: MLB通算 for a player's major-league seasons. */
  totalLabel?: string;
  ariaLabel?: string;
}) {
  const ordered = [...rows]
    .filter((row) => (row.stats.type === 'pit') === isPitcher)
    .sort((first, second) => first.year.localeCompare(second.year));
  const columns = (isPitcher ? PITCHER_COLUMNS : BATTER_COLUMNS) as Column<PlayerStats>[];
  const wars = ordered.map((row) => warOf(row.stats, row.context ?? fallbackContext));
  const careerWar = wars.reduce((sum, war) => sum + war, 0);
  const career = ordered.reduce<PlayerStats | undefined>(
    (total, row) => mergeStatLine(total, row.stats),
    undefined,
  );
  const markPeak = ordered.length >= 2 && peakYear != null;

  return (
    <div className="year-table__scroll" tabIndex={0} role="region" aria-label={ariaLabel}>
      <table className="year-table">
        <thead>
          <tr>
            <th scope="col" className="year-table__year">
              年度
            </th>
            <th scope="col" className="year-table__team">
              球団
            </th>
            {columns.map((column) => (
              <th key={column.label} scope="col" title={column.title}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map((row, index) => {
            const peak = markPeak && Number(row.year) === peakYear;
            const color = row.teamKey ? teamTextColor(TINFO[row.teamKey].c) : undefined;
            return (
              <tr
                key={`${row.year}-${row.teamKey ?? index}`}
                className={peak ? 'year-table__row--peak' : undefined}
              >
                <th scope="row" className="year-table__year">
                  {row.year}
                  {peak && <span className="career-high-badge year-table__peak">自己最高</span>}
                </th>
                <td
                  className="year-table__team"
                  style={color ? ({ '--team-text': color } as CSSProperties) : undefined}
                >
                  {row.teamAbbreviation ?? '―'}
                </td>
                {columns.map((column) => (
                  <td key={column.label}>{column.value(row.stats, wars[index] ?? 0)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {career && ordered.length > 1 && (
          <tfoot>
            <tr>
              <th scope="row" className="year-table__year">
                {totalLabel}
              </th>
              <td>{ordered.length}年</td>
              {columns.map((column) => (
                <td key={column.label}>{column.value(career, careerWar)}</td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
