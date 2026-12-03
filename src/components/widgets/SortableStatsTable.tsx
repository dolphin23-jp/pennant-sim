import { useMemo, useState } from 'react';

import { TINFO } from '../../data';
import {
  batterWar,
  fieldingContextFromPlayer,
  fip,
  formatSignedRuns,
  formatWar,
  holdPoints,
  inningsText,
  kMinusBbPct,
  ops,
  pitcherWar,
  qualifiesForRate,
  STATS_QUALIFICATION,
  strikeoutsPerNine,
  uzr,
  whip,
  woba,
  wrcPlus,
  yearlyRows,
  averageText,
} from '../../engine';
import type { AccumulatedStats, Player, PlayerStats, TeamKey } from '../../engine';
import { ownTeamRowProps } from '../tableRows';
import { Card, EmptyState, GoldStar, SectionTitle, SegmentedControl } from '../ui';
import { CompactPlayerRow, ShowMoreRows } from './CompactPlayerRow';
import { PlayerStatusBadges } from './PlayerStatusBadges';
import { hasGoldSpecial } from './specialDisplay';
import { PHONE_TABLE_QUERY, useMediaQuery, usePaged } from './useMediaQuery';

type StatsSource = 'current' | 'career' | 'yearly';
type PlayerKind = 'bat' | 'pit';
type SortDirection = 'asc' | 'desc';
type SortKey =
  | 'name'
  | 'team'
  | 'g'
  | 'pa'
  | 'ab'
  | 'average'
  | 'h'
  | 'hr'
  | 'rbi'
  | 'bb'
  | 'k'
  | 'sb'
  | 'ops'
  | 'woba'
  | 'wrcPlus'
  | 'uzr'
  | 'war'
  | 'gs'
  | 'w'
  | 'l'
  | 'era'
  | 'fip'
  | 'ip3'
  | 'whip'
  | 'k9'
  | 'kbb'
  | 'sv'
  | 'hp'
  | 'hld';

interface StatsRow {
  player: Player;
  stats: PlayerStats;
  teamKey: TeamKey | null;
  qualificationGames: number;
}

interface Column {
  key: SortKey;
  label: string;
  description?: string;
  align?: 'left' | 'center';
}

const sourceOptions: Array<{ id: StatsSource; label: string }> = [
  { id: 'current', label: '今季' },
  { id: 'career', label: '通算' },
  { id: 'yearly', label: '年度別' },
];

const batterColumns: Column[] = [
  { key: 'name', label: '選手', align: 'left' },
  { key: 'team', label: '球団' },
  { key: 'g', label: '試合' },
  { key: 'pa', label: '打席' },
  { key: 'average', label: '打率' },
  { key: 'h', label: '安打' },
  { key: 'hr', label: '本塁打' },
  { key: 'rbi', label: '打点' },
  { key: 'sb', label: '盗塁' },
  { key: 'ops', label: 'OPS', description: '出塁率と長打率を足した指標' },
  { key: 'woba', label: 'wOBA', description: '各打撃結果の得点価値による加重出塁率' },
  { key: 'wrcPlus', label: 'wRC+', description: '平均を100とした打席あたり得点創出能力' },
  { key: 'uzr', label: 'UZR', description: '守備範囲・肩・失策抑止による守備貢献点' },
  { key: 'war', label: 'WAR', description: '打撃・走塁・守備・守備位置を統合した勝利貢献度' },
];

