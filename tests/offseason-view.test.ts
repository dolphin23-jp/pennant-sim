import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calcOVR,
  configureRandom,
  initTeams,
  random,
  resetRandom,
  signFreeAgent,
  startPositionConversion,
  teamPayroll,
  teamStrength,
  withTeamContractDefaults,
  type Player,
  type TeamKey,
  type Teams,
} from '../src/engine';
import type { TradeOffer } from '../src/state/offseason';
import {
  contractStatus,
  departedPlayers,
  filterByPosition,
  playerOverall,
  previewSigning,
  replacePlayerInList,
  replacePlayerInTeams,
  retirementCandidates,
  rosterAfterTrade,
  signedManYen,
  signedNumber,
  sortMarket,
  tradeSummary,
} from '../src/state/offseasonView';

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

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => 1_700_000_000_000);
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const roster = (teams: Teams, teamKey: TeamKey) => [
  ...teams[teamKey].pitchers,
  ...teams[teamKey].fielders,
];

/** The carp's best fielder declared as an FA of the given rank, off the carp roster. */
function declaredStar(teams: Teams, rank: 'A' | 'B' | 'C'): { teams: Teams; star: Player } {
  const best = [...teams.carp.fielders].sort((a, b) => playerOverall(b) - playerOverall(a))[0]!;
  const star: Player = {
    ...best,
    tk: 'FA',
    faFrom: 'carp',
    faRank: rank,
    ask: 15000,
    askYears: 3,
    serviceYears: 9,
  };
  return {
    star,
    teams: {
      ...teams,
      carp: { ...teams.carp, fielders: teams.carp.fielders.filter((p) => p.id !== best.id) },
    },
  };
}

test('the signing preview names the 人的補償 player and the payroll the signing leaves', () =>
  withSeed(11, () => {
    const { teams, star } = declaredStar(withTeamContractDefaults(initTeams()), 'A');
    const preview = previewSigning(teams, 'giants', star);
    assert.equal(preview.compensationDue, true);
    assert.ok(preview.compensation, 'an unprotected player qualifies');
    assert.equal(preview.compensation.toTeam, 'carp');

    const signed = signFreeAgent(teams, 'giants', star);
    const lost = departedPlayers(teams.giants, signed.giants);
    assert.deepEqual(
      lost.map((player) => player.id),
      [preview.compensation.player.id],
      'the preview names the very player the signing takes',
    );
    assert.ok(roster(signed, 'carp').some((p) => p.id === preview.compensation!.player.id));
    assert.equal(preview.payroll, teamPayroll(signed.giants));
    assert.equal(
      preview.payroll,
      teamPayroll(teams.giants) + 15000 - (preview.compensation.player.salary ?? 0),
    );
  }));

test('the preview draws nothing from the game RNG', () =>
  withSeed(12, () => {
    const { teams, star } = declaredStar(withTeamContractDefaults(initTeams()), 'B');
    const reference = mulberry32(99);
    const expected = [reference(), reference()];
    configureRandom(mulberry32(99), () => 1_700_000_000_000);
    previewSigning(teams, 'giants', star);
    assert.deepEqual([random(), random()], expected);
  }));

test('C rank, a re-signing and a free agent from nowhere owe no compensation', () =>
  withSeed(13, () => {
    const base = withTeamContractDefaults(initTeams());
    const { teams, star } = declaredStar(base, 'C');
    const cRank = previewSigning(teams, 'giants', star);
    assert.equal(cRank.compensationDue, false);
    assert.equal(cRank.compensation, null);
    assert.equal(cRank.payroll, teamPayroll(teams.giants) + 15000);

    const own = previewSigning(teams, 'carp', { ...star, faRank: 'A' });
    assert.equal(own.compensationDue, false);
    assert.equal(own.compensation, null);

    const journeyman = previewSigning(teams, 'giants', {
      ...star,
      faFrom: undefined,
      faRank: undefined,
    });
    assert.equal(journeyman.compensation, null);
  }));

test('a player edited in the offseason replaces his copy wherever he is', () =>
  withSeed(14, () => {
    const teams = initTeams();
    const fielder = teams.giants.fielders[0]!;
    const target = fielder.pos === '一塁手' ? '左翼手' : '一塁手';
    const converted = startPositionConversion(fielder, target);
    const next = replacePlayerInTeams(teams, converted);
    assert.notEqual(next, teams);
    assert.equal(next.giants.fielders[0]!.conversionTarget?.pos, target);
    assert.equal(next.tigers, teams.tigers, 'other clubs keep their objects');
    assert.equal(next.giants.pitchers, teams.giants.pitchers);

    const stranger = { ...fielder, id: 'nobody' };
    assert.equal(replacePlayerInTeams(teams, stranger), teams, 'unknown players change nothing');
    const market = [fielder, teams.carp.fielders[0]!];
    assert.equal(replacePlayerInList(market, stranger), market);
    assert.equal(replacePlayerInList(market, converted)[0], converted);
  }));

