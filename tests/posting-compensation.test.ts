// The winter's choices that are the user's club's to make: whether a player who asks to be
// posted to MLB may go, which 28 players are protected from 人的補償, and whether a free
// agent lost to another club brings back a player or cash.
import assert from 'node:assert/strict';
import test from 'node:test';

import { FREE_AGENCY_BALANCE } from '../src/data';
import {
  calcOVR,
  compensationCandidates,
  configureRandom,
  defaultProtectedIds,
  financeOf,
  initTeams,
  isForeignPlayer,
  monetaryCompensation,
  owesCompensation,
  payMonetaryCompensation,
  postingFee,
  postPlayerToMlb,
  refusePosting,
  resetRandom,
  resolveMlbDepartures,
  restTeamsOverWinter,
  roundSalary,
  salaryOf,
  settleFreeAgency,
  signFreeAgent,
  takeCompensation,
  withTeamContractDefaults,
  type Player,
  type TeamKey,
  type Teams,
} from '../src/engine';
import type { NarrativeEvent, NarrativeEventContext } from '../src/narrative/types';
import { previewSigning } from '../src/state/offseasonView';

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

const CLOCK = () => 1_700_000_000_000;
const ovr = (player: Player) => calcOVR(player, player.isP ? undefined : player.pos);
const roster = (teams: Teams, teamKey: TeamKey) => [
  ...teams[teamKey].pitchers,
  ...teams[teamKey].fielders,
];
const ids = (players: readonly Player[]) => players.map((player) => player.id);
const contextFor = (events: NarrativeEvent[]): NarrativeEventContext => ({
  year: 2026,
  date: '2026年オフ',
  emit: (event) => events.push(event),
});

function replacePlayer(teams: Teams, teamKey: TeamKey, player: Player): Teams {
  const team = teams[teamKey];
  const swap = (players: Player[]) =>
    players.map((candidate) => (candidate.id === player.id ? player : candidate));
  return {
    ...teams,
    [teamKey]: { ...team, pitchers: swap(team.pitchers), fielders: swap(team.fielders) },
  };
}

/** A star the posting system would take: OVR 95+, 27, seven seasons, under contract. */
const postingStar = (player: Player): Player => ({
  ...player,
  age: 27,
  draftOrigin: '大卒',
  serviceYears: 7,
  faExercisedAt: undefined,
  contractYears: 3,
  p: { ...player.p, vel: 150, ctrl: 150, stam: 150, nobi: 150 },
});

const bestPitcher = (teams: Teams, teamKey: TeamKey) =>
  [...teams[teamKey].pitchers].sort((first, second) => ovr(second) - ovr(first))[0]!;

function withStars(): { teams: Teams; own: Player; cpu: Player } {
  configureRandom(mulberry32(7), CLOCK);
  let teams: Teams;
  try {
    teams = withTeamContractDefaults(initTeams());
  } finally {
    resetRandom();
  }
  const own = postingStar(bestPitcher(teams, 'giants'));
  const cpu = postingStar(bestPitcher(teams, 'hawks'));
  teams = replacePlayer(replacePlayer(teams, 'giants', own), 'hawks', cpu);
  return { teams, own, cpu };
}

test('a star who wants to be posted asks the user’s club, and the draws stay the same', () => {
  const { teams, own, cpu } = withStars();
  const run = (consentWithheldBy: TeamKey | null) => {
    configureRandom(() => 0, CLOCK);
    try {
      return resolveMlbDepartures(teams, { year: 2026, consentWithheldBy });
    } finally {
      resetRandom();
    }
  };
  const open = run(null);
  const asked = run('giants');
  assert.ok(asked.postingRequests.some((request) => request.player.id === own.id));
  assert.ok(
    asked.postingRequests.every(
      (request) => request.teamKey === 'giants' && request.route === 'posting',
    ),
  );
  assert.equal(open.postingRequests.length, 0, 'with nobody to ask, the star simply goes');
  assert.ok(!ids(asked.departures.map((entry) => entry.player)).includes(own.id));
  assert.ok(ids(asked.departures.map((entry) => entry.player)).includes(cpu.id));
  // Every other move is the one drawn without the request.
  const requested = new Set(ids(asked.postingRequests.map((request) => request.player)));
  assert.deepEqual(
    ids(asked.departures.map((entry) => entry.player)),
    ids(open.departures.map((entry) => entry.player)).filter((id) => !requested.has(id)),
  );
  assert.ok(roster(asked.teams, 'giants').some((player) => player.id === own.id));
});

