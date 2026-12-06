import assert from 'node:assert/strict';
import test from 'node:test';

import { NO_ROSTER_FILTERS, rosterFiltersReducer } from '../src/components/widgets/rosterFilters';
import {
  compareSortValues,
  nextSort,
  sortButtonLabel,
  sortComparator,
  type SortDirection,
} from '../src/components/widgets/useTableSort';

const firstDirection = (key: string): SortDirection => (key === 'name' ? 'asc' : 'desc');

test('a header turns its column around and starts another in its own direction', () => {
  assert.deepEqual(nextSort({ key: 'war', direction: 'desc' }, 'war', firstDirection), {
    key: 'war',
    direction: 'asc',
  });
  assert.deepEqual(nextSort({ key: 'war', direction: 'asc' }, 'name', firstDirection), {
    key: 'name',
    direction: 'asc',
  });
  assert.deepEqual(nextSort({ key: 'name', direction: 'asc' }, 'age', firstDirection), {
    key: 'age',
    direction: 'desc',
  });
});

test('a header’s label names the direction pressing it sorts (8c)', () => {
  // Another column starts its own way: WAR highest first, so 降順, not 昇順.
  assert.equal(
    sortButtonLabel('WAR', { key: 'name', direction: 'asc' }, 'war', firstDirection),
    'WARで降順に並べ替え',
  );
  assert.equal(
    sortButtonLabel('名前', { key: 'war', direction: 'desc' }, 'name', firstDirection),
    '名前で昇順に並べ替え',
  );
  // The sorted column turns around.
  for (const direction of ['asc', 'desc'] as const) {
    const label = sortButtonLabel('WAR', { key: 'war', direction }, 'war', firstDirection);
    const next = nextSort({ key: 'war', direction }, 'war', firstDirection).direction;
    assert.equal(label, `WARで${next === 'asc' ? '昇順' : '降順'}に並べ替え`);
  }
});

test('cells compare as Japanese text or numbers, with empty cells last either way', () => {
  assert.ok(compareSortValues(1, 2, 'asc') < 0);
  assert.ok(compareSortValues(1, 2, 'desc') > 0);
  assert.equal(compareSortValues('あ', 'い', 'asc'), 'あ'.localeCompare('い', 'ja'));
  assert.equal(compareSortValues(null, null, 'asc'), 0);
  for (const direction of ['asc', 'desc'] as const) {
    assert.equal(compareSortValues(null, 3, direction), 1);
    assert.equal(compareSortValues(3, null, direction), -1);
  }
});

test('rows sort by the column and fall back to the tie-break', () => {
  type Row = { name: string; war: number | null };
  const rows: Row[] = [
    { name: 'C', war: null },
    { name: 'B', war: 2 },
    { name: 'A', war: 2 },
    { name: 'D', war: 5 },
  ];
  const byName = (first: Row, second: Row) => first.name.localeCompare(second.name);
  const value = (row: Row) => row.war;
  const desc = [...rows].sort(sortComparator({ key: 'war', direction: 'desc' }, value, byName));
  assert.deepEqual(
    desc.map((row) => row.name),
    ['D', 'A', 'B', 'C'],
  );
  const asc = [...rows].sort(sortComparator({ key: 'war', direction: 'asc' }, value, byName));
  assert.deepEqual(
    asc.map((row) => row.name),
    ['A', 'B', 'D', 'C'],
  );
});

test('the roster filters keep 投打, 守備位置 and 投手起用 consistent', () => {
  const position = rosterFiltersReducer(
    { ...NO_ROSTER_FILTERS, kind: 'pitcher', role: '先発' },
    { filter: 'position', value: '遊撃手' },
  );
  assert.deepEqual(position, {
    ...NO_ROSTER_FILTERS,
    kind: 'fielder',
    position: '遊撃手',
    role: 'all',
  });
  const role = rosterFiltersReducer(position, { filter: 'role', value: 'クローザー' });
  assert.deepEqual(role, {
    ...NO_ROSTER_FILTERS,
    kind: 'pitcher',
    position: 'all',
    role: 'クローザー',
  });
  // Clearing a position or role leaves 投打 as it is.
  assert.equal(rosterFiltersReducer(role, { filter: 'role', value: 'all' }).kind, 'pitcher');
  assert.equal(
    rosterFiltersReducer(position, { filter: 'position', value: 'all' }).kind,
    'fielder',
  );
  // Choosing fielders clears the pitching role; pitchers clear the position.
  assert.equal(rosterFiltersReducer(role, { filter: 'kind', value: 'fielder' }).role, 'all');
  assert.equal(
    rosterFiltersReducer(position, { filter: 'kind', value: 'pitcher' }).position,
    'all',
  );
  const all = rosterFiltersReducer(position, { filter: 'kind', value: 'all' });
  assert.equal(all.position, '遊撃手');
  assert.equal(rosterFiltersReducer(all, { filter: 'query', value: '田中' }).query, '田中');
});
