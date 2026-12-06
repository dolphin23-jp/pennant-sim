import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canRegisterForeignPlayer,
  configureRandom,
  countForeignPlayers,
  createForeignPlayerProfile,
  genForeignMarket,
  initTeams,
  isForeignPlayer,
  marketSalary,
  resetRandom,
  signPlayerToTeam,
  teamPayroll,
  teamStrength,
  withTeamContractDefaults,
  type Player,
  type SeasonOutcome,
  type StandingRecord,
  type Team,
  type TeamKey,
  type Teams,
} from '../src/engine';
import { CENTRAL, FOREIGN_PLAYER_BALANCE, PACIFIC } from '../src/data';
import type { NarrativeEvent } from '../src/narrative/types';
import {
  applyTrade,
  generateTradeOffers,
  releaseForeignPlayer,
  remainingTradeOffers,
  type TradeOffer,
} from '../src/state/offseason';
import {
  openingStrength,
  payrollAfterTrade,
  playerOverall,
  rosterAfterTrade,
  tradeSummary,
} from '../src/state/offseasonView';
import {
  clubCoreIds,
  judgeTrade,
  TRADE_BALANCE,
  tradeClubView,
  tradeValue,
  tradeValueOf,
} from '../src/state/tradeValue';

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

const CLUBS: TeamKey[] = [...CENTRAL, ...PACIFIC];

/** A league with contracts, and a season in which the strongest clubs won the most, so
 * the winter's plans spread over 勝負, 中庸 and 再建. */
function league(seed: number): { teams: Teams; outcome: SeasonOutcome } {
  const teams = withSeed(seed, () => withTeamContractDefaults(initTeams()));
  const ranked = [...CLUBS].sort((a, b) => teamStrength(teams[b]) - teamStrength(teams[a]));
  const standings = Object.fromEntries(
    ranked.map((teamKey, index) => {
      const w = 88 - index * 5;
      const record: StandingRecord = {
        w,
        l: 140 - w,
        d: 3,
        g: 143,
        rs: 500,
        ra: 500,
        rank: (index % 6) + 1,
        pct: w / 140,
      } as StandingRecord;
      return [teamKey, record];
    }),
  ) as Record<TeamKey, StandingRecord>;
  return { teams, outcome: { standings } };
}

const USERS: TeamKey[] = ['giants', 'tigers', 'hawks', 'fighters'];
const SEEDS = [1, 2, 3, 4, 5, 6];
const roster = (team: Team) => [...team.pitchers, ...team.fielders];

test('offers stay inside the fairness band, one per club, players only, good for the club', () => {
  let total = 0;
  for (const seed of SEEDS) {
    const { teams, outcome } = league(seed);
    for (const user of USERS) {
      const offers = generateTradeOffers(teams, user, { outcome });
      total += offers.length;
      assert.ok(offers.length <= TRADE_BALANCE.maximumOffers);
      assert.equal(new Set(offers.map((offer) => offer.fromTeam)).size, offers.length);
      const userView = tradeClubView(teams[user], outcome, true);
      for (const offer of offers) {
        assert.notEqual(offer.fromTeam, user);
        assert.equal(offer.cash, 0);
        assert.ok(offer.reason && offer.plan, 'the card can say why the club offers it');
        const toUser = tradeValueOf(offer.give);
        const toClub = tradeValueOf(offer.receive);
        assert.ok(
          toUser <= toClub * (1 + TRADE_BALANCE.userEdge) + 1e-9,
          `${seed}/${user}: ${offer.summary} hands the user ${toUser.toFixed(2)} for ${toClub.toFixed(2)}`,
        );
        assert.ok(toClub <= toUser * (1 + TRADE_BALANCE.clubEdge) + 1e-9);
        const club = judgeTrade(
          tradeClubView(teams[offer.fromTeam], outcome),
          offer.give,
          offer.receive,
        );
        assert.ok(club.gain >= TRADE_BALANCE.minimumClubGain - 1e-9);
        assert.ok(club.affordable);
        const userSide = judgeTrade(userView, offer.receive, offer.give);
        assert.ok(userSide.gain >= TRADE_BALANCE.minimumUserGain - 1e-9);
        assert.ok(userSide.affordable);
        // Every player once, from the club named on each side.
        const ids = [...offer.give, ...offer.receive].map((player) => player.id);
        assert.equal(new Set(ids).size, ids.length);
        const userIds = new Set(roster(teams[user]).map((player) => player.id));
        const clubIds = new Set(roster(teams[offer.fromTeam]).map((player) => player.id));
        assert.ok(offer.receive.every((player) => userIds.has(player.id)));
        assert.ok(offer.give.every((player) => clubIds.has(player.id)));
      }
    }
  }
  assert.ok(total >= SEEDS.length * USERS.length, `only ${total} offers to check`);
});

