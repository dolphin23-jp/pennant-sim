// Small engine fixes from the playtest review: holds in a drawn game, a coach's 本格派 cut
// read in km/h, awakening notes and growth logs in the same terms as the rest of the game,
// uniform shuffles, and per-save seeds for the draws that used to run in lockstep.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PARAM_LABELS,
  applyMidSeasonDevelopment,
  applyPlayingTimeBreakthroughs,
  buildCoachAppointment,
  configureRandom,
  cpuAutoUpgradeFacilities,
  initAllClubFacilities,
  initTeams,
  kmhToVelocity,
  resetRandom,
  seededRandom,
  shuffled,
  simulateGame,
} from '../src/engine';
import type { AccumulatedStats, Player, TeamKey, Teams } from '../src/engine';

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

function seededTeams(seed: number): Teams {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return initTeams();
  } finally {
    resetRandom();
  }
}

test('a drawn game still credits holds to relievers who kept it level', () => {
  configureRandom(mulberry32(9101), () => Date.UTC(2026, 0, 1));
  let ties = 0;
  let tiesWithHolds = 0;
  try {
    const teams = initTeams();
    const keys = Object.keys(teams) as TeamKey[];
    for (let index = 0; index < 1600 && ties < 12; index += 1) {
      const home = keys[index % keys.length]!;
      const away = keys[(index + 1 + Math.floor(index / keys.length)) % keys.length]!;
      if (home === away) continue;
      const state = simulateGame(home, away, teams, null, null, index % 6, (index + 3) % 6);
      if (state.score.home !== state.score.away) continue;
      ties += 1;
      assert.equal(state.winnerPitcherId, null);
      assert.equal(state.savePitcherId, null);
      if ((state.holdPitcherIds ?? []).length > 0) tiesWithHolds += 1;
    }
  } finally {
    resetRandom();
  }
  assert.ok(ties >= 3, `expected a few draws, got ${ties}`);
  assert.ok(tiesWithHolds > 0, `${tiesWithHolds} of ${ties} draws credited a hold`);
});

test('a pitching coach reads as 本格派 from a 150km/h arm, not a rating of 150', () => {
  const teams = seededTeams(9102);
  const base = Object.values(teams)
    .flatMap((team) => team.pitchers)
    .find((pitcher) => pitcher.p.ctrl !== undefined && pitcher.p.ctrl < 60)!;
  const power: Player = {
    ...base,
    p: { ...base.p, vel: kmhToVelocity(152), ctrl: 50, nobi: 50 },
  };
  const soft: Player = { ...base, p: { ...base.p, vel: kmhToVelocity(138), ctrl: 50, nobi: 50 } };
  assert.equal(
    buildCoachAppointment(power, 'pitching', 2030).specialtyLabel,
    '本格派球威・出力指導',
  );
  assert.notEqual(
    buildCoachAppointment(soft, 'pitching', 2030).specialtyLabel,
    '本格派球威・出力指導',
  );
});

test('an awakening logs the player age and names contact the way the rest of the game does', () => {
  assert.equal(PARAM_LABELS.cf, 'ミート直');
  assert.equal(PARAM_LABELS.cb, 'ミート変');
  const teams = seededTeams(9103);
  // Give everyone real reps so the young players are all eligible.
  const stats: AccumulatedStats = {};
  for (const team of Object.values(teams)) {
    for (const pitcher of team.pitchers)
      stats[pitcher.id] = { type: 'pit', ip3: 120, g: 20 } as AccumulatedStats[string];
    for (const fielder of team.fielders)
      stats[fielder.id] = { type: 'bat', pa: 200 } as AccumulatedStats[string];
  }
  let found = 0;
  for (let year = 2026; year < 2034 && found < 6; year += 1) {
    const { teams: after, breakthroughs } = applyPlayingTimeBreakthroughs(teams, stats, year);
    for (const event of breakthroughs) {
      found += 1;
      assert.doesNotMatch(event.summary, /対右|対左/);
      const player = [...after[event.teamKey].pitchers, ...after[event.teamKey].fielders].find(
        (entry) => entry.id === event.playerId,
      )!;
      const entry = player.growthLog!.at(-1)!;
      assert.equal(entry.year, player.age, 'a growth log entry is keyed by age');
    }
  }
  assert.ok(found > 0, 'expected at least one breakthrough over eight seasons');
});

test('shuffled is uniform where sort(() => rng() - 0.5) is not', () => {
  const rng = seededRandom(9104);
  const items = Array.from({ length: 10 }, (_, index) => index);
  const firstSlot = new Array<number>(10).fill(0);
  const runs = 20_000;
  for (let run = 0; run < runs; run += 1) firstSlot[shuffled(items, rng)[0]!] += 1;
  for (const count of firstSlot) assert.ok(Math.abs(count / runs - 0.1) < 0.012, `${count}`);
  // And the input is left alone.
  assert.deepEqual(items, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('CPU facility investment and midseason shifts differ from one save to the next', () => {
  const teams = seededTeams(9105);
  const rich: Teams = Object.fromEntries(
    Object.entries(teams).map(([key, team]) => [
      key,
      { ...team, finance: { ...(team.finance ?? {}), reserve: 50_000 } },
    ]),
  ) as Teams;
  const facilities = initAllClubFacilities(rich);
  const upgrades = (worldId: string): string =>
    JSON.stringify(
      cpuAutoUpgradeFacilities(rich, facilities, 'giants', 2027, worldId).facilitiesMap,
    );
  const worlds = new Set(['world-a', 'world-b', 'world-c', 'world-d'].map(upgrades));
  assert.ok(worlds.size > 1, 'every save upgraded the same departments');
  assert.equal(upgrades('world-a'), upgrades('world-a'));

  const stats: AccumulatedStats = {};
  for (const team of Object.values(teams))
    for (const fielder of team.fielders)
      stats[fielder.id] = { type: 'bat', pa: 300 } as AccumulatedStats[string];
  const shifts = (worldId: string): string =>
    applyMidSeasonDevelopment(teams, stats, 2027, 'august', worldId)
      .shifts.map((shift) => `${shift.playerId}:${shift.deltaOvr}`)
      .join(',');
  assert.notEqual(shifts('world-a'), shifts('world-b'));
});