test('consenting sends the player to MLB and banks the transfer fee', () => {
  const { teams, own } = withStars();
  const events: NarrativeEvent[] = [];
  const reserve = financeOf(teams.giants).reserve ?? 0;
  const posted = postPlayerToMlb(teams, 'giants', own.id, 2026, contextFor(events));
  assert.ok(posted);
  assert.equal(posted.fee, postingFee(own));
  assert.ok(posted.fee >= salaryOf(own) * FREE_AGENCY_BALANCE.postingFeeSalaryYears - 1);
  assert.equal(financeOf(posted.teams.giants).reserve, reserve + posted.fee);
  assert.ok(!roster(posted.teams, 'giants').some((player) => player.id === own.id));
  assert.equal(posted.abroad.abroadSince, 2026);
  assert.equal(posted.abroad.homeTeam, 'giants');
  assert.equal(posted.exit.reason, 'mlbTransfer');
  assert.ok(
    events.some(
      (event) =>
        event.type === 'transaction' &&
        event.playerId === own.id &&
        event.exitReason === 'mlbTransfer',
    ),
  );
  assert.equal(postPlayerToMlb(teams, 'giants', 'nobody', 2026), null);
});

test('refusing keeps the player, who opens the next season out of sorts', () => {
  const { teams, own } = withStars();
  const kept = refusePosting(teams, 'giants', own.id);
  const player = roster(kept, 'giants').find((entry) => entry.id === own.id)!;
  assert.equal(player.postingRefused, true);
  // The winter's rest at the end of the offseason leaves 調子 low, once.
  const rested = roster(restTeamsOverWinter(kept), 'giants').find((entry) => entry.id === own.id)!;
  assert.equal(rested.form, FREE_AGENCY_BALANCE.postingRefusalForm);
  assert.equal(rested.postingRefused, undefined);
  const again = roster(restTeamsOverWinter(restTeamsOverWinter(kept)), 'giants').find(
    (entry) => entry.id === own.id,
  )!;
  assert.equal(again.form, 0);
});

/** The tigers' best fielder, declared an A-rank free agent. */
function declaredStar(): { teams: Teams; star: Player } {
  configureRandom(mulberry32(11), CLOCK);
  let base: Teams;
  try {
    base = withTeamContractDefaults(initTeams());
  } finally {
    resetRandom();
  }
  const best = [...base.tigers.fielders].sort((first, second) => ovr(second) - ovr(first))[0]!;
  const star: Player = {
    ...best,
    tk: 'FA',
    faFrom: 'tigers',
    faRank: 'A',
    ask: 20_000,
    askYears: 3,
    salary: 18_000,
    serviceYears: 9,
  };
  const teams = {
    ...base,
    tigers: { ...base.tigers, fielders: base.tigers.fielders.filter((p) => p.id !== best.id) },
  };
  return { teams, star };
}

test('the user’s protected list decides who can be taken, and the preview says so', () => {
  const { teams, star } = declaredStar();
  assert.ok(owesCompensation(star, 'giants'));
  const lostBy = (protectedIds?: readonly string[]) => {
    const after = signFreeAgent(teams, 'giants', star, undefined, undefined, { protectedIds });
    return roster(teams, 'giants').filter(
      (player) => !roster(after, 'giants').some((entry) => entry.id === player.id),
    );
  };
  const [taken] = lostBy();
  assert.ok(taken, 'the default list leaves a player to take');
  assert.equal(previewSigning(teams, 'giants', star).compensation?.player.id, taken.id);
  // Protect that player in place of the default list's last one.
  const defaults = defaultProtectedIds(teams.giants);
  assert.equal(defaults.length, FREE_AGENCY_BALANCE.protectedPlayers);
  const chosen = [...defaults.slice(0, -1), taken.id];
  const lost = lostBy(chosen);
  assert.ok(!lost.some((player) => player.id === taken.id), 'a protected player stays');
  const preview = previewSigning(teams, 'giants', star, chosen);
  assert.equal(preview.compensation?.player.id ?? null, lost[0]?.id ?? null);
  // No list protects more than 28, foreign players are never taken.
  const everyone = ids(roster(teams, 'giants'));
  const open = compensationCandidates(
    signFreeAgent(teams, 'giants', star, undefined, undefined, { deferCompensationFor: 'tigers' }),
    'tigers',
    'giants',
    star,
    everyone,
  );
  assert.ok(open.length > 0);
  assert.ok(open.every((player) => !isForeignPlayer(player)));
});

