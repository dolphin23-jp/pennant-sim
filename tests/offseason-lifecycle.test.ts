import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  countForeignPlayers,
  finalizeCpuRosters,
  genFreeAgentMarket,
  initTeams,
  prepareCpuRostersForDraft,
  resetRandom,
  runAutomatedOffseason,
  cpuAutoSignMarketRounds,
  type Player,
  type TeamKey,
} from '../src/engine';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const rosterIds = (team: ReturnType<typeof initTeams>[TeamKey]): string[] =>
  [...team.pitchers, ...team.fielders].map((player) => player.id);

test('CPU roster preparation creates draft space without changing the user team', () => {
  configureRandom(mulberry32(20260728), () => 1_700_000_000_000);
  try {
    const teams = initTeams();
    const userTeam: TeamKey = 'giants';
    const originalUserIds = rosterIds(teams[userTeam]);
    const prepared = prepareCpuRostersForDraft(teams, { excludedTeam: userTeam });

    assert.deepEqual(rosterIds(prepared.teams[userTeam]), originalUserIds);
    assert.equal(prepared.exits.length, 11 * 6);
    for (const [teamKey, team] of Object.entries(prepared.teams)) {
      if (teamKey === userTeam) {
        assert.equal(team.pitchers.length, 28);
        assert.equal(team.fielders.length, 35);
      } else {
        assert.equal(team.pitchers.length, 25);
        assert.equal(team.fielders.length, 32);
      }
    }
  } finally {
    resetRandom();
  }
});

test('mandatory retirement at 42 happens even when a CPU roster is at its minimum size', () => {
  configureRandom(mulberry32(20260730), () => 1_700_000_000_000);
  try {
    const teams = initTeams();
    const veteran = (player: (typeof teams.tigers.pitchers)[number]) => ({ ...player, age: 43 });
    const pitchers = teams.tigers.pitchers.slice(0, 18);
    const fielders = teams.tigers.fielders.slice(0, 22);
    teams.tigers = {
      ...teams.tigers,
      pitchers: [veteran(pitchers[0]!), veteran(pitchers[1]!), ...pitchers.slice(2)],
      fielders: [veteran(fielders[0]!), ...fielders.slice(1)],
    };
    const veteranIds = [pitchers[0]!.id, pitchers[1]!.id, fielders[0]!.id];

    const prepared = prepareCpuRostersForDraft(teams, { excludedTeam: 'giants' });
    const tigersExits = prepared.exits.filter((exit) => exit.teamKey === 'tigers');
    for (const id of veteranIds) {
      assert.equal(tigersExits.find((exit) => exit.playerId === id)?.reason, 'mandatoryRetirement');
    }
    const remaining = rosterIds(prepared.teams.tigers);
    assert.ok(veteranIds.every((id) => !remaining.includes(id)));
    // Only the mandatory retirements leave a roster that was already at its minimum.
    assert.equal(tigersExits.length, veteranIds.length);
  } finally {
    resetRandom();
  }
});

test("the winter's final cuts never release a player the club drafted that winter", () => {
  configureRandom(mulberry32(20261201), () => 1_700_000_000_000);
  try {
    const teams = initTeams();
    // Six picks, the weakest players on the roster by far, push the club over its targets;
    // everyone else is in his prime, so only a club's judgement decides who goes.
    const prime = (player: Player): Player => ({ ...player, age: 27 });
    const draftee = (player: Player, index: number): Player => ({
      ...player,
      id: `pick-${index}`,
      age: 18,
      rookieSeason: true,
      draftRound: 6,
      p: Object.fromEntries(
        Object.entries(player.p).map(([key, value]) => [
          key,
          typeof value === 'number' ? 20 : value,
        ]),
      ) as Player['p'],
      pot: {},
    });
    const picks = [
      ...teams.tigers.pitchers.slice(0, 3).map((player, index) => draftee(player, index)),
      ...teams.tigers.fielders.slice(0, 3).map((player, index) => draftee(player, index + 3)),
    ];
    teams.tigers = {
      ...teams.tigers,
      pitchers: [...teams.tigers.pitchers.map(prime), ...picks.filter((player) => player.isP)],
      fielders: [...teams.tigers.fielders.map(prime), ...picks.filter((player) => !player.isP)],
    };
    const finalized = finalizeCpuRosters(teams, { excludedTeam: 'giants' });
    const tigers = finalized.teams.tigers;
    assert.equal(tigers.pitchers.length, 28);
    assert.equal(tigers.fielders.length, 35);
    const remaining = new Set(rosterIds(tigers));
    assert.ok(
      picks.every((pick) => remaining.has(pick.id)),
      'a pick is not released before he has played a season',
    );
    assert.equal(finalized.exits.filter((exit) => exit.teamKey === 'tigers').length, 6);
  } finally {
    resetRandom();
  }
});