const pitcherColumns: Column[] = [
  { key: 'name', label: '選手', align: 'left' },
  { key: 'team', label: '球団' },
  { key: 'g', label: '登板' },
  { key: 'gs', label: '先発' },
  { key: 'w', label: '勝' },
  { key: 'l', label: '敗' },
  { key: 'sv', label: 'S' },
  { key: 'hp', label: 'HP', description: 'ホールドポイント（ホールド＋救援勝利）' },
  { key: 'hld', label: 'H' },
  { key: 'ip3', label: '投球回' },
  { key: 'era', label: '防御率' },
  { key: 'fip', label: 'FIP', description: '守備の影響を除いた疑似防御率指標' },
  { key: 'whip', label: 'WHIP', description: '1投球回あたりの被安打と与四球' },
  { key: 'k9', label: 'K/9', description: '9投球回あたりの奪三振数' },
  { key: 'kbb', label: 'K-BB%', description: '奪三振率と与四球率の差' },
  { key: 'war', label: 'WAR', description: '代替投手に対する勝利貢献度' },
];

/** Columns whose leaders mean little before a player qualifies (規定打席・規定投球回). */
const RATE_SORT_KEYS = new Set<SortKey>([
  'average',
  'ops',
  'woba',
  'wrcPlus',
  'era',
  'fip',
  'whip',
  'k9',
  'kbb',
]);

const teamKeySet = new Set<string>(Object.keys(TINFO));

function teamKeyFor(player: Player): TeamKey | null {
  const candidate = String(player.tk);
  return teamKeySet.has(candidate) ? (candidate as TeamKey) : null;
}

function sourceStats(
  source: StatsSource,
  player: Player,
  currentStats: AccumulatedStats,
  careerStats: AccumulatedStats,
  yearlyStats: Record<string, unknown[]>,
  year: string,
): PlayerStats | undefined {
  if (source === 'current') return currentStats[player.id];
  if (source === 'career') return careerStats[player.id];
  return yearlyRows(yearlyStats, player.id).find((row) => row.year === year)?.stats;
}

function sortValue(row: StatsRow, key: SortKey): number | string | null {
  if (key === 'name') return row.player.name;
  if (key === 'team') return row.teamKey ? TINFO[row.teamKey].ab : '';
  const stats = row.stats;
  if (key === 'g') return stats.g;
  if (key === 'k') return stats.k;
  if (key === 'h') return stats.h;
  if (key === 'bb') return stats.bb;

  if (stats.type === 'bat') {
    const ctx = fieldingContextFromPlayer(row.player);
    if (key === 'pa') return stats.pa;
    if (key === 'ab') return stats.ab;
    if (key === 'average') return stats.ab > 0 ? stats.h / stats.ab : null;
    if (key === 'hr') return stats.hr;
    if (key === 'rbi') return stats.rbi;
    if (key === 'sb') return stats.sb;
    if (key === 'ops') return ops(stats);
    if (key === 'woba') return woba(stats);
    if (key === 'wrcPlus') return wrcPlus(stats);
    if (key === 'uzr') return uzr(stats, ctx);
    if (key === 'war') return batterWar(stats, ctx);
    return null;
  }

  if (key === 'gs') return stats.gs;
  if (key === 'w') return stats.w;
  if (key === 'l') return stats.l;
  if (key === 'era') return stats.ip3 > 0 ? (stats.er * 27) / stats.ip3 : null;
  if (key === 'fip') return fip(stats);
  if (key === 'ip3') return stats.ip3;
  if (key === 'whip') return whip(stats);
  if (key === 'k9') return strikeoutsPerNine(stats);
  if (key === 'kbb') return kMinusBbPct(stats);
  if (key === 'sv') return stats.sv;
  if (key === 'hp') return holdPoints(stats);
  if (key === 'hld') return stats.hld;
  if (key === 'war') return pitcherWar(stats);
  return null;
}