test("a club keeps its core: its best players (a rebuilding club's best young ones) stay", () => {
  for (const seed of SEEDS) {
    const { teams, outcome } = league(seed);
    for (const user of USERS) {
      for (const offer of generateTradeOffers(teams, user, { outcome })) {
        const view = tradeClubView(teams[offer.fromTeam], outcome);
        // The club's best by trade value (a rebuilding club's young ones), as many as its plan
        // keeps, are never on offer.
        const byValue = [...roster(view.team)].sort((a, b) => tradeValue(b) - tradeValue(a));
        const candidates =
          view.plan.mode === 'rebuild'
            ? byValue.filter((player) => player.age <= TRADE_BALANCE.rebuildCoreMaximumAge)
            : byValue;
        const core = new Set(
          candidates.slice(0, TRADE_BALANCE.coreSize[view.plan.mode]).map((p) => p.id),
        );
        assert.ok(core.size > 0);
        for (const id of clubCoreIds(view.team, view.plan.mode, (player) => tradeValue(player)))
          core.add(id);
        assert.ok(
          offer.give.every((player) => !core.has(player.id)),
          `${offer.summary} gives up a core player`,
        );
      }
    }
  }
});

test('offers are the same every time and draw nothing from the game RNG', () => {
  const { teams, outcome } = league(7);
  configureRandom(() => {
    throw new Error('trade offers drew a random number');
  });
  try {
    const first = generateTradeOffers(teams, 'tigers', { outcome });
    const second = generateTradeOffers(teams, 'tigers', { outcome });
    assert.deepEqual(second, first);
    assert.ok(first.length > 0);
  } finally {
    resetRandom();
  }
});

test('accepting an offer brings no new ones, and offers it overtakes are withdrawn', () => {
  let checked = 0;
  for (const seed of SEEDS) {
    const { teams, outcome } = league(seed);
    for (const user of USERS) {
      const offers = generateTradeOffers(teams, user, { outcome });
      const [accepted, ...others] = offers;
      if (!accepted) continue;
      const next = applyTrade(teams, user, accepted);
      assert.notEqual(next, teams);
      const remaining = remainingTradeOffers(next, user, others);
      const moved = new Set([...accepted.give, ...accepted.receive].map((player) => player.id));
      for (const offer of remaining) {
        assert.ok(others.includes(offer), 'nothing new is offered');
        assert.ok(
          [...offer.give, ...offer.receive].every((player) => !moved.has(player.id)),
          'an offer naming a player who just moved is withdrawn',
        );
        assert.notEqual(applyTrade(next, user, offer), next, 'what stands can still be made');
      }
      checked += 1;
    }
  }
  assert.ok(checked > 0);

  // Two offers for the same player: making one withdraws the other.
  const { teams } = league(8);
  const wanted = teams.giants.fielders[0]!;
  const first: TradeOffer = {
    id: 'a',
    fromTeam: 'tigers',
    give: [teams.tigers.fielders[3]!],
    receive: [wanted],
    cash: 0,
    summary: 'a',
  };
  const second: TradeOffer = {
    ...first,
    id: 'b',
    fromTeam: 'carp',
    give: [teams.carp.fielders[3]!],
  };
  assert.deepEqual(remainingTradeOffers(teams, 'giants', [first, second]), [first, second]);
  const after = applyTrade(teams, 'giants', first);
  assert.deepEqual(remainingTradeOffers(after, 'giants', [second]), []);
});

