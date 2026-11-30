import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  cpuDraftPick,
  generateDraftProspects,
  initTeams,
  resetRandom,
  type Player,
  type Team,
} from '../src/engine';
import { potentialOverall } from '../src/state/draftBoard';
import {
  AUTO_DRAFT_BALANCE,
  autoDraftScore,
  draftNeed,
  userAutoDraftPick,
} from '../src/state/draftPick';
import { playerOverall } from '../src/state/offseasonView';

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

const blend = (player: Player) =>
  AUTO_DRAFT_BALANCE.overallWeight * playerOverall(player) +
  (1 - AUTO_DRAFT_BALANCE.overallWeight) * potentialOverall(player);

/** The user's club after a winter without pre-draft cuts: one pitcher short of 28, a full
 * 35 fielders, every position covered. cpuDraftPick would look at pitchers only. */
function uncutClub(seed: number): Team {
  const team = withSeed(seed, () => initTeams()).tigers;
  return { ...team, pitchers: team.pitchers.slice(0, 27), fielders: team.fielders.slice(0, 35) };
}

test("the user's auto-pick takes the best blend of 総合 and 潜在, whatever the roster counts", () => {
  for (let seed = 1; seed <= 10; seed += 1) {
    const prospects = withSeed(100 + seed, () => generateDraftProspects());
    const team = uncutClub(seed);
    const pick = userAutoDraftPick(team, prospects)!;
    const best = Math.max(...prospects.map((prospect) => autoDraftScore(team, prospect)));
    assert.equal(autoDraftScore(team, pick), best);
    assert.equal(
      pick,
      prospects.find((prospect) => autoDraftScore(team, prospect) === best),
    );
    // Not a raw project: a first pick from the whole class is ready enough to play soon.
    assert.ok(playerOverall(pick) >= 40, `seed ${seed}: 総合 ${playerOverall(pick)}`);
    // The CPU rule, steered by the one-pitcher shortfall, looks at pitchers only.
    const cpu = cpuDraftPick(team, prospects)!;
    assert.ok(cpu.isP);
    assert.ok(blend(pick) + AUTO_DRAFT_BALANCE.needBonus >= blend(cpu));
  }
});

test('a thin position is a lean toward a prospect, not an override of a better one', () => {
  const prospects = withSeed(7, () => generateDraftProspects()).filter((player) => !player.isP);
  const base = withSeed(7, () => initTeams()).tigers;
  let leaned = false;
  let held = false;
  for (const first of prospects) {
    for (const second of prospects) {
      if (first.pos === second.pos || blend(first) <= blend(second)) continue;
      const gap = blend(first) - blend(second);
      // Every fielder plays first's position, so second's is the thin one.
      const team: Team = {
        ...base,
        fielders: base.fielders.map((player) => ({
          ...player,
          pos: first.pos,
          positions: [{ pos: first.pos!, apt: 100 }],
        })),
      };
      assert.ok(draftNeed(team, second) && !draftNeed(team, first));
      const pick = userAutoDraftPick(team, [first, second]);
      if (gap > AUTO_DRAFT_BALANCE.needBonus + 0.01) {
        assert.equal(pick, first, 'a clearly better prospect wins over the thin spot');
        held = true;
      } else if (gap < AUTO_DRAFT_BALANCE.needBonus - 0.01) {
        assert.equal(pick, second, 'the thin spot breaks a near tie');
        leaned = true;
      }
      if (leaned && held) return;
    }
  }
  assert.fail('the class had no pair to compare');
});

test('pitchers are thin below 26 on the roster or, for a starter, below six starters', () => {
  const team = withSeed(3, () => initTeams()).giants;
  const starter = team.pitchers.find((player) => player.role === '先発')!;
  const reliever = team.pitchers.find((player) => player.role !== '先発')!;
  const short = { ...team, pitchers: team.pitchers.slice(0, AUTO_DRAFT_BALANCE.thinPitchers - 1) };
  assert.ok(draftNeed(short, reliever));
  const fewStarters = {
    ...team,
    pitchers: [
      ...team.pitchers.filter((player) => player.role !== '先発'),
      ...team.pitchers.filter((player) => player.role === '先発').slice(0, 5),
      ...Array.from({ length: 6 }, (_, index) => ({ ...reliever, id: `extra-${index}` })),
    ],
  };
  assert.ok(fewStarters.pitchers.length >= AUTO_DRAFT_BALANCE.thinPitchers);
  assert.ok(draftNeed(fewStarters, starter));
  assert.ok(!draftNeed(fewStarters, reliever));
});
