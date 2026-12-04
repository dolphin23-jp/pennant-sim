// 打診 and 金銭トレード: a GM answers a proposal only when asked, a few times a day per club,
// and the user's club can add cash from its reserve, which the partner values by its plan.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  financeOf,
  initTeams,
  resetRandom,
  withTeamContractDefaults,
  type Player,
  type TeamKey,
  type Teams,
} from '../src/engine';
import type { NarrativeEvent } from '../src/narrative/types';
import { applyTrade } from '../src/state/offseason';
import {
  evaluateUserTradeProposal,
  inquiriesUsed,
  protectedPartnerPlayerIds,
  recordInquiry,
  TRADE_CASH,
  tradeCashSteps,
  wasAsked,
  winterInquiryDay,
  type UserTradeEvaluation,
} from '../src/state/tradeProposal';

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

const USER: TeamKey = 'giants';

const teams: Teams = (() => {
  configureRandom(mulberry32(20261204), () => 1_700_000_000_000);
  try {
    const base = withTeamContractDefaults(initTeams());
    return {
      ...base,
      [USER]: { ...base[USER], finance: { ...financeOf(base[USER]), reserve: 50_000 } },
    };
  } finally {
    resetRandom();
  }
})();

const roster = (key: TeamKey): Player[] => [...teams[key].pitchers, ...teams[key].fielders];

/** One-for-one proposals the rules allow, across every partner. */
function openProposals(): Array<{ partner: TeamKey; give: Player; take: Player }> {
  const found: Array<{ partner: TeamKey; give: Player; take: Player }> = [];
  const mine = roster(USER).slice(0, 14);
  for (const partner of Object.keys(teams) as TeamKey[]) {
    if (partner === USER) continue;
    const shielded = protectedPartnerPlayerIds(teams[partner]);
    const theirs = roster(partner)
      .filter((player) => !shielded.has(player.id))
      .slice(0, 8);
    for (const give of mine)
      for (const take of theirs) {
        const evaluation = evaluateUserTradeProposal({
          teams,
          playerTeam: USER,
          partnerTeam: partner,
          userGive: [give],
          partnerGive: [take],
        });
        if (evaluation && !evaluation.hardBlocked) found.push({ partner, give, take });
      }
  }
  return found;
}

const proposals = openProposals();

test('calls are counted per club and day, and a new day starts over', () => {
  const day = '2026-05-01';
  let log = recordInquiry(undefined, day, 'tigers', 'offer-a');
  log = recordInquiry(log, day, 'tigers', 'offer-b');
  log = recordInquiry(log, day, 'carp', 'offer-c');
  assert.equal(inquiriesUsed(log, day, 'tigers'), 2);
  assert.equal(inquiriesUsed(log, day, 'carp'), 1);
  assert.equal(inquiriesUsed(log, day, 'hawks'), 0);
  assert.ok(wasAsked(log, day, 'offer-b'));
  assert.ok(!wasAsked(log, day, 'offer-z'));
  // The next day: nothing used, nothing asked.
  assert.equal(inquiriesUsed(log, '2026-05-02', 'tigers'), 0);
  assert.ok(!wasAsked(log, '2026-05-02', 'offer-a'));
  const next = recordInquiry(log, '2026-05-02', 'tigers', 'offer-d');
  assert.deepEqual(next.counts, { tigers: 1 });
  assert.deepEqual(next.asked, ['offer-d']);
  assert.equal(winterInquiryDay(2026), '2026-off');
});

test('the GM speaks of the gap in words, never in numbers', () => {
  assert.ok(proposals.length > 20);
  for (const { partner, give, take } of proposals.slice(0, 120)) {
    const evaluation = evaluateUserTradeProposal({
      teams,
      playerTeam: USER,
      partnerTeam: partner,
      userGive: [give],
      partnerGive: [take],
    })!;
    for (const reason of evaluation.reasons) assert.ok(!/\d+%/.test(reason), reason);
  }
});

test('cash makes a proposal better for the partner, by its plan, and can close a deal', () => {
  let flipped = 0;
  for (const { partner, give, take } of proposals) {
    const at = (cash: number): UserTradeEvaluation =>
      evaluateUserTradeProposal({
        teams,
        playerTeam: USER,
        partnerTeam: partner,
        userGive: [give],
        partnerGive: [take],
        cash,
      })!;
    const none = at(0);
    const most = at(30_000);
    assert.ok(most.partnerGain > none.partnerGain);
    // Never worse for more money, unless paying it breaks the user's own budget.
    if (most.hardBlocked)
      assert.ok(
        most.reasons.some((reason) => reason.includes('予算余力')),
        most.reasons.join(),
      );
    else if (none.accepted) assert.ok(most.accepted);
    if (!none.accepted && most.accepted) flipped += 1;
    assert.equal(most.offer.cash, -30_000);
    assert.ok(most.offer.id.endsWith(':cash30000'));
  }
  assert.ok(flipped > 0, 'some deal is closed by adding cash');
});

test('cash cannot stand in for the players asked for', () => {
  // Even the most cash makes up at most a share of the value asked for: a lopsided ask stays
  // lopsided.
  assert.ok(TRADE_CASH.maximumShare < 0.94);
  for (const { partner, give, take } of proposals.slice(0, 60)) {
    const rich: UserTradeEvaluation = evaluateUserTradeProposal({
      teams,
      playerTeam: USER,
      partnerTeam: partner,
      userGive: [give],
      partnerGive: [take],
      cash: 30_000,
    })!;
    if (rich.reasons.some((reason) => reason.includes('大きく不足')))
      assert.equal(rich.accepted, false);
  }
});

test('the club cannot offer cash it does not hold', () => {
  const poor: Teams = {
    ...teams,
    [USER]: { ...teams[USER], finance: { ...financeOf(teams[USER]), reserve: 4_000 } },
  };
  assert.deepEqual(tradeCashSteps(poor[USER]), [0, 1000, 3000]);
  const [{ partner, give, take }] = proposals;
  const evaluation = evaluateUserTradeProposal({
    teams: poor,
    playerTeam: USER,
    partnerTeam: partner!,
    userGive: [give!],
    partnerGive: [take!],
    cash: 5_000,
  })!;
  assert.ok(evaluation.hardBlocked);
  assert.ok(evaluation.reasons.some((reason) => reason.includes('手元資金')));
});

test('a cash trade moves the money between the reserves, and is written down once', () => {
  const [{ partner, give, take }] = proposals;
  const evaluation = evaluateUserTradeProposal({
    teams,
    playerTeam: USER,
    partnerTeam: partner!,
    userGive: [give!],
    partnerGive: [take!],
    cash: 10_000,
  })!;
  const events: NarrativeEvent[] = [];
  const before = financeOf(teams[partner!]).reserve ?? 0;
  const after = applyTrade(teams, USER, evaluation.offer, {
    year: 2026,
    date: '2026-05-01',
    emit: (event) => events.push(event),
  });
  assert.notEqual(after, teams);
  assert.equal(financeOf(after[USER]).reserve, 40_000);
  assert.equal(financeOf(after[partner!]).reserve, before + 10_000);
  assert.equal(events.length, 1);
  const [event] = events;
  assert.ok(event?.type === 'transaction' && event.cashAmountManYen === 10_000);
  // Spent since: the offer is void.
  const spent: Teams = {
    ...teams,
    [USER]: { ...teams[USER], finance: { ...financeOf(teams[USER]), reserve: 5_000 } },
  };
  assert.equal(applyTrade(spent, USER, evaluation.offer), spent);
});
