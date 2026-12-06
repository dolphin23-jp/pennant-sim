import { useEffect, useMemo, useReducer, useState } from 'react';

import { CENTRAL, FIELD_POSITIONS, PACIFIC, SPECIAL_INDEX, TINFO } from '../../data';
import {
  averageText,
  calcOVR,
  displayOVR,
  earnedRunAverage,
  effectiveOVR,
  fieldingContextFromPlayer,
  fip,
  formatManYen,
  formatSignedRuns,
  formatWar,
  holdPoints,
  inningsText,
  ops,
  displayPotentialOVR,
  playerWar,
  uzr,
  whip,
} from '../../engine';
import type { AccumulatedStats, Player, Team, TeamKey, Teams } from '../../engine';
import {
  Button,
  Card,
  EmptyState,
  GoldStar,
  SectionTitle,
  TermTooltip,
  teamTextColor,
} from '../ui';
import { CompactPlayerRow, ShowMoreRows } from './CompactPlayerRow';
import { DisplayOVRValue } from './DisplayOVRValue';
import { PlayerCompareModal } from './PlayerCompareModal';
import { availabilityDetail, availabilityFor } from './playerLines';
import { getPlayerStatuses, PlayerStatusBadges } from './PlayerStatusBadges';
import { PHONE_PAGE_SIZE, PHONE_TABLE_QUERY, useMediaQuery, usePaged } from './useMediaQuery';
import type { AgeFilter, PositionFilter } from './playerFilters';
import {
  matchesRosterFilters,
  NO_ROSTER_FILTERS,
  rosterFiltersReducer,
  type ClubScopeFilter,
  type KindFilter,
  type RoleFilter,
  type TraitFilter,
} from './rosterFilters';
import { hasGoldSpecial } from './specialDisplay';
import { BatterStatLine, PitcherStatLine } from './StatLine';
import {
  sortButtonLabel,
  sortComparator,
  useTableSort,
  type SortDirection,
  type SortValue,
} from './useTableSort';
import { OVR_DESCRIPTIONS, ovrKindClass } from '../ovrLabels';

type SortKey =
  | 'name'
  | 'team'
  | 'age'
  | 'ovr'
  | 'effective'
  | 'display'
  | 'potential'
  | 'war'
  | 'uzr'
  | 'fip'
  | 'salary'
  | 'status';

const ALL_TEAM_KEYS: TeamKey[] = [...CENTRAL, ...PACIFIC];
const TEAM_KEY_SET = new Set<string>(ALL_TEAM_KEYS);

const BASE_SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'display', label: 'OVR' },
  { key: 'potential', label: '潜在OVR' },
  { key: 'war', label: '今季WAR' },
  { key: 'uzr', label: '今季UZR（野手）' },
  { key: 'fip', label: '今季FIP（投手）' },
  { key: 'salary', label: '年俸' },
  { key: 'name', label: '選手名' },
  { key: 'age', label: '年齢' },
  { key: 'status', label: '状態' },
];

interface RosterEntry {
  player: Player;
  teamKey: TeamKey;
}

function playerOVR(player: Player): number {
  return calcOVR(player);
}

// The lists show every player at their own position: the overall OVR, the same number as
// on every other list (a lineup's position OVRs are labelled where they are shown).
function playerEffectiveOVR(player: Player): number {
  return player.isP ? calcOVR(player) : effectiveOVR(player, player.pos);
}

function playerDisplayOVR(player: Player): number {
  return displayOVR(player, player.isP ? undefined : player.pos);
}

function resolveClubKey(player: Player, fallback: TeamKey): TeamKey {
  const candidate = String(player.tk ?? '');
  return TEAM_KEY_SET.has(candidate) ? (candidate as TeamKey) : fallback;
}

/** Injured first (longest out first), then the most tired pitchers for the next game. */
function statusScore(player: Player, restDate: string | null): number {
  if ((player.injuryDays ?? 0) > 0) return 1000 + (player.injuryDays ?? 0);
  return availabilityFor(player, restDate)?.fatigue ?? 0;
}

