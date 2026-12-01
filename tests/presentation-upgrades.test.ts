import assert from 'node:assert/strict';
import test from 'node:test';

import { sound } from '../src/audio/sound.ts';
import {
  configureRandom,
  generateDraftProspects,
  resetRandom,
  type AchievementEvent,
  type DraftPick,
  type Player,
  type TeamKey,
} from '../src/engine/index.ts';
import { firstRoundBids, userLotteryOutcome } from '../src/state/draftBoard.ts';
import { isHeadlineAchievement } from '../src/state/milestoneSpotlight.ts';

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

function makeProspects(seed: number): Player[] {
  configureRandom(mulberry32(seed), () => 1_700_000_000_000);
  try {
    return generateDraftProspects();
  } finally {
    resetRandom();
  }
}

const pickOf = (player: Player, teamKey: TeamKey, round: number): DraftPick => ({
  ...player,
  teamKey,
  round,
});

test('userLotteryOutcome includes structured prospect, bidder, and winner metadata for DraftLotteryModal', () => {
  const [star, solo] = makeProspects(301);
  const contested = userLotteryOutcome(
    firstRoundBids(
      {
        picks: [pickOf(star!, 'tigers', 1)],
        bids: { [star!.id]: ['giants', 'tigers', 'hawks'] },
      },
      1,
    ),
    'giants',
    1,
  );
  assert.ok(contested);
  assert.equal(contested.contested, true);
  assert.equal(contested.won, false);
  assert.equal(contested.prospectId, star!.id);
  assert.equal(contested.prospectName, star!.name);
  assert.deepEqual(contested.bidders, ['giants', 'tigers', 'hawks']);
  assert.equal(contested.winner, 'tigers');
  assert.equal(contested.playerTeam, 'giants');

  const uncontested = userLotteryOutcome(
    firstRoundBids({ picks: [pickOf(solo!, 'giants', 1)], bids: {} }, 1),
    'giants',
    1,
  );
  assert.ok(uncontested);
  assert.equal(uncontested.contested, false);
  assert.equal(uncontested.won, true);
  assert.deepEqual(uncontested.bidders, ['giants']);
  assert.equal(uncontested.winner, 'giants');
});

test('isHeadlineAchievement selects marquee career milestones, records, and single-game feats', () => {
  const base: AchievementEvent = {
    id: 'ach-1',
    kind: 'milestone',
    playerId: 'p1',
    playerName: '山田 太郎',
    teamKey: 'giants',
    metricLabel: '通算安打',
    value: 1000,
    year: 2026,
    date: '2026-08-12',
  };
  assert.equal(isHeadlineAchievement(base), false, '1000 hits stays a quiet notice');
  assert.equal(
    isHeadlineAchievement({ ...base, value: 2000 }),
    true,
    '2000 hits opens the commemorative plaque',
  );
  assert.equal(
    isHeadlineAchievement({ ...base, metricLabel: '通算勝利', value: 200 }),
    true,
    '200 wins opens the commemorative plaque',
  );
  assert.equal(
    isHeadlineAchievement({ ...base, metricLabel: '通算本塁打', value: 150 }),
    false,
    '150 HR stays a quiet notice',
  );
  assert.equal(
    isHeadlineAchievement({ ...base, kind: 'seasonRecord', metricLabel: '本塁打', value: 61 }),
    true,
    'season record opens the plaque',
  );
  assert.equal(
    isHeadlineAchievement({
      ...base,
      kind: 'feat',
      metricLabel: 'ノーヒットノーラン',
      value: 1,
      feat: {
        type: 'noHitter',
        gameId: 'g1',
        opponentKey: 'tigers',
        postseason: false,
        occurrence: 1,
        playerCount: 1,
      },
    }),
    true,
    'game feats open the plaque',
  );
});

test('new presentation sound cues are safe no-ops in headless Node without AudioContext', () => {
  sound.configure(true, 0.5);
  for (const cue of ['drumroll', 'paper', 'stamp', 'shutter'] as const) {
    assert.doesNotThrow(() => sound.play(cue));
  }
  sound.configure(false, 0.5);
});
