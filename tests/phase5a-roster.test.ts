import assert from 'node:assert/strict';
import test from 'node:test';

import { FOREIGN_PLAYER_BALANCE } from '../src/data';
import {
  applyHeavyPermanentLoss,
  assignActiveRoster,
  assignAllActiveRosters,
  configureRandom,
  createForeignPlayerProfile,
  effectiveOVR,
  initTeams,
  isForeignPlayer,
  lineupSlotScore,
  recommendedLineup,
  resetRandom,
  strategicBestLineup,
  strategyForTeam,
  swapActiveRoster,
  toggleActiveRoster,
  type LineupSlotKey,
  type Player,
  type Team,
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

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const foreignActive = (team: Team) => ({
  pitchers: team.pitchers.filter((p) => p.activeRoster !== false && isForeignPlayer(p)).length,
  fielders: team.fielders.filter((p) => p.activeRoster !== false && isForeignPlayer(p)).length,
});

const assertWithinForeignLimit = (team: Team) => {
  const { pitchers, fielders } = foreignActive(team);
  assert.ok(
    pitchers <= FOREIGN_PLAYER_BALANCE.activeSideLimit,
    `${team.key}: ${pitchers} pitchers`,
  );
  assert.ok(
    fielders <= FOREIGN_PLAYER_BALANCE.activeSideLimit,
    `${team.key}: ${fielders} fielders`,
  );
  assert.ok(pitchers + fielders <= FOREIGN_PLAYER_BALANCE.activeLimit, `${team.key}: total`);
};

/** Make the club's best players foreign: four pitchers and three fielders. */
function heavyForeignTeam(team: Team): Team {
  const strongest = (players: Player[], count: number) =>
    new Set(
      [...players]
        .sort((a, b) => effectiveOVR(b, b.pos) - effectiveOVR(a, a.pos))
        .slice(0, count)
        .map((p) => p.id),
    );
  const pitcherIds = strongest(team.pitchers, 4);
  const fielderIds = strongest(team.fielders, 3);
  const foreign = (player: Player): Player => ({
    ...player,
    foreignProfile: createForeignPlayerProfile(2025),
  });
  return {
    ...team,
    pitchers: team.pitchers.map((p) => (pitcherIds.has(p.id) ? foreign(p) : p)),
    fielders: team.fielders.map((p) => (fielderIds.has(p.id) ? foreign(p) : p)),
  };
}

test('every club opens with at most four foreign players on the 一軍, three of a side', () => {
  for (const seed of [1, 2, 3, 4])
    withSeed(seed, () => {
      for (const team of Object.values(assignAllActiveRosters(initTeams())))
        assertWithinForeignLimit(team);
    });
});

test('a club with seven strong foreign players registers four, not four pitchers', () =>
  withSeed(5, () => {
    const team = assignActiveRoster(heavyForeignTeam(initTeams().giants));
    const { pitchers, fielders } = foreignActive(team);
    assert.equal(pitchers + fielders, FOREIGN_PLAYER_BALANCE.activeLimit);
    assertWithinForeignLimit(team);
    const active = [...team.pitchers, ...team.fielders].filter((p) => p.activeRoster !== false);
    assert.equal(active.length, 31, 'the 一軍 is still full');
  }));

test('the user cannot call up a fifth foreign player, but can swap one for another', () =>
  withSeed(6, () => {
    let team = assignActiveRoster(heavyForeignTeam(initTeams().giants));
    // Make room so the only thing in the way is the foreign limit.
    const someone = team.fielders.find((p) => p.activeRoster !== false && !isForeignPlayer(p))!;
    const freed = toggleActiveRoster(team, someone.id, null);
    assert.ok('team' in freed);
    team = freed.team;
    const waiting = [...team.pitchers, ...team.fielders].find(
      (p) => p.activeRoster === false && isForeignPlayer(p),
    )!;
    const refused = toggleActiveRoster(team, waiting.id, null);
    assert.ok('block' in refused);
    assert.equal(refused.block.kind, 'foreign');

    const side = waiting.isP ? team.pitchers : team.fielders;
    const foreignIn = side.find((p) => p.activeRoster !== false && isForeignPlayer(p))!;
    const swapped = swapActiveRoster(team, waiting.id, foreignIn.id, null);
    assert.ok('team' in swapped, 'one foreign player for another');
    assertWithinForeignLimit(swapped.team);
  }));

test('a heavy injury takes a point or two off a rating above 99, not everything above it', () =>
  withSeed(7, () => {
    const batter = recommendedLineup(assignAllActiveRosters(initTeams()).giants)[0]!;
    const star: Player = {
      ...batter,
      p: { ...batter.p, cf: 115, cb: 112, pw: 118, dc: 105, sp: 110, df: 108, arm: 104 },
    };
    for (let trial = 0; trial < 20; trial += 1) {
      const { changes } = applyHeavyPermanentLoss(star);
      for (const change of changes) {
        assert.ok(
          change.after >= change.before - 2,
          `${change.param} ${change.before}→${change.after}`,
        );
        assert.ok(change.after < change.before);
      }
    }
  }));

test('no two starters of the AI lineup would do better with their positions swapped', () => {
  for (const seed of [8, 9, 10])
    withSeed(seed, () => {
      for (const team of Object.values(assignAllActiveRosters(initTeams()))) {
        const strategy = strategyForTeam(team);
        const { lineup } = strategicBestLineup(team, strategy);
        const slot = (p: Player): LineupSlotKey =>
          p._isDH ? 'DH' : ((p._assignedPos as LineupSlotKey | undefined) ?? 'DH');
        const plays = (p: Player, s: LineupSlotKey) =>
          s === 'DH' || p.pos === s || Boolean(p.positions?.some((entry) => entry.pos === s));
        const score = (p: Player, s: LineupSlotKey) => lineupSlotScore(p, s, strategy, true);
        for (let i = 0; i < lineup.length; i += 1)
          for (let j = i + 1; j < lineup.length; j += 1) {
            const a = lineup[i]!;
            const b = lineup[j]!;
            if (!plays(a, slot(b)) || !plays(b, slot(a))) continue;
            const now = score(a, slot(a)) + score(b, slot(b));
            const swapped = score(a, slot(b)) + score(b, slot(a));
            assert.ok(
              swapped <= now + 0.1,
              `${team.key}: ${a.name}(${slot(a)}) ⇄ ${b.name}(${slot(b)}) gains ${(swapped - now).toFixed(2)}`,
            );
          }
      }
    });
});