/** The 状態 tooltip: injury, or a pitcher's fatigue going into the next game. */
function statusText(player: Player, restDate: string | null): string {
  if ((player.injuryDays ?? 0) > 0) return `故障 復帰まで${player.injuryDays}試合`;
  const availability = availabilityFor(player, restDate);
  return availability ? availabilityDetail(availability) : '特記事項なし';
}

/** Names, clubs and FIP read best low to high; the rest high to low. */
function firstDirection(key: SortKey): SortDirection {
  return key === 'name' || key === 'team' || key === 'fip' ? 'asc' : 'desc';
}

/** The entry's value in a sort column; null (listed last) without this season's figure. */
function sortValue(
  entry: RosterEntry,
  key: SortKey,
  accumulated: AccumulatedStats,
  restDate: string | null,
): SortValue {
  const { player, teamKey } = entry;
  if (key === 'name') return player.name;
  if (key === 'team') return TINFO[teamKey].ab;
  if (key === 'age') return player.age;
  if (key === 'ovr') return playerOVR(player);
  if (key === 'effective') return playerEffectiveOVR(player);
  if (key === 'display') return playerDisplayOVR(player);
  if (key === 'potential') return displayPotentialOVR(player) ?? -1;
  if (key === 'salary') return player.salary ?? 0;
  if (key === 'war') {
    return playerWar(accumulated[player.id], fieldingContextFromPlayer(player));
  }
  if (key === 'uzr') {
    const stats = accumulated[player.id];
    if (!stats || stats.type !== 'bat') return null;
    return uzr(stats, fieldingContextFromPlayer(player));
  }
  if (key === 'fip') {
    const stats = accumulated[player.id];
    return stats && stats.type === 'pit' ? fip(stats) : null;
  }
  return statusScore(player, restDate);
}

const byName = (first: RosterEntry, second: RosterEntry) =>
  first.player.name.localeCompare(second.player.name, 'ja');

function batterValues(player: Player, accumulated: AccumulatedStats) {
  const stats = accumulated[player.id];
  if (!stats || stats.type !== 'bat') {
    return { average: '.---', homeRuns: '-', runsBattedIn: '-', ops: '.---' };
  }
  const onBasePlusSlugging = ops(stats);
  return {
    average: averageText(stats.h, stats.ab),
    homeRuns: String(stats.hr),
    runsBattedIn: String(stats.rbi),
    ops: onBasePlusSlugging === null ? '.---' : onBasePlusSlugging.toFixed(3).replace(/^0/, ''),
  };
}

function pitcherValues(player: Player, accumulated: AccumulatedStats) {
  const stats = accumulated[player.id];
  if (!stats || stats.type !== 'pit') {
    return { era: '-.--', record: '-', innings: '-', whip: '-.--' };
  }
  const era = earnedRunAverage(stats);
  const walksHitsPerInning = whip(stats);
  const hp = holdPoints(stats);
  return {
    era: era === null ? '-.--' : era.toFixed(2),
    record: `${stats.w}-${stats.l}${stats.sv > 0 ? ` ${stats.sv}S` : ''}${hp > 0 ? ` ${hp}HP` : ''}`,
    innings: inningsText(stats.ip3),
    whip: walksHitsPerInning === null ? '-.--' : walksHitsPerInning.toFixed(2),
  };
}

function SpecialSummary({ player }: { player: Player }) {
  const specials = player.specials ?? [];
  const hasGold = hasGoldSpecial(player);
  if (!specials.length) return <span className="roster-special-summary__none">なし</span>;
  return (
    <span
      aria-label={`特殊能力${specials.length}個${hasGold ? '、ゴールド特殊能力あり' : ''}`}
      className="roster-special-summary"
    >
      <strong>{specials.length}</strong>
      <span aria-hidden="true" className="roster-special-summary__dots">
        {specials.map((special) => {
          const definition = SPECIAL_INDEX[special.id] ?? special;
          return (
            <span
              key={special.id}
              title={definition.n}
              className="roster-special-summary__dot"
              style={{ background: definition.c }}
            />
          );
        })}
      </span>
      {hasGold && (
        <span className="special-badge special-badge--gold" aria-label="ゴールド特殊能力あり">
          ★
        </span>
      )}
    </span>
  );
}