function formattedValue(row: StatsRow, key: SortKey): string {
  if (key === 'name') return row.player.name;
  if (key === 'team') return row.teamKey ? TINFO[row.teamKey].ab : '-';
  const stats = row.stats;
  if (key === 'g') return String(stats.g);
  if (key === 'k') return String(stats.k);
  if (key === 'h') return String(stats.h);
  if (key === 'bb') return String(stats.bb);

  if (stats.type === 'bat') {
    const ctx = fieldingContextFromPlayer(row.player);
    if (key === 'pa') return String(stats.pa);
    if (key === 'ab') return String(stats.ab);
    if (key === 'average') return averageText(stats.h, stats.ab);
    if (key === 'hr') return String(stats.hr);
    if (key === 'rbi') return String(stats.rbi);
    if (key === 'sb') return String(stats.sb);
    if (key === 'ops') {
      const value = ops(stats);
      return value === null ? '.---' : value.toFixed(3).replace(/^0/, '');
    }
    if (key === 'woba') {
      const value = woba(stats);
      return value === null ? '.---' : value.toFixed(3).replace(/^0/, '');
    }
    if (key === 'wrcPlus') {
      const value = wrcPlus(stats);
      return value === null ? '---' : String(value);
    }
    if (key === 'uzr') return formatSignedRuns(uzr(stats, ctx));
    if (key === 'war') return formatWar(batterWar(stats, ctx));
    return '-';
  }

  if (key === 'gs') return String(stats.gs);
  if (key === 'w') return String(stats.w);
  if (key === 'l') return String(stats.l);
  if (key === 'era') return stats.ip3 > 0 ? ((stats.er * 27) / stats.ip3).toFixed(2) : '-.--';
  if (key === 'fip') {
    const value = fip(stats);
    return value === null ? '-.--' : value.toFixed(2);
  }
  if (key === 'ip3') return inningsText(stats.ip3);
  if (key === 'whip') {
    const value = whip(stats);
    return value === null ? '-.--' : value.toFixed(2);
  }
  if (key === 'k9') {
    const value = strikeoutsPerNine(stats);
    return value === null ? '-.--' : value.toFixed(2);
  }
  if (key === 'kbb') {
    const value = kMinusBbPct(stats);
    return value === null ? '-.-%' : `${value.toFixed(1)}%`;
  }
  if (key === 'sv') return String(stats.sv);
  if (key === 'hp') return String(holdPoints(stats));
  if (key === 'hld') return String(stats.hld);
  if (key === 'war') return formatWar(pitcherWar(stats));
  return '-';
}

function compareValues(
  first: number | string | null,
  second: number | string | null,
  direction: SortDirection,
): number {
  if (first === null && second === null) return 0;
  if (first === null) return 1;
  if (second === null) return -1;
  const comparison =
    typeof first === 'string' && typeof second === 'string'
      ? first.localeCompare(second, 'ja')
      : Number(first) - Number(second);
  return direction === 'asc' ? comparison : -comparison;
}

function highlightedValue(row: StatsRow, key: SortKey): boolean {
  const value = sortValue(row, key);
  return (
    (key === 'average' && typeof value === 'number' && value >= 0.3) ||
    (key === 'ops' && typeof value === 'number' && value >= 0.8) ||
    (key === 'woba' && typeof value === 'number' && value >= 0.36) ||
    (key === 'wrcPlus' && typeof value === 'number' && value >= 130) ||
    (key === 'uzr' && typeof value === 'number' && value >= 8) ||
    (key === 'war' && typeof value === 'number' && value >= 4.0) ||
    (key === 'era' && typeof value === 'number' && value < 3) ||
    (key === 'fip' && typeof value === 'number' && value < 3) ||
    (key === 'w' && typeof value === 'number' && value >= 10)
  );
}

/** One player in two lines on phones: the main numbers, and at the right the column the
 * list is sorted by (打率 by default, 防御率 for pitchers). */