test('a club short of relievers moves its weakest surplus starters to the bullpen', () => {
  configureRandom(mulberry32(20261202), () => 1_700_000_000_000);
  try {
    const teams = initTeams();
    const asRole = (
      player: Player,
      role: Player['role'],
      rating: number,
      index: number,
    ): Player => ({
      ...player,
      id: `${role}-${index}`,
      role,
      age: 29,
      p: { ...player.p, vel: rating, ctrl: rating, stam: rating, nobi: rating },
    });
    const base = teams.carp.pitchers[0]!;
    // Twenty starters and eight relievers: nobody has to go, but the bullpen is too thin.
    const starters = Array.from({ length: 20 }, (_, index) =>
      asRole(base, '先発', 40 + index, index),
    );
    const relievers = Array.from({ length: 8 }, (_, index) => asRole(base, 'リリーフ', 70, index));
    teams.carp = { ...teams.carp, pitchers: [...starters, ...relievers] };
    const finalized = finalizeCpuRosters(teams, { excludedTeam: 'giants' });
    const carp = finalized.teams.carp;
    assert.equal(carp.pitchers.length, 28, 'nobody joins or leaves');
    assert.equal(finalized.exits.filter((exit) => exit.teamKey === 'carp').length, 0);
    const bullpen = carp.pitchers.filter((player) => player.role !== '先発');
    assert.equal(bullpen.length, 11);
    // The three weakest starters (rated 40-42) are the ones moved.
    assert.deepEqual(
      bullpen
        .filter((player) => player.id.startsWith('先発'))
        .map((player) => player.id)
        .sort(),
      ['先発-0', '先発-1', '先発-2'],
    );
    // The user's club decides its own staff.
    assert.deepEqual(finalized.teams.giants.pitchers, teams.giants.pitchers);
  } finally {
    resetRandom();
  }
});

test('CPU market bidding never signs players for the excluded user team', () => {
  configureRandom(mulberry32(20260729), () => 1_700_000_000_000);
  try {
    const teams = initTeams();
    const userTeam: TeamKey = 'tigers';
    const originalUserIds = rosterIds(teams[userTeam]);
    const market = genFreeAgentMarket();
    const result = cpuAutoSignMarketRounds(teams, market, 'fa', 4, userTeam);

    assert.deepEqual(rosterIds(result.teams[userTeam]), originalUserIds);
    assert.ok(result.remaining.length < market.length);
  } finally {
    resetRandom();
  }
});

test('shared automated offseason keeps stable rosters through generational turnover', () => {
  configureRandom(mulberry32(20260730), () => 1_700_000_000_000);
  try {
    let teams = initTeams();
    const originalPlayerIds = new Set(Object.values(teams).flatMap(rosterIds));
    let sawMandatoryRetirement = false;
    let sawForeignSigning = false;
    let sawFreeAgentSigning = false;
    let sawForeignRenewal = false;
    let sawForeignRelease = false;

    for (let season = 0; season < 25; season += 1) {
      const result = runAutomatedOffseason(teams, { year: 2026 + season });
      teams = result.teams;
      assert.equal(result.draftPicks.length, 12 * 6);
      sawMandatoryRetirement ||= result.exits.some(
        (player) => player.reason === 'mandatoryRetirement',
      );
      sawForeignSigning ||= result.foreignSignings > 0;
      sawFreeAgentSigning ||= result.freeAgentSignings > 0;
      sawForeignRenewal ||= result.foreignRenewals > 0;
      sawForeignRelease ||= result.foreignReleases > 0;

      for (const team of Object.values(teams)) {
        assert.equal(team.pitchers.length, 28);
        assert.equal(team.fielders.length, 35);
        assert.ok(
          [...team.pitchers, ...team.fielders].every((player) => player.age < 42),
          'players at the mandatory retirement age must leave the active roster',
        );
        assert.ok(countForeignPlayers(team) <= 5);
      }
    }

    const finalPlayers = Object.values(teams).flatMap((team) => [
      ...team.pitchers,
      ...team.fielders,
    ]);
    assert.ok(finalPlayers.some((player) => !originalPlayerIds.has(player.id)));
    assert.ok(sawMandatoryRetirement);
    assert.ok(sawForeignSigning);
    assert.ok(sawFreeAgentSigning);
    assert.ok(sawForeignRenewal);
    assert.ok(sawForeignRelease);
  } finally {
    resetRandom();
  }
});