function SortHeader({
  sortKey,
  label,
  activeKey,
  direction,
  onSort,
}: {
  sortKey: SortKey;
  label: string;
  activeKey: SortKey;
  direction: SortDirection;
  onSort(key: SortKey): void;
}) {
  const selected = sortKey === activeKey;
  return (
    <button
      type="button"
      aria-label={sortButtonLabel(label, { key: activeKey, direction }, sortKey, firstDirection)}
      onClick={() => onSort(sortKey)}
      className={`roster-sort-button${selected ? ' roster-sort-button--active' : ''}`}
    >
      {label}
      {selected ? (direction === 'asc' ? ' ↑' : ' ↓') : ''}
    </button>
  );
}

function compactFigure(
  player: Player,
  sortKey: SortKey,
  accumulated: AccumulatedStats,
): { label: string; value: string | number } {
  if (sortKey === 'potential') {
    return { label: '潜在OVR', value: displayPotentialOVR(player) ?? '―' };
  }
  if (sortKey === 'war') {
    return {
      label: 'WAR',
      value: formatWar(playerWar(accumulated[player.id], fieldingContextFromPlayer(player))),
    };
  }
  if (sortKey === 'uzr' && !player.isP) {
    const stats = accumulated[player.id];
    return {
      label: 'UZR',
      value:
        stats && stats.type === 'bat'
          ? formatSignedRuns(uzr(stats, fieldingContextFromPlayer(player)))
          : '-.-',
    };
  }
  if (sortKey === 'fip' && player.isP) {
    const stats = accumulated[player.id];
    const val = stats && stats.type === 'pit' ? fip(stats) : null;
    return { label: 'FIP', value: val === null ? '-.--' : val.toFixed(2) };
  }
  if (sortKey === 'salary') {
    return { label: '年俸', value: player.salary != null ? formatManYen(player.salary) : '—' };
  }
  return { label: 'OVR', value: playerDisplayOVR(player) };
}

/** A player in two lines on phones; the full detail (OVRs, specials) is one tap away. */
function RosterCompactRow({
  entry,
  isAllClubs,
  sortKey,
  accumulated,
  restDate,
  selected,
  selectionDisabled,
  onToggleCompare,
  onSelect,
}: {
  entry: RosterEntry;
  isAllClubs: boolean;
  sortKey: SortKey;
  accumulated: AccumulatedStats;
  restDate: string | null;
  selected: boolean;
  selectionDisabled: boolean;
  onToggleCompare(): void;
  onSelect(): void;
}) {
  const { player, teamKey } = entry;
  const batting = batterValues(player, accumulated);
  const pitching = pitcherValues(player, accumulated);
  const warVal = playerWar(accumulated[player.id], fieldingContextFromPlayer(player));
  const clubPrefix = isAllClubs ? `${TINFO[teamKey].ab} ・ ` : '';
  const fig = compactFigure(player, sortKey, accumulated);
  return (
    <CompactPlayerRow
      name={player.name}
      gold={hasGoldSpecial(player)}
      meta={`${clubPrefix}${player.isP ? player.role : player.pos} ・ ${player.age}歳 ・ 潜在OVR ${displayPotentialOVR(player) ?? '―'}`}
      stats={
        player.isP
          ? `防${pitching.era} ・ ${pitching.record} ・ WAR ${formatWar(warVal)}`
          : `${batting.average} ・ ${batting.homeRuns}本 ・ OPS ${batting.ops} ・ WAR ${formatWar(warVal)}`
      }
      badges={<PlayerStatusBadges player={player} iconsOnly restDate={restDate} />}
      figureLabel={fig.label}
      figure={fig.value}
      leading={
        <label className="compact-row__check">
          <input
            type="checkbox"
            aria-label={`${player.name}を比較対象に${selected ? '選択済み' : '追加'}`}
            checked={selected}
            disabled={selectionDisabled}
            onChange={onToggleCompare}
          />
        </label>
      }
      onSelect={onSelect}
    />
  );
}

