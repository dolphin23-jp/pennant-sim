import { CENTRAL, PACIFIC } from '../../data';
import { isForeignPlayer, playerCeilingOVR, yearsUntilFreeAgency } from '../../engine';
import type { PitcherRole, Player, TeamKey } from '../../engine';
import {
  matchesAge,
  matchesPositionFilter,
  type AgeFilter,
  type PositionFilter,
} from './playerFilters';

export type KindFilter = 'all' | 'fielder' | 'pitcher';
export type ClubScopeFilter = 'all' | 'central' | 'pacific' | TeamKey;
export type RoleFilter = 'all' | PitcherRole;
export type TraitFilter = 'all' | 'u25prospect' | 'faSoon' | 'foreign' | 'farm';

/** The roster list's filters: the name search and each select above the list. */
export interface RosterFilters {
  query: string;
  club: ClubScopeFilter;
  kind: KindFilter;
  position: PositionFilter;
  role: RoleFilter;
  age: AgeFilter;
  trait: TraitFilter;
}

export const NO_ROSTER_FILTERS: RosterFilters = {
  query: '',
  club: 'all',
  kind: 'all',
  position: 'all',
  role: 'all',
  age: 'all',
  trait: 'all',
};

export type RosterFilterChange =
  | { filter: 'query'; value: string }
  | { filter: 'club'; value: ClubScopeFilter }
  | { filter: 'kind'; value: KindFilter }
  | { filter: 'position'; value: PositionFilter }
  | { filter: 'role'; value: RoleFilter }
  | { filter: 'age'; value: AgeFilter }
  | { filter: 'trait'; value: TraitFilter };

/**
 * One filter changed. 投打, 守備位置 and 投手起用 stay consistent with each other: choosing a
 * position means fielders (and no pitching role), choosing a role means pitchers (and no
 * position), and choosing fielders or pitchers clears the filter of the other kind.
 */
export function rosterFiltersReducer(
  filters: RosterFilters,
  change: RosterFilterChange,
): RosterFilters {
  switch (change.filter) {
    case 'kind':
      return {
        ...filters,
        kind: change.value,
        position: change.value === 'pitcher' ? 'all' : filters.position,
        role: change.value === 'fielder' ? 'all' : filters.role,
      };
    case 'position':
      return change.value === 'all'
        ? { ...filters, position: 'all' }
        : { ...filters, position: change.value, kind: 'fielder', role: 'all' };
    case 'role':
      return change.value === 'all'
        ? { ...filters, role: 'all' }
        : { ...filters, role: change.value, kind: 'pitcher', position: 'all' };
    case 'query':
      return { ...filters, query: change.value };
    case 'club':
      return { ...filters, club: change.value };
    case 'age':
      return { ...filters, age: change.value };
    case 'trait':
      return { ...filters, trait: change.value };
  }
}

function matchesTrait(player: Player, trait: TraitFilter): boolean {
  if (trait === 'all') return true;
  if (trait === 'u25prospect') return player.age <= 25 && playerCeilingOVR(player) >= 72;
  if (trait === 'faSoon') {
    if (isForeignPlayer(player) || player.serviceYears == null) return false;
    const yearsLeft = yearsUntilFreeAgency(player);
    return yearsLeft !== null && yearsLeft <= 1;
  }
  if (trait === 'foreign') return isForeignPlayer(player);
  if (trait === 'farm') return player.squad === 'farm';
  return true;
}

/** Whether a player on `teamKey` passes every filter; the club filter only lists all clubs. */
export function matchesRosterFilters(
  player: Player,
  teamKey: TeamKey,
  filters: RosterFilters,
  isAllClubs: boolean,
): boolean {
  const query = filters.query.trim().toLowerCase();
  if (query && !player.name.toLowerCase().includes(query)) return false;
  const club = filters.club;
  if (isAllClubs && club !== 'all') {
    if (club === 'central' && !CENTRAL.includes(teamKey)) return false;
    if (club === 'pacific' && !PACIFIC.includes(teamKey)) return false;
    if (club !== 'central' && club !== 'pacific' && teamKey !== club) return false;
  }
  if (filters.kind === 'fielder' && player.isP) return false;
  if (filters.kind === 'pitcher' && !player.isP) return false;
  if (!matchesPositionFilter(player, filters.position)) return false;
  if (filters.role !== 'all' && (!player.isP || player.role !== filters.role)) return false;
  if (!matchesAge(player, filters.age)) return false;
  return matchesTrait(player, filters.trait);
}
