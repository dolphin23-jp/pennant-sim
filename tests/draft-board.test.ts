import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  generateDraftProspects,
  resetRandom,
  type DraftPick,
  type Player,
  type TeamKey,
} from '../src/engine';
import {
  filterProspects,
  firstRoundBids,
  latestRound,
  potentialOverall,
  roundBoard,
  sortProspects,
  userLotteryOutcome,
} from '../src/state/draftBoard';
import { playerOverall, positionGroupOf } from '../src/state/offseasonView';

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

function prospects(seed: number): Player[] {
  configureRandom(mulberry32(seed), () => 1_700_000_000_000);
  try {
    return generateDraftProspects();
  } finally {
    resetRandom();
  }
}

const ORDER: TeamKey[] = [
  'swallows',
  'buffaloes',
  'dragons',
  'lions',
  'baystars',
  'fighters',
  'carp',
  'hawks',
  'giants',
  'marines',
  'tigers',
  'eagles',
];

const pickOf = (player: Player, teamKey: TeamKey, round: number): DraftPick => ({
  ...player,
  teamKey,
  round,
});

test('potential is the OVR with every ability at its ceiling', () => {
  const pool = prospects(21);
  for (const player of pool) assert.ok(potentialOverall(player) >= playerOverall(player));
  const settled = { ...pool[0]!, pot: {} };
  assert.equal(potentialOverall(settled), playerOverall(settled));
  assert.ok(
    pool.some((player) => potentialOverall(player) > playerOverall(player)),
    'young prospects have room to grow',
  );
});

test('the whole class sorts by 総合, 潜在 and 年齢 and filters by position and origin', () => {
  const pool = prospects(22);
  assert.equal(pool.length, 96);
  const overall = sortProspects(pool, 'overall').map(playerOverall);
  assert.deepEqual(
    overall,
    [...overall].sort((a, b) => b - a),
  );
  const potential = sortProspects(pool, 'potential').map(potentialOverall);
  assert.deepEqual(
    potential,
    [...potential].sort((a, b) => b - a),
  );
  const ages = sortProspects(pool, 'age').map((player) => player.age);
  assert.deepEqual(
    ages,
    [...ages].sort((a, b) => a - b),
  );

  const pitchers = filterProspects(pool, 'pitcher', 'all');
  assert.ok(pitchers.length > 0 && pitchers.every((player) => player.isP));
  const highSchool = filterProspects(pool, 'all', '高卒');
  assert.ok(highSchool.length > 0 && highSchool.every((player) => player.draftOrigin === '高卒'));
  const infieldGrads = filterProspects(pool, 'infield', '大卒');
  assert.ok(
    infieldGrads.every(
      (player) => positionGroupOf(player) === 'infield' && player.draftOrigin === '大卒',
    ),
  );
  const total = (['高卒', '大卒', '社会人'] as const).reduce(
    (sum, origin) => sum + filterProspects(pool, 'all', origin).length,
    0,
  );
  assert.equal(total, pool.length, 'every prospect has an origin');
});

test('lottery messages cover wins, losses and single bids', () => {
  const pool = prospects(23);
  const [star, second, third] = pool;
  const wave1 = firstRoundBids(
    {
      picks: [pickOf(star!, 'lions', 1), pickOf(second!, 'giants', 1)],
      bids: {
        [star!.id]: ['giants', 'lions', 'hawks'],
        [second!.id]: ['giants'],
      },
    },
    1,
  );
  // The user's bid is listed with every bidder; a lone bid falls back to its winner.
  assert.deepEqual(wave1[0]!.bidders, ['giants', 'lions', 'hawks']);

  const lost = userLotteryOutcome(
    firstRoundBids(
      {
        picks: [pickOf(star!, 'lions', 1), pickOf(third!, 'carp', 1)],
        bids: { [star!.id]: ['giants', 'lions', 'hawks'], [third!.id]: ['carp', 'tigers'] },
      },
      1,
    ),
    'giants',
    1,
  );
  assert.ok(lost);
  assert.equal(lost.won, false);
  assert.equal(lost.contested, true);
  assert.equal(lost.headline, `1位指名の${star!.name}に3球団が競合！`);
  assert.equal(lost.detail, '抽選の結果、交渉権は西武に。外れ1位を選んでください。');
  assert.deepEqual(lost.others, [`${third!.name}（2球団）→ 広島`]);

  const won = userLotteryOutcome(
    firstRoundBids(
      { picks: [pickOf(second!, 'giants', 1)], bids: { [second!.id]: ['giants', 'tigers'] } },
      2,
    ),
    'giants',
    2,
  );
  assert.ok(won);
  assert.equal(won.won, true);
  assert.equal(won.headline, `外れ1位指名の${second!.name}に2球団が競合！`);
  assert.equal(won.detail, '抽選の結果、巨人が交渉権を獲得しました。');

  const single = userLotteryOutcome(
    firstRoundBids({ picks: [pickOf(second!, 'giants', 1)], bids: {} }, 1),
    'giants',
    1,
  );
  assert.ok(single);
  assert.equal(single.won, true);
  assert.equal(single.contested, false);
  assert.equal(single.headline, `1位指名の${second!.name}は単独指名`);
  assert.equal(userLotteryOutcome(wave1, 'tigers', 1), null, 'no bid, no message');
});

test('the board lists every club in pick order, with lotteries and clubs still to pick', () => {
  const pool = prospects(24);
  const bids = firstRoundBids(
    {
      picks: [pickOf(pool[0]!, 'lions', 1)],
      bids: { [pool[0]!.id]: ['giants', 'lions'] },
    },
    1,
  );
  const picks = [
    pickOf(pool[0]!, 'lions', 1),
    pickOf(pool[1]!, 'swallows', 2),
    pickOf(pool[2]!, 'buffaloes', 2),
  ];
  const first = roundBoard(1, picks, ORDER, bids);
  assert.deepEqual(
    first.map((entry) => entry.teamKey),
    ORDER,
  );
  const lions = first.find((entry) => entry.teamKey === 'lions')!;
  assert.equal(lions.pick?.id, pool[0]!.id);
  assert.deepEqual(lions.bid?.bidders, ['giants', 'lions']);
  const giants = first.find((entry) => entry.teamKey === 'giants')!;
  assert.equal(giants.pick, null);
  assert.equal(giants.lost?.prospectId, pool[0]!.id, 'the lottery it lost');
  assert.equal(first.find((entry) => entry.teamKey === 'tigers')!.lost, undefined);

  const second = roundBoard(2, picks, ORDER, bids);
  assert.deepEqual(
    second.map((entry) => entry.teamKey),
    ORDER,
  );
  assert.equal(second.filter((entry) => entry.pick).length, 2);
  // Odd rounds from the third on run in reverse.
  assert.deepEqual(
    roundBoard(3, picks, ORDER, bids).map((entry) => entry.teamKey),
    [...ORDER].reverse(),
  );
  assert.equal(latestRound(picks), 2);
  assert.equal(latestRound([]), 1);
});
