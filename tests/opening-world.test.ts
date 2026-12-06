import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, FINANCE_BALANCE, PACIFIC } from '../src/data';
import {
  PLAYING_TIME_BY_SLOT,
  assignActiveRoster,
  baseBudget,
  budgetCeiling,
  estimatedPlayingTime,
  financeOf,
  initSettledWorld,
  initTeams,
  openingFinances,
  playingTimeSlots,
  seedMainRandom,
  teamPayroll,
  withTeamContractDefaults,
} from '../src/engine';
import type { BatterStats, PitcherStats, TeamKey, Teams } from '../src/engine/types';

// 7c (docs/improvement-proposals-2.md 1.1): the twenty winters that settle a new world grow
// its players on the playing time their place on the club would have given, and the world
// opens on an ordinary season's finances.

const KEYS: TeamKey[] = [...CENTRAL, ...PACIFIC];

function freshTeams(seed: number): Teams {
  seedMainRandom(seed);
  return withTeamContractDefaults(initTeams());
}

test('every player on the 一軍, and only they, has a place for playing time', () => {
  const teams = freshTeams(7101);
  for (const teamKey of KEYS) {
    const team = teams[teamKey];
    const registered = assignActiveRoster(team);
    const active = new Set(
      [...registered.pitchers, ...registered.fielders]
        .filter((player) => player.activeRoster !== false)
        .map((player) => player.id),
    );
    const slots = playingTimeSlots(team);
    assert.deepEqual(new Set(slots.keys()), active, teamKey);
    const ranks = (role: string) =>
      [...slots.values()]
        .filter((slot) => slot.role === role)
        .map((slot) => slot.rank)
        .sort((a, b) => a - b);
    assert.deepEqual(
      ranks('lineup'),
      [1, 2, 3, 4, 5, 6, 7, 8, 9],
      `${teamKey}: nine in the lineup`,
    );
    const rotation = ranks('rotation');
    assert.ok(rotation.length >= 5, `${teamKey}: a rotation`);
    assert.deepEqual(
      rotation,
      rotation.map((_, index) => index + 1),
      `${teamKey}: the rotation's ranks run from 1`,
    );
    for (const [id, slot] of slots) {
      const player = [...team.pitchers, ...team.fielders].find((each) => each.id === id)!;
      const pitching = slot.role === 'rotation' || slot.role === 'bullpen';
      assert.equal(player.isP, pitching, `${player.name} (${slot.role})`);
    }
  }
});

test('the estimated season is the same for the same winter, and drawn from its slot', () => {
  const teams = freshTeams(7102);
  const first = estimatedPlayingTime(teams, 2010);
  assert.deepEqual(estimatedPlayingTime(teams, 2010), first, 'the same winter, the same season');
  assert.notDeepEqual(estimatedPlayingTime(teams, 2011), first, 'another winter draws again');
  for (const teamKey of KEYS) {
    const team = teams[teamKey];
    for (const [id, slot] of playingTimeSlots(team)) {
      const line = first[id];
      const table = PLAYING_TIME_BY_SLOT[slot.role];
      const season = table[Math.min(slot.rank, table.length) - 1]!;
      if (!line) {
        // Only a slot that can play nothing goes without a line.
        assert.ok(season.volume.includes(0), `${id}: ${slot.role} ${slot.rank}`);
        continue;
      }
      const volume =
        slot.role === 'rotation' || slot.role === 'bullpen'
          ? (line as PitcherStats).ip3
          : (line as BatterStats).pa;
      const index = season.volume.indexOf(volume);
      assert.ok(index >= 0, `${id}: ${volume} is one of the slot's quantiles`);
      assert.equal(line.g, season.games[index], `${id}: its games go with its volume`);
    }
    const offRoster = [...team.pitchers, ...team.fielders].filter(
      (player) => !playingTimeSlots(team).has(player.id),
    );
    for (const player of offRoster) assert.equal(first[player.id], undefined, player.name);
  }
  // The lineup's first places play a full season.
  const leadOffs = KEYS.map((teamKey) => {
    const [id] = [...playingTimeSlots(teams[teamKey])].find(
      ([, slot]) => slot.role === 'lineup' && slot.rank === 1,
    )!;
    return (first[id] as BatterStats).pa;
  });
  assert.ok(Math.min(...leadOffs) >= 550, `top of the lineup: ${leadOffs.join(', ')}`);
});

test('a club opens on an ordinary season: its budget, and the reserve that season left', () => {
  const teams = freshTeams(7103);
  // Twenty winters of posting fees and 金銭補償, with nothing to take them down.
  for (const teamKey of KEYS) {
    const team = teams[teamKey];
    teams[teamKey] = {
      ...team,
      finance: {
        budget: baseBudget(teamKey),
        revenue: baseBudget(teamKey),
        reserve: 190000,
        compensation: 30000,
        spentFromBudget: 15000,
      },
    };
  }
  const opened = openingFinances(teams);
  let merchandise = 0;
  for (const teamKey of KEYS) {
    const finance = financeOf(opened[teamKey]);
    const base = baseBudget(teamKey);
    assert.ok(finance.budget >= base * FINANCE_BALANCE.minimumBudgetShare - 1, teamKey);
    assert.ok(finance.budget <= budgetCeiling(), teamKey);
    assert.ok((finance.reserve ?? 0) <= base * FINANCE_BALANCE.maximumReserveShare + 500, teamKey);
    const unused = Math.max(0, finance.budget - teamPayroll(opened[teamKey]));
    assert.ok(
      // Budgets are kept in units of 1000万円.
      Math.abs((finance.reserve ?? 0) - unused * FINANCE_BALANCE.surplusCarryoverRate) <= 500 ||
        Math.abs((finance.reserve ?? 0) - base * FINANCE_BALANCE.maximumReserveShare) <= 500,
      `${teamKey}: the reserve is what the season left unspent`,
    );
    assert.equal(finance.compensation, undefined);
    assert.equal(finance.spentFromBudget, undefined);
    assert.equal(finance.overspendLevy, undefined);
    merchandise += finance.merchandiseRevenue ?? 0;
  }
  assert.ok(
    Math.abs(merchandise / KEYS.length - FINANCE_BALANCE.openingMerchandiseRevenue) <= 500,
    `the league's merchandise income opens at its level: ${merchandise / KEYS.length}`,
  );
});

test('a settled world opens with budgets above the base and room much like a played league', () => {
  seedMainRandom(7104);
  const { teams } = initSettledWorld(2026, 6);
  let budgets = 0;
  let room = 0;
  for (const teamKey of KEYS) {
    const finance = financeOf(teams[teamKey]);
    assert.ok(finance.merchandiseRevenue != null, `${teamKey}: opened on a season's finances`);
    budgets += finance.budget - baseBudget(teamKey);
    room += finance.budget + (finance.reserve ?? 0) - teamPayroll(teams[teamKey]);
  }
  assert.ok(budgets / KEYS.length > 20000, `budgets above the base: ${budgets / KEYS.length}`);
  assert.ok(
    room / KEYS.length < 120000,
    `no club opens on twenty winters' reserve: ${room / KEYS.length}`,
  );
});