function StatsCompactRow({
  row,
  rank,
  playerKind,
  figureColumn,
  own,
  onSelect,
}: {
  row: StatsRow;
  rank: number;
  playerKind: PlayerKind;
  figureColumn: Column;
  own: boolean;
  onSelect(): void;
}) {
  const figureKey = figureColumn.key;
  return (
    <CompactPlayerRow
      name={row.player.name}
      gold={hasGoldSpecial(row.player)}
      meta={`${row.teamKey ? TINFO[row.teamKey].ab : '-'} ・ ${row.player.age}歳`}
      stats={
        playerKind === 'bat'
          ? `${formattedValue(row, 'average')} ・ ${formattedValue(row, 'hr')}本 ・ ${formattedValue(row, 'rbi')}打点 ・ OPS ${formattedValue(row, 'ops')}`
          : `防${formattedValue(row, 'era')} ・ ${formattedValue(row, 'w')}勝${formattedValue(row, 'l')}敗${row.stats.type === 'pit' && row.stats.sv ? ` ${row.stats.sv}S` : ''} ・ WHIP ${formattedValue(row, 'whip')}`
      }
      badges={<PlayerStatusBadges player={row.player} iconsOnly />}
      figureLabel={figureColumn.label}
      figure={
        <span
          className={
            highlightedValue(row, figureKey)
              ? 'metric-highlight'
              : figureKey === 'hr' && Number(sortValue(row, 'hr')) >= 30
                ? 'metric-power'
                : undefined
          }
        >
          {formattedValue(row, figureKey)}
        </span>
      }
      leading={<span className="compact-row__rank">{rank}</span>}
      highlighted={own}
      onSelect={onSelect}
    />
  );
}