test('a greedy user who takes every offer that raises 戦力 gains a little, not a dynasty', () => {
  // These fresh leagues have rosters with real holes (a settled world has fewer), so a weak
  // club can patch a few; the bounds are for the gain from one winter's offers.
  const gains: number[] = [];
  for (const seed of SEEDS) {
    const { teams, outcome } = league(seed);
    const strongest = [...CLUBS].sort(
      (a, b) => openingStrength(teams[b]) - openingStrength(teams[a]),
    )[0]!;
    for (const user of CLUBS) {
      let work = teams;
      let open = generateTradeOffers(work, user, { outcome });
      let made = 0;
      for (const offer of [...open]) {
        if (!open.includes(offer)) continue;
        if (tradeSummary(work[user], offer).strength <= 0) continue;
        work = applyTrade(work, user, offer);
        open = remainingTradeOffers(work, user, open);
        made += 1;
      }
      assert.ok(made <= TRADE_BALANCE.maximumOffers);
      const gain = openingStrength(work[user]) - openingStrength(teams[user]);
      assert.ok(gain <= 8, `seed ${seed} ${user}: +${gain} 戦力 from one winter's offers`);
      if (user === strongest)
        assert.ok(gain <= 3, `the strongest club (${user}) gains +${gain} in one winter`);
      gains.push(gain);
    }
  }
  const mean = gains.reduce((total, gain) => total + gain, 0) / gains.length;
  assert.ok(mean <= 3, `mean gain ${mean.toFixed(2)}`);
  assert.ok(
    gains.some((gain) => gain > 0),
    'good trades are still there to be made',
  );
});

test('trade value: a star outweighs two regulars, age and ceiling move it, overpay lowers it', () => {
  const teams = withSeed(9, () => withTeamContractDefaults(initTeams()));
  // Healthy and paid what the market pays them; at 28 only OVR separates two players.
  const fairlyPaid = (player: Player): Player => ({
    ...player,
    injuryDays: 0,
    salary: marketSalary(player),
  });
  const prime = (player: Player): Player => fairlyPaid({ ...player, age: 28 });
  const hitters = Object.values(teams)
    .flatMap((team) => team.fielders)
    .map(prime)
    .sort((a, b) => playerOverall(b) - playerOverall(a));
  const star = hitters[0]!;
  const regular = hitters.find((player) => playerOverall(star) - playerOverall(player) >= 10)!;
  assert.ok(tradeValue(star) > 2 * tradeValue(regular));

  const young = fairlyPaid({ ...regular, age: 23 });
  const veteran = fairlyPaid({ ...regular, age: 35 });
  assert.ok(tradeValue(veteran) < tradeValue(regular));
  const raisedCeiling = {
    ...young,
    pot: Object.fromEntries(
      Object.entries(young.pot).map(([key, value]) => [key, Number(value) + 25]),
    ) as Player['pot'],
  };
  assert.ok(tradeValue(raisedCeiling) > tradeValue(young));
  const overpaid = { ...regular, salary: (regular.salary ?? 0) * 2 };
  assert.ok(tradeValue(overpaid) < tradeValue(regular));
  const injured = { ...regular, injuryDays: 90 };
  assert.ok(tradeValue(injured) < tradeValue(regular));
});

test('a rebuilding club values getting younger and cheaper more than a contender does', () => {
  const { teams } = league(10);
  const team = teams.carp;
  const record = (w: number) =>
    ({ w, l: 140 - w, d: 3, g: 143, rs: 500, ra: 500, rank: 3, pct: w / 140 }) as StandingRecord;
  const outcomeFor = (w: number): SeasonOutcome => ({
    standings: Object.fromEntries(
      CLUBS.map((teamKey) => [teamKey, record(teamKey === 'carp' ? w : 70)]),
    ) as Record<TeamKey, StandingRecord>,
  });
  const rebuild = tradeClubView(team, outcomeFor(48));
  const contend = tradeClubView(team, outcomeFor(88));
  assert.equal(rebuild.plan.mode, 'rebuild');
  assert.equal(contend.plan.mode, 'contend');
  const veteran = [...roster(team)].sort(
    (a, b) => b.age - a.age || tradeValue(b) - tradeValue(a),
  )[0]!;
  const prospect = [...roster(teams.giants)]
    .filter((player) => player.age <= 23)
    .sort((a, b) => tradeValue(b) - tradeValue(a))[0]!;
  const rebuildGain = judgeTrade(rebuild, [veteran], [prospect]).gain;
  const contendGain = judgeTrade(contend, [veteran], [prospect]).gain;
  assert.ok(rebuildGain > contendGain, `${rebuildGain} vs ${contendGain}`);
});