test('market lists sort by OVR, salary or age and filter by position group', () =>
  withSeed(15, () => {
    const players = [...initTeams().giants.pitchers.slice(0, 3), ...initTeams().giants.fielders]
      .slice(0, 12)
      .map((player, index) => ({ ...player, ask: 1000 * ((index * 7) % 12) + 500 }));
    const byOvr = sortMarket(players, 'ovr').map(playerOverall);
    assert.deepEqual(
      byOvr,
      [...byOvr].sort((a, b) => b - a),
    );
    const bySalary = sortMarket(players, 'salary').map((player) => player.ask ?? 0);
    assert.deepEqual(
      bySalary,
      [...bySalary].sort((a, b) => b - a),
    );
    const byAge = sortMarket(players, 'age').map((player) => player.age);
    assert.deepEqual(
      byAge,
      [...byAge].sort((a, b) => a - b),
    );

    assert.ok(filterByPosition(players, 'pitcher').every((player) => player.isP));
    assert.ok(filterByPosition(players, 'catcher').every((player) => player.pos === '捕手'));
    assert.ok(
      filterByPosition(players, 'outfield').every((player) =>
        ['左翼手', '中堅手', '右翼手'].includes(player.pos ?? ''),
      ),
    );
    const groups = (['pitcher', 'catcher', 'infield', 'outfield'] as const).map(
      (group) => filterByPosition(players, group).length,
    );
    assert.equal(
      groups.reduce((a, b) => a + b, 0),
      players.length,
    );
  }));

test('the trade summary measures strength, payroll and age the way the club sees them', () =>
  withSeed(16, () => {
    const teams = withTeamContractDefaults(initTeams());
    const outgoing = teams.giants.fielders.slice(-2);
    const incoming = [teams.tigers.fielders[0]!];
    const offer: TradeOffer = {
      id: 'test',
      fromTeam: 'tigers',
      give: incoming,
      receive: outgoing,
      cash: 0,
      summary: '',
    };
    const after = rosterAfterTrade(teams.giants, offer);
    assert.equal(after.fielders.length, teams.giants.fielders.length - 1);
    assert.ok(after.fielders.some((player) => player.id === incoming[0]!.id));
    assert.ok(!after.fielders.some((player) => outgoing.some((out) => out.id === player.id)));

    const summary = tradeSummary(teams.giants, offer);
    assert.equal(summary.strength, teamStrength(after) - teamStrength(teams.giants));
    assert.equal(
      summary.salary,
      (incoming[0]!.salary ?? 0) - outgoing.reduce((total, p) => total + (p.salary ?? 0), 0),
    );
    const ageGap = incoming[0]!.age - (outgoing[0]!.age + outgoing[1]!.age) / 2;
    assert.equal(summary.age, Math.round(ageGap * 10) / 10);
  }));

test('signed figures and contract notes read naturally', () => {
  assert.equal(signedNumber(3), '+3');
  assert.equal(signedNumber(-2), '−2');
  assert.equal(signedNumber(0), '±0');
  assert.equal(signedNumber(-0.04, 1), '±0');
  assert.equal(signedNumber(3.46, 1), '+3.5');
  assert.equal(signedManYen(-8000), '−8,000万円');
  assert.equal(signedManYen(12000), '+1億2000万円');
  assert.equal(signedManYen(0), '±0');
  const player = initTeams().giants.fielders[0]!;
  assert.equal(contractStatus({ ...player, contractYears: 2 }), '残り2年');
  assert.equal(contractStatus({ ...player, contractYears: 0 }), '今オフ更改');
});

test('retirement candidates are veterans of 35 and over, the furthest in decline first', () =>
  withSeed(17, () => {
    const team = initTeams().giants;
    const aged = {
      ...team,
      fielders: team.fielders.map((player, index) => ({ ...player, age: 30 + (index % 12) })),
      pitchers: team.pitchers.map((player, index) => ({ ...player, age: 33 + (index % 9) })),
    };
    const candidates = retirementCandidates(aged);
    assert.ok(candidates.length <= 10);
    assert.ok(candidates.every((player) => player.age >= 35));
    const decline = candidates.map((player) => calcOVR(player, player.pos) - player.age);
    assert.deepEqual(
      decline,
      [...decline].sort((a, b) => a - b),
    );
    const eligible = [...aged.pitchers, ...aged.fielders].filter((player) => player.age >= 35);
    assert.equal(candidates.length, Math.min(10, eligible.length));
  }));