export function RosterTable({
  team,
  teams,
  playerTeam = null,
  accumulated,
  restDate = null,
  onSelect,
}: {
  team?: Team;
  teams?: Teams;
  playerTeam?: TeamKey | null;
  accumulated: AccumulatedStats;
  /** The club's next game, for how rested each 一軍 pitcher is (single-club mode). */
  restDate?: string | null;
  onSelect(player: Player): void;
}) {
  const isAllClubs = Boolean(teams);
  const phone = useMediaQuery(PHONE_TABLE_QUERY);
  const { sort, toggle, choose, reverse, ariaSort } = useTableSort<SortKey>({
    initial: { key: 'display', direction: 'desc' },
    firstDirection,
  });
  const [filters, changeFilter] = useReducer(rosterFiltersReducer, NO_ROSTER_FILTERS);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  const entries = useMemo<RosterEntry[]>(() => {
    if (teams) {
      const list: RosterEntry[] = [];
      for (const key of ALL_TEAM_KEYS) {
        const club = teams[key];
        if (!club) continue;
        for (const player of [...club.fielders, ...club.pitchers]) {
          list.push({ player, teamKey: resolveClubKey(player, key) });
        }
      }
      return list;
    }
    if (!team) return [];
    return [...team.fielders, ...team.pitchers].map((player) => ({
      player,
      teamKey: resolveClubKey(player, team.key),
    }));
  }, [team, teams]);

  const scopeResetKey = isAllClubs ? 'all-clubs' : (team?.key ?? 'none');

  useEffect(() => {
    setSelectedIds([]);
    setCompareOpen(false);
  }, [scopeResetKey]);

  const filteredEntries = useMemo(
    () =>
      entries
        .filter(({ player, teamKey }) => matchesRosterFilters(player, teamKey, filters, isAllClubs))
        .sort(
          sortComparator(
            sort,
            (entry: RosterEntry, key: SortKey) => sortValue(entry, key, accumulated, restDate),
            byName,
          ),
        ),
    [accumulated, entries, filters, isAllClubs, restDate, sort],
  );

  const pageSize = phone ? PHONE_PAGE_SIZE : 80;
  const paged = usePaged(
    filteredEntries,
    [
      scopeResetKey,
      filters.query.trim().toLowerCase(),
      filters.club,
      filters.kind,
      filters.position,
      filters.role,
      filters.age,
      filters.trait,
      sort.key,
      sort.direction,
      pageSize,
    ].join('|'),
    pageSize,
  );

  const desktopRows = isAllClubs ? paged.shown : filteredEntries;

  const comparePlayers = selectedIds
    .map((id) => entries.find((entry) => entry.player.id === id)?.player)
    .filter((player): player is Player => Boolean(player));

  const sortOptions = useMemo(() => {
    const opts = isAllClubs
      ? [
          { key: 'team' as SortKey, label: '球団' },
          ...BASE_SORT_OPTIONS.filter((o) => o.key !== 'status'),
        ]
      : BASE_SORT_OPTIONS;
    return opts;
  }, [isAllClubs]);

  const toggleCompare = (playerId: string) => {
    setSelectedIds((current) => {
      if (current.includes(playerId)) return current.filter((id) => id !== playerId);
      return current.length < 3 ? [...current, playerId] : current;
    });
  };

  if (!entries.length) return <EmptyState>登録選手がいません。</EmptyState>;

  const titleLabel = isAllClubs ? '全球団 選手名鑑（12球団横断）' : `${team?.n ?? ''}のロスター`;

  return (
    <>
      <Card ariaLabel={titleLabel}>
        <SectionTitle>{isAllClubs ? '全球団 選手一覧（12球団横断）' : '選手一覧'}</SectionTitle>
        <div className="roster-filters">
          <label className="roster-filters__field roster-filters__field--search">
            選手名検索
            <input
              type="search"
              aria-label="選手名で検索"
              placeholder="名前の一部を入力"
              value={filters.query}
              onChange={(event) => changeFilter({ filter: 'query', value: event.target.value })}
              className="roster-filters__search"
            />
          </label>
          {isAllClubs && (
            <label className="roster-filters__field">
              球団・リーグ
              <select
                aria-label="球団・リーグで絞り込む"
                value={filters.club}
                onChange={(event) =>
                  changeFilter({ filter: 'club', value: event.target.value as ClubScopeFilter })
                }
                className="roster-filters__select"
              >
                <option value="all">全球団（12球団）</option>
                <option value="central">セ・リーグ（6球団）</option>
                <option value="pacific">パ・リーグ（6球団）</option>
                {ALL_TEAM_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {TINFO[key].n}
                    {key === playerTeam ? '（自球団）' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="roster-filters__field">
            投打
            <select
              aria-label="投手と野手で絞り込む"
              value={filters.kind}
              onChange={(event) =>
                changeFilter({ filter: 'kind', value: event.target.value as KindFilter })
              }
              className="roster-filters__select"
            >
              <option value="all">すべて</option>
              <option value="fielder">野手</option>
              <option value="pitcher">投手</option>
            </select>
          </label>
          {filters.kind !== 'pitcher' && (
            <label className="roster-filters__field">
              守備位置
              <select
                aria-label="守備位置で絞り込む"
                value={filters.position}
                onChange={(event) =>
                  changeFilter({ filter: 'position', value: event.target.value as PositionFilter })
                }
                className="roster-filters__select"
              >
                <option value="all">すべて</option>
                {FIELD_POSITIONS.map((position) => (
                  <option key={position} value={position}>
                    {position}
                  </option>
                ))}
              </select>
            </label>
          )}
          {filters.kind !== 'fielder' && (
            <label className="roster-filters__field">
              投手起用
              <select
                aria-label="投手の起用法で絞り込む"
                value={filters.role}
                onChange={(event) =>
                  changeFilter({ filter: 'role', value: event.target.value as RoleFilter })
                }
                className="roster-filters__select"
              >
                <option value="all">すべて</option>
                <option value="先発">先発</option>
                <option value="リリーフ">リリーフ</option>
                <option value="クローザー">クローザー</option>
              </select>
            </label>
          )}
          <label className="roster-filters__field">
            年齢帯
            <select
              aria-label="年齢帯で絞り込む"
              value={filters.age}
              onChange={(event) =>
                changeFilter({ filter: 'age', value: event.target.value as AgeFilter })
              }
              className="roster-filters__select"
            >
              <option value="all">すべて</option>
              <option value="under24">24歳以下</option>
              <option value="25to29">25〜29歳</option>
              <option value="over30">30歳以上</option>
            </select>
          </label>
          <label className="roster-filters__field">
            特徴・条件
            <select
              aria-label="特徴・契約条件で絞り込む"
              value={filters.trait}
              onChange={(event) =>
                changeFilter({ filter: 'trait', value: event.target.value as TraitFilter })
              }
              className="roster-filters__select"
            >
              <option value="all">すべて</option>
              <option value="u25prospect">若手有望株（25歳以下・潜在72+）</option>
              <option value="faSoon">FA間近・保有（残り1年以内）</option>
              <option value="foreign">外国人選手</option>
              <option value="farm">二軍登録</option>
            </select>
          </label>
          <span className="roster-filters__count">
            {filteredEntries.length} / {entries.length}名
          </span>
        </div>

        {!filteredEntries.length ? (
          <EmptyState>条件に一致する選手がいません。</EmptyState>
        ) : (
          <>
            <div className="mobile-table-sort" aria-label="モバイル用ロスター並べ替え">
              <label>
                並び順
                <select
                  aria-label="ロスターの並び順"
                  value={sort.key}
                  onChange={(event) => choose(event.target.value as SortKey)}
                >
                  {sortOptions.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                aria-label={`現在${sort.direction === 'asc' ? '昇順' : '降順'}。順序を反転`}
                onClick={reverse}
              >
                {sort.direction === 'asc' ? '昇順 ↑' : '降順 ↓'}
              </button>
            </div>

            {phone ? (
              <div
                className="compact-list"
                role="list"
                aria-label={`${isAllClubs ? '全球団' : (team?.n ?? '')}の選手一覧（タップで詳細）`}
              >
                {paged.shown.map((entry) => {
                  const selected = selectedIds.includes(entry.player.id);
                  return (
                    <div role="listitem" key={entry.player.id}>
                      <RosterCompactRow
                        entry={entry}
                        isAllClubs={isAllClubs}
                        sortKey={sort.key}
                        accumulated={accumulated}
                        restDate={isAllClubs ? null : restDate}
                        selected={selected}
                        selectionDisabled={selectedIds.length >= 3 && !selected}
                        onToggleCompare={() => toggleCompare(entry.player.id)}
                        onSelect={() => onSelect(entry.player)}
                      />
                    </div>
                  );
                })}
                <ShowMoreRows remaining={paged.remaining} onMore={paged.showMore} />
              </div>
            ) : (
              <div className="roster-table-wrap desktop-table-view">
                <table
                  className="roster-table"
                  aria-label={`${isAllClubs ? '全球団' : (team?.n ?? '')}の選手一覧`}
                >
                  <caption>
                    選手名を選択すると詳細を表示します。チェックボックスで球団をまたいで最大3人まで能力・WAR・潜在OVRを比較できます。
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">比較</th>
                      {isAllClubs && (
                        <th scope="col" aria-sort={ariaSort('team')}>
                          <SortHeader
                            sortKey="team"
                            label="球団"
                            activeKey={sort.key}
                            direction={sort.direction}
                            onSort={toggle}
                          />
                        </th>
                      )}
                      <th scope="col" aria-sort={ariaSort('name')} className="roster-cell--left">
                        <SortHeader
                          sortKey="name"
                          label="選手"
                          activeKey={sort.key}
                          direction={sort.direction}
                          onSort={toggle}
                        />
                      </th>
                      <th scope="col" aria-sort={ariaSort('age')}>
                        <SortHeader
                          sortKey="age"
                          label="年齢"
                          activeKey={sort.key}
                          direction={sort.direction}
                          onSort={toggle}
                        />
                      </th>
                      <th scope="col">役割</th>
                      <th scope="col" aria-sort={ariaSort('display')}>
                        <TermTooltip term="OVR" description={OVR_DESCRIPTIONS.overall} />{' '}
                        <SortHeader
                          sortKey="display"
                          label="並替"
                          activeKey={sort.key}
                          direction={sort.direction}
                          onSort={toggle}
                        />
                      </th>
                      <th scope="col" aria-sort={ariaSort('potential')}>
                        <span className={ovrKindClass('potential')}>
                          <TermTooltip term="潜在OVR" description={OVR_DESCRIPTIONS.potential} />
                        </span>{' '}
                        <SortHeader
                          sortKey="potential"
                          label="並替"
                          activeKey={sort.key}
                          direction={sort.direction}
                          onSort={toggle}
                        />
                      </th>
                      <th scope="col" aria-sort={ariaSort('war')}>
                        <TermTooltip
                          term="WAR"
                          description="今季の打撃・走塁・UZR守備・投球FIPを統合した総合勝利貢献度です。"
                        />{' '}
                        <SortHeader
                          sortKey="war"
                          label="並替"
                          activeKey={sort.key}
                          direction={sort.direction}
                          onSort={toggle}
                        />
                      </th>
                      {isAllClubs ? (
                        <th scope="col" aria-sort={ariaSort('salary')}>
                          <SortHeader
                            sortKey="salary"
                            label="年俸"
                            activeKey={sort.key}
                            direction={sort.direction}
                            onSort={toggle}
                          />
                        </th>
                      ) : (
                        <th scope="col" aria-sort={ariaSort('status')}>
                          <SortHeader
                            sortKey="status"
                            label="状態"
                            activeKey={sort.key}
                            direction={sort.direction}
                            onSort={toggle}
                          />
                        </th>
                      )}
                      <th scope="col">特殊</th>
                      <th scope="col" className="roster-cell--left">
                        今季
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {desktopRows.map(({ player, teamKey }) => {
                      const dispOvr = playerDisplayOVR(player);
                      const ceiling = displayPotentialOVR(player);
                      const warVal = playerWar(
                        accumulated[player.id],
                        fieldingContextFromPlayer(player),
                      );
                      const selected = selectedIds.includes(player.id);
                      const selectionDisabled = selectedIds.length >= 3 && !selected;
                      const club = TINFO[teamKey];
                      return (
                        <tr key={player.id}>
                          <td className="roster-cell--center">
                            <input
                              type="checkbox"
                              aria-label={`${player.name}を比較対象に${selected ? '選択済み' : '追加'}`}
                              checked={selected}
                              disabled={selectionDisabled}
                              onChange={() => toggleCompare(player.id)}
                            />
                          </td>
                          {isAllClubs && (
                            <td className="roster-cell--center">
                              <span
                                className="roster-club-chip"
                                style={{ color: teamTextColor(club.c) }}
                              >
                                {club.ab}
                              </span>
                            </td>
                          )}
                          <td>
                            <span className="stats-name-cell">
                              <button
                                className="roster-player-button"
                                type="button"
                                onClick={() => onSelect(player)}
                                aria-label={`${player.name}の詳細を表示`}
                              >
                                {player.name}
                              </button>
                              {hasGoldSpecial(player) && <GoldStar />}
                            </span>
                          </td>
                          <td className="roster-cell--center">{player.age}</td>
                          <td className="roster-cell--center roster-cell--muted">
                            {player.isP ? player.role : player.pos}
                          </td>
                          <td className="roster-cell--center roster-cell--strong">
                            <DisplayOVRValue
                              player={player}
                              position={player.isP ? undefined : player.pos}
                              compact
                            />
                          </td>
                          <td
                            className={`roster-cell--center roster-cell--strong${ceiling == null ? ' roster-cell--muted' : ceiling >= 80 ? ' metric-highlight' : ceiling - dispOvr >= 6 ? ' roster-cell--upside' : ` ${ovrKindClass('potential')}`}`}
                          >
                            {ceiling ?? '―'}
                          </td>
                          <td
                            className={`roster-cell--center${warVal !== null && warVal >= 3 ? ' metric-highlight' : ' roster-cell--muted'}`}
                          >
                            {formatWar(warVal)}
                          </td>
                          {isAllClubs ? (
                            <td className="roster-cell--center roster-cell--muted">
                              {player.salary != null ? formatManYen(player.salary) : '—'}
                            </td>
                          ) : (
                            <td
                              className="roster-cell--center"
                              title={statusText(player, restDate)}
                            >
                              {getPlayerStatuses(player, restDate).length ? (
                                <PlayerStatusBadges player={player} compact restDate={restDate} />
                              ) : (
                                <span className="roster-status-normal" aria-label="特記事項なし">
                                  —
                                </span>
                              )}
                            </td>
                          )}
                          <td className="roster-cell--center">
                            <SpecialSummary player={player} />
                          </td>
                          <td className="roster-cell--muted">
                            {player.isP ? (
                              <PitcherStatLine player={player} accumulated={accumulated} detailed />
                            ) : (
                              <BatterStatLine player={player} accumulated={accumulated} detailed />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {isAllClubs && <ShowMoreRows remaining={paged.remaining} onMore={paged.showMore} />}
              </div>
            )}
          </>
        )}
      </Card>

      {selectedIds.length > 0 && (
        <div role="region" aria-label="選手比較の操作" className="roster-compare-bar">
          <div className="roster-compare-bar__summary">
            <strong>{selectedIds.length}人を選択中</strong>
            <div className="roster-compare-bar__names">
              {comparePlayers.map((player) => player.name).join('、')}
            </div>
          </div>
          <div className="roster-compare-bar__actions">
            <Button
              onClick={() => setSelectedIds([])}
              color="var(--color-surface-muted)"
              ariaLabel="比較対象の選択をすべて解除"
            >
              解除
            </Button>
            <Button
              onClick={() => setCompareOpen(true)}
              disabled={selectedIds.length < 2}
              ariaLabel="選択した選手を比較"
            >
              比較する
            </Button>
          </div>
        </div>
      )}

      {compareOpen && (
        <PlayerCompareModal
          players={comparePlayers}
          accumulated={accumulated}
          onSelect={(player) => {
            setCompareOpen(false);
            onSelect(player);
          }}
          onClose={() => setCompareOpen(false)}
        />
      )}
    </>
  );
}
