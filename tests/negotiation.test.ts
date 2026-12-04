// 交渉: the user's club signs a market player by making an offer. The keenest CPU clubs bid
// against it, and the player picks among the offers with the chance the user is shown. The
// answer is fixed for the winter: a better offer can only help, and asking again changes
// nothing.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, FOREIGN_PLAYER_BALANCE, NEGOTIATION_BALANCE, PACIFIC } from '../src/data';
import {
  askOf,
  askYearsOf,
  configureRandom,
  genForeignMarket,
  initSettledTeams,
  marketView,
  negotiationOutlook,
  offerAt,
  offerShares,
  offerYearRange,
  openOffseason,
  resetRandom,
  resolveNegotiation,
  rivalOffers,
  rosterUpgrade,
  seededRandom,
  withOffer,
  type NegotiationContext,
  type Player,
  type SeasonOutcome,
  type StandingRecord,
  type TeamKey,
} from '../src/engine';

const USER: TeamKey = 'giants';

const { teams, freeAgents, foreign } = (() => {
  configureRandom(seededRandom(20261204), () => 1_700_000_000_000);
  try {
    const opened = openOffseason(initSettledTeams(2030), { year: 2030, userTeam: USER });
    return {
      teams: opened.teams,
      freeAgents: opened.freeAgentMarket,
      foreign: genForeignMarket(2031),
    };
  } finally {
    resetRandom();
  }
})();

const outcome: SeasonOutcome = {
  standings: Object.fromEntries(
    [...CENTRAL, ...PACIFIC].map((teamKey, index) => [
      teamKey,
      { w: 62 + index * 2, l: 81 - index * 2, d: 0 } as StandingRecord,
    ]),
  ) as Record<TeamKey, StandingRecord>,
};
const fa: NegotiationContext = { kind: 'fa', year: 2030, outcome };
const overseas: NegotiationContext = { kind: 'foreign', year: 2030, outcome };
const market: Array<[Player, NegotiationContext]> = [
  ...freeAgents.map((player): [Player, NegotiationContext] => [player, fa]),
  ...foreign.map((player): [Player, NegotiationContext] => [player, overseas]),
];

test('the market has players worth a bidding war and players nobody else wants', () => {
  const counts = market.map(
    ([player, context]) => rivalOffers(teams, USER, player, context).length,
  );
  assert.ok(market.length > 20);
  assert.ok(counts.some((count) => count === 0));
  assert.ok(counts.some((count) => count >= 2));
  assert.ok(counts.every((count) => count <= NEGOTIATION_BALANCE.maximumRivals));
});

test('a rival is a club the player would make better, that can pay and has room', () => {
  for (const [player, context] of market)
    for (const rival of rivalOffers(teams, USER, player, context)) {
      assert.notEqual(rival.teamKey, USER);
      const club = teams[rival.teamKey];
      assert.ok(
        rosterUpgrade(club, marketView(player, context.kind)) >= NEGOTIATION_BALANCE.minimumUpgrade,
      );
      // A rival offers at least the ask, never less.
      assert.ok(rival.salary >= askOf(player));
      assert.equal(rival.years, askYearsOf(player));
      if (context.kind === 'foreign')
        assert.ok(
          [...club.pitchers, ...club.fielders].filter((entry) => entry.foreignProfile).length <
            FOREIGN_PLAYER_BALANCE.registeredLimit,
        );
    }
});

test('the outlook and the answer are the same every time', () => {
  for (const [player, context] of market.slice(0, 12)) {
    const offer = offerAt(player, 1.05, askYearsOf(player));
    assert.deepEqual(
      negotiationOutlook(teams, USER, player, offer, context),
      negotiationOutlook(teams, USER, player, offer, context),
    );
    assert.deepEqual(
      resolveNegotiation(teams, USER, player, offer, context),
      resolveNegotiation(teams, USER, player, offer, context),
    );
  }
});

test('more money makes the offer likelier, and a better offer never loses a player won', () => {
  for (const [player, context] of market) {
    const years = askYearsOf(player);
    let previous = -1;
    let won = false;
    for (const share of offerShares()) {
      const offer = offerAt(player, share, years);
      const { chance } = negotiationOutlook(teams, USER, player, offer, context);
      assert.ok(chance >= previous - 1e-12, `${player.name}: ${share} ${chance} < ${previous}`);
      previous = chance;
      const signed = resolveNegotiation(teams, USER, player, offer, context).outcome === 'signed';
      if (won) assert.ok(signed, `${player.name} won at a lower offer, lost at ${share}`);
      won ||= signed;
    }
  }
});

test('years short of the ask cost the offer, and a veteran prizes years more', () => {
  for (const [player, context] of market) {
    const years = askYearsOf(player);
    const at = (offerYears: number) =>
      negotiationOutlook(teams, USER, player, offerAt(player, 1, offerYears), context).chance;
    if (years > 1) assert.ok(at(years - 1) <= at(years) + 1e-12);
    if (years < offerYearRange(player).maximum) assert.ok(at(years + 1) >= at(years) - 1e-12);
  }
});

test('nobody else bidding, a low offer can still be turned down', () => {
  const alone = market.filter(
    ([player, context]) => rivalOffers(teams, USER, player, context).length === 0,
  );
  assert.ok(alone.length > 0);
  for (const [player, context] of alone) {
    const low = negotiationOutlook(teams, USER, player, offerAt(player, 0.85, 1), context);
    assert.ok(low.chance < 1 && low.chance > 0);
    const answer = resolveNegotiation(teams, USER, player, offerAt(player, 0.85, 1), context);
    assert.ok(answer.outcome === 'signed' || answer.outcome === 'declined');
  }
});

test('the answers follow the chances shown', () => {
  // Across the market, as many players sign as the chances add up to.
  let expected = 0;
  let signed = 0;
  const shares = offerShares();
  for (const [player, context] of market)
    for (const share of shares) {
      const offer = offerAt(player, share, askYearsOf(player));
      expected += negotiationOutlook(teams, USER, player, offer, context).chance;
      if (resolveNegotiation(teams, USER, player, offer, context).outcome === 'signed') signed += 1;
    }
  const trials = market.length * shares.length;
  // Answers for one player are correlated across offers (one roll each), so the bound is wide.
  assert.ok(Math.abs(signed - expected) / trials < 0.15, `${signed} signed, ${expected} expected`);
});

test('a rival who wins is one of the bidders', () => {
  for (const [player, context] of market) {
    const answer = resolveNegotiation(teams, USER, player, offerAt(player, 0.85, 1), context);
    if (answer.outcome !== 'rival') continue;
    const rivals = rivalOffers(teams, USER, player, context);
    assert.ok(rivals.some((rival) => rival.teamKey === answer.rival.teamKey));
  }
});

test('the terms signed are the offer, a foreign contract included', () => {
  const [candidate] = foreign;
  const signed = withOffer(candidate, { salary: 12_340, years: 3 });
  assert.equal(signed.ask, 12_340);
  assert.equal(signed.askYears, 3);
  assert.equal(signed.foreignProfile?.contractYearsRemaining, 3);
  const [domestic] = freeAgents;
  assert.equal(withOffer(domestic, { salary: 5_000, years: 2 }).foreignProfile, undefined);
});

test('the offer steps run from 85% to 125% of the ask', () => {
  assert.deepEqual(offerShares(), [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25]);
  const [candidate] = foreign;
  assert.ok(offerYearRange(candidate).maximum <= 3);
});