test("the trade card's 戦力 and payroll follow the opening roster and the budget line", () => {
  const { teams } = league(11);
  const incoming = { ...teams.tigers.fielders[0]!, activeRoster: false, fatigue: 90 };
  const offer: TradeOffer = {
    id: 'x',
    fromTeam: 'tigers',
    give: [incoming],
    receive: [teams.giants.fielders.at(-1)!],
    cash: 0,
    summary: '',
  };
  const ready = { ...offer, give: [{ ...incoming, activeRoster: true, fatigue: 0 }] };
  // Last season's 二軍 flag and fatigue do not hide a player from next season's strength.
  assert.equal(
    tradeSummary(teams.giants, offer).strength,
    tradeSummary(teams.giants, ready).strength,
  );
  assert.equal(
    tradeSummary(teams.giants, offer).strength,
    openingStrength(rosterAfterTrade(teams.giants, offer)) - openingStrength(teams.giants),
  );
  assert.equal(
    payrollAfterTrade(teams.giants, offer),
    teamPayroll(teams.giants) + tradeSummary(teams.giants, offer).salary,
  );
});

/** A club at the foreign-player limit: the first `count` relievers and bench bats foreign. */
function atForeignLimit(team: Team): Team {
  let remaining = FOREIGN_PLAYER_BALANCE.registeredLimit;
  const foreign = (player: Player): Player =>
    remaining-- > 0 ? { ...player, foreignProfile: createForeignPlayerProfile(2026) } : player;
  const domestic = (player: Player): Player => ({
    ...player,
    foreignProfile: undefined,
    signedVia: undefined,
    note: player.note?.replaceAll('外国人', ''),
  });
  return {
    ...team,
    pitchers: team.pitchers
      .map(domestic)
      .map((player) => (player.role === '先発' ? player : foreign(player))),
    fielders: team.fielders.map(domestic),
  };
}

test('自由契約 frees a foreign registration so a new foreign player can sign', () =>
  withSeed(12, () => {
    const base = withTeamContractDefaults(initTeams());
    const teams = { ...base, giants: atForeignLimit(base.giants) };
    assert.equal(countForeignPlayers(teams.giants), FOREIGN_PLAYER_BALANCE.registeredLimit);
    const candidate = genForeignMarket(2027)[0]!;
    assert.equal(signPlayerToTeam(teams, 'giants', candidate), teams, 'the full list refuses him');

    const events: NarrativeEvent[] = [];
    const context = { year: 2026, date: '2026年オフ', emit: (e: NarrativeEvent) => events.push(e) };
    const target = roster(teams.giants).find(isForeignPlayer)!;
    const payroll = teamPayroll(teams.giants);
    const result = releaseForeignPlayer(teams, 'giants', target.id, context);
    assert.equal(result.released?.id, target.id);
    assert.ok(!roster(result.teams.giants).some((player) => player.id === target.id));
    assert.equal(
      countForeignPlayers(result.teams.giants),
      FOREIGN_PLAYER_BALANCE.registeredLimit - 1,
    );
    assert.ok(canRegisterForeignPlayer(result.teams.giants));
    assert.equal(teamPayroll(result.teams.giants), payroll - (target.salary ?? 0));
    assert.equal(result.teams.tigers, teams.tigers);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.type, 'transaction');
    const event = events[0] as Extract<NarrativeEvent, { type: 'transaction' }>;
    assert.equal(event.transactionKind, 'release');
    assert.equal(event.exitReason, 'foreignRelease');
    assert.equal(event.playerId, target.id);
    assert.notEqual(signPlayerToTeam(result.teams, 'giants', candidate), result.teams);

    // A domestic player or someone not on the club is not released.
    const domestic = roster(teams.giants).find((player) => !isForeignPlayer(player))!;
    for (const id of [domestic.id, 'nobody']) {
      const refused = releaseForeignPlayer(teams, 'giants', id, context);
      assert.equal(refused.teams, teams);
      assert.equal(refused.released, null);
    }
    assert.equal(events.length, 1);
  }));