export function SortableStatsTable({
  players,
  currentStats,
  careerStats,
  yearlyStats,
  gamesByTeam,
  playerTeam = null,
  onSelect,
}: {
  players: Player[];
  currentStats: AccumulatedStats;
  careerStats: AccumulatedStats;
  yearlyStats: Record<string, unknown[]>;
  gamesByTeam: Partial<Record<TeamKey, number>>;
  /** The user's club: its rows get a light tint. */
  playerTeam?: TeamKey | null;
  onSelect(player: Player): void;
}) {
  const phone = useMediaQuery(PHONE_TABLE_QUERY);
  const [source, setSource] = useState<StatsSource>('current');
  const [playerKind, setPlayerKind] = useState<PlayerKind>('bat');
  // null follows the sort: a rate column (打率, 防御率, ...) lists qualified players only,
  // so a hot start over 26 plate appearances does not top the table. Choosing a sort
  // column goes back to that default; the checkbox overrides it until then.
  const [qualifiedChoice, setQualifiedChoice] = useState<boolean | null>(null);
  const [year, setYear] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({
    key: 'average',
    direction: 'desc',
  });

  const availableYears = useMemo(
    () => Object.keys(yearlyStats).sort((first, second) => second.localeCompare(first)),
    [yearlyStats],
  );
  const selectedYear = availableYears.includes(year) ? year : (availableYears[0] ?? '');
  const columns = playerKind === 'bat' ? batterColumns : pitcherColumns;
  const defaultSort =
    playerKind === 'bat'
      ? { key: 'average' as SortKey, direction: 'desc' as SortDirection }
      : { key: 'era' as SortKey, direction: 'asc' as SortDirection };
  const effectiveSort = columns.some((column) => column.key === sort.key) ? sort : defaultSort;
  const qualifiedOnly = qualifiedChoice ?? RATE_SORT_KEYS.has(effectiveSort.key);
  const seasonUnplayed =
    source === 'current' && !Object.values(gamesByTeam).some((games) => (games ?? 0) > 0);

  const { rows, unfilteredCount } = useMemo(() => {
    const result: StatsRow[] = [];
    let unfiltered = 0;
    for (const player of players) {
      const stats = sourceStats(
        source,
        player,
        currentStats,
        careerStats,
        yearlyStats,
        selectedYear,
      );
      if (!stats || stats.type !== playerKind) continue;
      const teamKey = teamKeyFor(player);
      const qualificationGames =
        source === 'current'
          ? teamKey
            ? (gamesByTeam[teamKey] ?? 0)
            : 0
          : STATS_QUALIFICATION.fullSeasonTeamGames;
      unfiltered += 1;
      if (qualifiedOnly && !qualifiesForRate(stats, qualificationGames)) continue;
      result.push({ player, stats, teamKey, qualificationGames });
    }
    result.sort((first, second) => {
      const comparison = compareValues(
        sortValue(first, effectiveSort.key),
        sortValue(second, effectiveSort.key),
        effectiveSort.direction,
      );
      return comparison || first.player.name.localeCompare(second.player.name, 'ja');
    });
    return { rows: result, unfilteredCount: unfiltered };
  }, [
    careerStats,
    currentStats,
    effectiveSort.direction,
    effectiveSort.key,
    gamesByTeam,
    playerKind,
    players,
    qualifiedOnly,
    selectedYear,
    source,
    yearlyStats,
  ]);

  const paged = usePaged(
    rows,
    [
      source,
      playerKind,
      qualifiedOnly,
      selectedYear,
      effectiveSort.key,
      effectiveSort.direction,
    ].join('|'),
  );
  // The figure at the right of a phone row is the column the list is sorted by.
  const figureColumn =
    effectiveSort.key === 'name' || effectiveSort.key === 'team'
      ? columns.find((column) => column.key === defaultSort.key)!
      : columns.find((column) => column.key === effectiveSort.key)!;

  const handleSort = (key: SortKey) => {
    setQualifiedChoice(null);
    setSort((current) => {
      if (current.key === key) {
        return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
      }
      const direction: SortDirection =
        key === 'name' || key === 'team' || key === 'era' || key === 'fip' ? 'asc' : 'desc';
      return { key, direction };
    });
  };

  return (
    <Card ariaLabel="選手成績テーブル">
      <SectionTitle>成績一覧</SectionTitle>
      <div className="stats-controls">
        <SegmentedControl<StatsSource>
          ariaLabel="成績の集計期間"
          value={source}
          onChange={setSource}
          options={sourceOptions.map((option) => ({
            id: option.id,
            label: option.label,
            ariaLabel: `${option.label}成績を表示`,
          }))}
        />
        {source === 'yearly' && (
          <select
            aria-label="表示する年度"
            className="ui-select"
            value={selectedYear}
            onChange={(event) => setYear(event.target.value)}
            disabled={!availableYears.length}
          >
            {!availableYears.length && <option value="">年度データなし</option>}
            {availableYears.map((availableYear) => (
              <option key={availableYear} value={availableYear}>
                {availableYear}年
              </option>
            ))}
          </select>
        )}
        <SegmentedControl<PlayerKind>
          ariaLabel="投打の切り替え"
          value={playerKind}
          onChange={(kind) => {
            setPlayerKind(kind);
            setQualifiedChoice(null);
          }}
          options={[
            { id: 'bat', label: '打者', ariaLabel: '打者成績を表示' },
            { id: 'pit', label: '投手', ariaLabel: '投手成績を表示' },
          ]}
        />
        <label className="ui-check stats-controls__check">
          <input
            type="checkbox"
            aria-label="規定到達選手だけを表示"
            checked={qualifiedOnly}
            onChange={(event) => setQualifiedChoice(event.target.checked)}
          />
          規定到達のみ
        </label>
        <span className="stats-controls__note">
          規定: 打席=試合×3.1 / 投球回=試合×1.0。率の並べ替えでは規定到達者だけを表示します。
        </span>
      </div>

      {!rows.length ? (
        <EmptyState>
          {source === 'yearly' && !availableYears.length
            ? '年度別成績はまだ保存されていません。'
            : seasonUnplayed
              ? 'まだ今季の試合がありません。試合が始まると成績がここに並びます。'
              : qualifiedOnly && unfilteredCount > 0
                ? '規定に達した選手がまだいません。「規定到達のみ」を外すと全員を表示します。'
                : '条件に一致する成績がありません。'}
        </EmptyState>
      ) : (
        <>
          <div className="mobile-table-sort" aria-label="モバイル用成績並べ替え">
            <label>
              並び順
              <select
                aria-label="成績カードの並び順"
                value={effectiveSort.key}
                onChange={(event) => {
                  const key = event.target.value as SortKey;
                  setQualifiedChoice(null);
                  setSort({
                    key,
                    direction:
                      key === 'name' || key === 'team' || key === 'era' || key === 'fip'
                        ? 'asc'
                        : 'desc',
                  });
                }}
              >
                {columns.map((column) => (
                  <option key={column.key} value={column.key}>
                    {column.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              aria-label={`現在${effectiveSort.direction === 'asc' ? '昇順' : '降順'}。順序を反転`}
              onClick={() =>
                setSort({
                  key: effectiveSort.key,
                  direction: effectiveSort.direction === 'asc' ? 'desc' : 'asc',
                })
              }
            >
              {effectiveSort.direction === 'asc' ? '昇順 ↑' : '降順 ↓'}
            </button>
          </div>

          {!phone && (
            <div className="table-scroll desktop-table-view">
              <table
                className="data-table sortable-stats"
                aria-label={`${playerKind === 'bat' ? '打者' : '投手'}成績一覧`}
              >
                <caption>
                  列名を選択すると昇順・降順を切り替えます。{rows.length}名を表示中です。
                </caption>
                <thead>
                  <tr>
                    {columns.map((column) => {
                      const selected = effectiveSort.key === column.key;
                      const nextDirection =
                        selected && effectiveSort.direction === 'asc' ? '降順' : '昇順';
                      return (
                        <th
                          key={column.key}
                          scope="col"
                          title={column.description}
                          className={column.align === 'left' ? 'sortable-stats__left' : undefined}
                        >
                          <button
                            type="button"
                            aria-label={`${column.label}で${nextDirection}に並べ替え`}
                            onClick={() => handleSort(column.key)}
                            className={`sort-button${selected ? ' sort-button--active' : ''}`}
                          >
                            {column.label}
                            {selected ? (effectiveSort.direction === 'asc' ? ' ↑' : ' ↓') : ''}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.player.id}
                      {...ownTeamRowProps(
                        playerTeam !== null && row.teamKey === playerTeam,
                        playerTeam ? TINFO[playerTeam].c : '',
                      )}
                    >
                      {columns.map((column) => {
                        if (column.key === 'name') {
                          return (
                            <th key={column.key} scope="row" className="sortable-stats__left">
                              <span className="stats-name-cell">
                                <button
                                  className="roster-player-button"
                                  type="button"
                                  aria-label={`${row.player.name}の詳細を表示`}
                                  onClick={() => onSelect(row.player)}
                                >
                                  {row.player.name}
                                </button>
                                {hasGoldSpecial(row.player) && <GoldStar />}
                                <PlayerStatusBadges player={row.player} iconsOnly />
                              </span>
                            </th>
                          );
                        }
                        const value = sortValue(row, column.key);
                        const highlighted = highlightedValue(row, column.key);
                        const power =
                          column.key === 'hr' && typeof value === 'number' && value >= 30;
                        return (
                          <td
                            key={column.key}
                            className={
                              highlighted ? 'metric-highlight' : power ? 'metric-power' : undefined
                            }
                          >
                            {formattedValue(row, column.key)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {phone && (
            <div
              className="compact-list"
              role="list"
              aria-label={`${playerKind === 'bat' ? '打者' : '投手'}成績一覧（タップで詳細）`}
            >
              {paged.shown.map((row, index) => (
                <div role="listitem" key={row.player.id}>
                  <StatsCompactRow
                    row={row}
                    rank={index + 1}
                    playerKind={playerKind}
                    figureColumn={figureColumn}
                    own={playerTeam !== null && row.teamKey === playerTeam}
                    onSelect={() => onSelect(row.player)}
                  />
                </div>
              ))}
              <ShowMoreRows remaining={paged.remaining} onMore={paged.showMore} />
            </div>
          )}
        </>
      )}
    </Card>
  );
}
