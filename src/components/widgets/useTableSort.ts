import { useState } from 'react';

export type SortDirection = 'asc' | 'desc';

export interface SortState<K extends string> {
  key: K;
  direction: SortDirection;
}

/** A cell's value for sorting; null for an empty cell (no stats, no rate yet). */
export type SortValue = number | string | null;

const flip = (direction: SortDirection): SortDirection => (direction === 'asc' ? 'desc' : 'asc');

/** A column header pressed: the column already sorted on turns around; another column starts
 * the way it reads best (names A to Z, ERA low to high, most numbers high to low). */
export function nextSort<K extends string>(
  current: SortState<K>,
  key: K,
  firstDirection: (key: K) => SortDirection,
): SortState<K> {
  return current.key === key
    ? { key, direction: flip(current.direction) }
    : { key, direction: firstDirection(key) };
}

export const SORT_DIRECTION_LABEL: Record<SortDirection, string> = { asc: '昇順', desc: '降順' };

/** 8c: what pressing a column's header will do, as its label reads it: the direction
 * `nextSort` will take (another column starts its own way, most of them 降順). */
export function sortButtonLabel<K extends string>(
  label: string,
  current: SortState<K>,
  key: K,
  firstDirection: (key: K) => SortDirection,
): string {
  const next = nextSort(current, key, firstDirection).direction;
  return `${label}で${SORT_DIRECTION_LABEL[next]}に並べ替え`;
}

/** Two cells of the sorted column: text in Japanese order, numbers by size, and an empty cell
 * after every filled one whichever way the column runs. */
export function compareSortValues(
  first: SortValue,
  second: SortValue,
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

/** Sorts rows by the column, then by `tieBreak` where the column's values are level. */
export function sortComparator<T, K extends string>(
  sort: SortState<K>,
  value: (row: T, key: K) => SortValue,
  tieBreak: (first: T, second: T) => number,
): (first: T, second: T) => number {
  return (first, second) =>
    compareSortValues(value(first, sort.key), value(second, sort.key), sort.direction) ||
    tieBreak(first, second);
}

/**
 * The sort of a table with sortable columns and the phone's 並び順 controls. `fallback` is
 * the sort shown while the stored column is not on the table (the batters' 打率 after a switch
 * to pitchers); the stored choice comes back with its columns.
 */
export function useTableSort<K extends string>({
  initial,
  firstDirection,
  fallback,
  available,
}: {
  initial: SortState<K>;
  firstDirection(key: K): SortDirection;
  fallback?: SortState<K>;
  available?(key: K): boolean;
}) {
  const [stored, setStored] = useState<SortState<K>>(initial);
  const shown = (state: SortState<K>) =>
    fallback && available && !available(state.key) ? fallback : state;
  const sort = shown(stored);
  return {
    sort,
    /** A column header: from the sort shown, as its label reads (sortButtonLabel). */
    toggle: (key: K) => setStored((current) => nextSort(shown(current), key, firstDirection)),
    /** The phone's 並び順 select. */
    choose: (key: K) => setStored({ key, direction: firstDirection(key) }),
    /** The phone's 昇順/降順 button: the sort shown turns around. */
    reverse: () =>
      setStored((current) => {
        const from = shown(current);
        return { key: from.key, direction: flip(from.direction) };
      }),
    /** For the column's header cell. */
    ariaSort: (key: K): 'ascending' | 'descending' | undefined =>
      sort.key === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined,
  };
}
