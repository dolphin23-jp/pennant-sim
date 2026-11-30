import { FIELD_POSITIONS } from '../../data';
import type { AgeFilter, PositionFilter } from './playerFilters';

/** Age-band (and, for batters, eligible-position) filter controls shared by every
 * player-picking list in the lineup/rotation editors - same convention as the Roster
 * tab's filters (RosterTable), just scoped to whichever candidate pool is showing. */
export function AgePositionFilterBar({
  ageFilter,
  onAgeFilterChange,
  positionFilter,
  onPositionFilterChange,
  matchCount,
  totalCount,
  ariaLabelPrefix,
}: {
  ageFilter: AgeFilter;
  onAgeFilterChange(next: AgeFilter): void;
  positionFilter?: PositionFilter;
  onPositionFilterChange?(next: PositionFilter): void;
  matchCount: number;
  totalCount: number;
  ariaLabelPrefix: string;
}) {
  const showPosition = positionFilter !== undefined && Boolean(onPositionFilterChange);
  return (
    <div className="filter-bar">
      {showPosition && (
        <label className="ui-field">
          可能ポジション
          <select
            aria-label={`${ariaLabelPrefix}を可能ポジションで絞り込む`}
            value={positionFilter}
            onChange={(event) => onPositionFilterChange?.(event.target.value as PositionFilter)}
            className="ui-select"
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
      <label className="ui-field">
        年齢帯
        <select
          aria-label={`${ariaLabelPrefix}を年齢帯で絞り込む`}
          value={ageFilter}
          onChange={(event) => onAgeFilterChange(event.target.value as AgeFilter)}
          className="ui-select"
        >
          <option value="all">すべて</option>
          <option value="under24">24歳以下</option>
          <option value="25to29">25〜29歳</option>
          <option value="over30">30歳以上</option>
        </select>
      </label>
      <span className="filter-bar__count">
        {matchCount} / {totalCount}名
      </span>
    </div>
  );
}