test('with nobody off the list worth a place, the former club is paid in cash', () => {
  const { teams: base, star } = declaredStar();
  // The giants keep only the players the default list protects (and their foreign players).
  const shielded = new Set(defaultProtectedIds(base.giants));
  const keep = (player: Player) => shielded.has(player.id) || isForeignPlayer(player);
  const teams: Teams = {
    ...base,
    giants: {
      ...base.giants,
      pitchers: base.giants.pitchers.filter(keep),
      fielders: base.giants.fielders.filter(keep),
      finance: { ...financeOf(base.giants), reserve: 50_000 },
    },
  };
  const cash = monetaryCompensation(star);
  assert.equal(cash, roundSalary(18_000 * FREE_AGENCY_BALANCE.cashCompensationShare.A));
  const tigersReserve = financeOf(teams.tigers).reserve ?? 0;
  const after = signFreeAgent(teams, 'giants', star);
  assert.equal(roster(after, 'giants').length, roster(teams, 'giants').length + 1);
  assert.equal(financeOf(after.giants).reserve, 50_000 - cash);
  assert.equal(financeOf(after.tigers).reserve, tigersReserve + cash);
  assert.equal(previewSigning(teams, 'giants', star).cash, cash);
  // A B rank is worth less.
  assert.ok(monetaryCompensation({ ...star, faRank: 'B' }) < cash);
  assert.equal(monetaryCompensation({ ...star, faRank: 'C' }), 0);
});

test('the user’s club chooses its compensation: a player off the list, or cash', () => {
  const { teams, star } = declaredStar();
  // The tigers are the user's club: nothing is taken for it when the giants sign.
  const events: NarrativeEvent[] = [];
  const signed = signFreeAgent(teams, 'giants', star, contextFor(events), undefined, {
    deferCompensationFor: 'tigers',
  });
  assert.equal(roster(signed, 'tigers').length, roster(teams, 'tigers').length);
  assert.ok(
    !events.some(
      (event) => event.type === 'transaction' && event.transactionKind === 'compensation',
    ),
  );
  const candidates = compensationCandidates(signed, 'tigers', 'giants', star);
  assert.ok(candidates.length > 1);
  // Not the former club's first choice: the user's own.
  const pick = candidates[candidates.length - 1]!;
  const taken = takeCompensation(signed, 'tigers', 'giants', star, contextFor(events), {
    pickId: pick.id,
  });
  assert.ok(roster(taken, 'tigers').some((player) => player.id === pick.id));
  assert.ok(!roster(taken, 'giants').some((player) => player.id === pick.id));
  assert.equal(roster(taken, 'tigers').find((player) => player.id === pick.id)?.tk, 'tigers');
  // Or cash, and nobody moves.
  const paid = payMonetaryCompensation(signed, 'tigers', 'giants', star);
  assert.equal(roster(paid, 'giants').length, roster(signed, 'giants').length);
  assert.equal(
    financeOf(paid.tigers).reserve,
    (financeOf(signed.tigers).reserve ?? 0) + monetaryCompensation(star),
  );
});

test('CPU bidding leaves the user’s compensation to choose, and bids the same either way', () => {
  let found = 0;
  for (let seed = 1; seed <= 12 && found < 2; seed += 1) {
    const { teams, star } = declaredStar();
    const run = (deferCompensationFor: TeamKey | null) => {
      configureRandom(mulberry32(seed), CLOCK);
      try {
        return settleFreeAgency(teams, [star], { excludedTeam: 'tigers', deferCompensationFor });
      } finally {
        resetRandom();
      }
    };
    const automatic = run(null);
    const deferred = run('tigers');
    assert.deepEqual(ids(deferred.remaining), ids(automatic.remaining));
    if (deferred.signed === 0) {
      assert.equal(deferred.pendingCompensations.length, 0);
      continue;
    }
    found += 1;
    const [pending] = deferred.pendingCompensations;
    assert.ok(pending, 'the user is owed a choice');
    assert.equal(pending.formerTeam, 'tigers');
    assert.equal(pending.freeAgent.id, star.id);
    assert.ok(roster(deferred.teams, pending.signingTeam).some((player) => player.id === star.id));
    // The same club signed the star, but the user's roster is untouched until the choice.
    assert.ok(roster(automatic.teams, pending.signingTeam).some((player) => player.id === star.id));
    assert.equal(roster(deferred.teams, 'tigers').length, roster(teams, 'tigers').length);
    assert.equal(automatic.pendingCompensations.length, 0);
  }
  assert.ok(found > 0, 'some seed has a CPU club sign the star');
});
