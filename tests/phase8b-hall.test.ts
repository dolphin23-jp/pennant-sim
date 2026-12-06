// 8b 殿堂: a retired player whose career makes him a candidate goes on the writers' ballot
// in the fifth winter after he retired, and needs 75% of the vote (shown with its share) in
// one of his 15 years on it. The plaque is written from his own record: a contact hitter is
// not praised for power, a slugger not for 勝負強さ he did not have.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  initTeams,
  type BatterStats,
  type PitcherStats,
  type Player,
  type SpecialAbility,
} from '../src/engine';
import { buildHallOfFamePlaque } from '../src/presentation/prose';
import {
  buildHallOfFame,
  buildHallOfFameCandidates,
  createHallOfFameVoteNotices,
  HALL_OF_FAME_VOTE,
  hallOfFameVotePercent,
  splitHallOfFame,
  type HistorySource,
} from '../src/state/history';
import type { ChampionRecord } from '../src/state/storage';

const teams = initTeams();

const batting = (overrides: Partial<BatterStats>): BatterStats => ({
  type: 'bat',
  name: '',
  g: 2000,
  pa: 8000,
  ab: 7000,
  h: 2000,
  s: 0,
  d: 0,
  t: 0,
  hr: 100,
  bb: 0,
  k: 0,
  rbi: 0,
  sb: 0,
  cs: 0,
  bnt: 0,
  sf: 0,
  r: 0,
  hbp: 0,
  gdp: 0,
  e: 0,
  ...overrides,
});

const pitching = (overrides: Partial<PitcherStats>): PitcherStats => ({
  type: 'pit',
  name: '',
  g: 600,
  gs: 0,
  w: 40,
  l: 40,
  sv: 300,
  hld: 0,
  bs: 0,
  ip3: 2400,
  h: 0,
  bb: 0,
  k: 800,
  er: 200,
  pc: 0,
  r: 0,
  hbp: 0,
  hr: 0,
  bf: 0,
  ...overrides,
});

const special = (id: string): SpecialAbility => ({
  id,
  n: id,
  c: '',
  p: 0,
  tierMax: 1,
  rarity: 'normal',
});

function retiree(id: string, from: Player, specials: string[] = []): Player {
  return { ...from, id, name: id, specials: specials.map(special) };
}

/** Seasons played to the end, through `lastYear`. */
const seasonsThrough = (lastYear: number): ChampionRecord[] =>
  Array.from({ length: 30 }, (_, index) => ({
    year: lastYear - index,
    champion: 'giants',
    runnerUp: 'hawks',
  })) as ChampionRecord[];

/** A league whose players retired in `retiredYear` (as the league recorded it). */
function source(
  players: Array<{ player: Player; stats: BatterStats | PitcherStats }>,
  retiredYear: number | null,
  lastYear: number,
): HistorySource {
  return {
    teams,
    retiredPlayers: players.map(({ player }) => player),
    overseasPlayers: [],
    leagueCareerAccumulated: Object.fromEntries(
      players.map(({ player, stats }) => [player.id, stats]),
    ),
    yearlyStats: {},
    championHistory: seasonsThrough(lastYear),
    awardHistory: [],
    honorHistory: [],
    narrativeEvents:
      retiredYear == null
        ? {}
        : ({
            [String(retiredYear)]: players.map(({ player }) => ({
              type: 'transaction',
              transactionKind: 'retirement',
              playerId: player.id,
              year: retiredYear,
            })),
          } as unknown as HistorySource['narrativeEvents']),
  };
}

const [fielder0, fielder1, fielder2] = teams.giants.fielders;
const legend = retiree('legend', fielder0!);
const bare = retiree('bare', fielder1!);
const careers = [
  { player: legend, stats: batting({ h: 3100, hr: 520, ab: 9500 }) },
  { player: bare, stats: batting({ h: 2010, hr: 60 }) },
];

test('a candidate waits five years for the vote, then the writers decide', () => {
  // Retired in 2030: the vote is first held in the winter of 2035.
  const before = buildHallOfFameCandidates(source(careers, 2030, 2034));
  assert.deepEqual(
    before.map((candidate) => [candidate.playerId, candidate.status, candidate.eligibleYear]),
    [
      ['legend', 'waiting', 2035],
      ['bare', 'waiting', 2035],
    ],
  );
  assert.equal(buildHallOfFame(source(careers, 2030, 2034)).length, 0);

  const first = buildHallOfFameCandidates(source(careers, 2030, 2035));
  const star = first.find((candidate) => candidate.playerId === 'legend')!;
  // 3000 hits and 500 home runs: elected on his first ballot.
  assert.equal(star.status, 'inducted');
  assert.deepEqual(star.vote && [star.vote.year, star.vote.ballot], [2035, 1]);
  assert.ok(star.vote!.percent >= HALL_OF_FAME_VOTE.threshold);
  const borderline = first.find((candidate) => candidate.playerId === 'bare')!;
  assert.equal(borderline.status, 'ballot');
  assert.ok(borderline.votes[0]!.percent < HALL_OF_FAME_VOTE.threshold);
  assert.deepEqual(
    buildHallOfFame(source(careers, 2030, 2035)).map((entry) => entry.playerId),
    ['legend'],
  );
});

test('a bare 名球会 career gains with the years, and leaves the ballot after 15 votes', () => {
  const candidates = buildHallOfFameCandidates(source(careers, 2030, 2060));
  const borderline = candidates.find((candidate) => candidate.playerId === 'bare')!;
  assert.equal(borderline.votes.length, HALL_OF_FAME_VOTE.ballotYears);
  assert.deepEqual(
    borderline.votes.map((vote) => vote.year),
    Array.from({ length: 15 }, (_, index) => 2035 + index),
  );
  assert.ok(borderline.votes.at(-1)!.percent > borderline.votes[0]!.percent);
  assert.equal(borderline.status, 'dropped');
  const { dropped, latestVote } = splitHallOfFame(candidates, 2049);
  assert.deepEqual(
    dropped.map((candidate) => candidate.playerId),
    ['bare'],
  );
  assert.deepEqual(
    latestVote.map(({ candidate }) => candidate.playerId),
    ['bare'],
  );
});

test('the share is sealed by the player and the year, and stays within the scale', () => {
  for (const score of [100, 150, 200, 260, 400])
    for (let ballot = 1; ballot <= 15; ballot += 1) {
      const share = hallOfFameVotePercent(score, ballot, 'p', 2040 + ballot);
      assert.equal(share, hallOfFameVotePercent(score, ballot, 'p', 2040 + ballot));
      assert.ok(share >= 1 && share <= 98, `${score}/${ballot}: ${share}`);
    }
  // A stronger career draws more.
  assert.ok(hallOfFameVotePercent(260, 1, 'p', 2040) > hallOfFameVotePercent(160, 1, 'p', 2040));
});

test('a career that ended before the books is in the Hall without a vote', () => {
  const hall = buildHallOfFame(source(careers, null, 2025));
  assert.deepEqual(hall.map((entry) => [entry.playerId, entry.vote]).sort(), [
    ['bare', null],
    ['legend', null],
  ]);
  assert.match(buildHallOfFamePlaque(hall[0]!), /記録の残る以前に活躍した名選手/);
});

test('the plaque is written from the player’s own record', () => {
  const contact = retiree('contact', fielder0!, ['spray']);
  const slugger = retiree('slugger', fielder1!, ['win']);
  const closer = retiree('closer', teams.giants.pitchers[0]!, ['po']);
  const quiet = retiree('quiet', fielder2!);
  const plaques = Object.fromEntries(
    buildHallOfFameCandidates(
      source(
        [
          { player: contact, stats: batting({ h: 2650, hr: 28, ab: 8200 }) },
          { player: slugger, stats: batting({ h: 2010, hr: 457, ab: 7900 }) },
          { player: closer, stats: pitching({ sv: 320 }) },
          { player: quiet, stats: batting({ h: 2300, hr: 230, ab: 8300 }) },
        ],
        2030,
        2060,
      ),
    ).map((entry) => [entry.playerId, buildHallOfFamePlaque(entry)]),
  );
  // The contact hitter: his hits and average, the way he hit, no home-run praise.
  assert.match(plaques.contact!, /通算2650安打、生涯打率\.323/);
  assert.match(plaques.contact!, /広角に打ち分ける/);
  assert.doesNotMatch(plaques.contact!, /本塁打|長距離砲|長打力|放物線|勝負強さ/);
  // The slugger: his home runs, and the 勝負強さ he had.
  assert.match(plaques.slugger!, /457本塁打/);
  assert.match(plaques.slugger!, /勝負強さ/);
  // The closer: his saves.
  assert.match(plaques.closer!, /通算320セーブ/);
  assert.match(plaques.closer!, /守護神|締めくくる/);
  assert.match(plaques.closer!, /走者を背負って/);
  // Nobody is praised for a trait he does not have.
  assert.doesNotMatch(plaques.quiet!, /勝負強さ|選球眼|鉄人/);
  for (const plaque of Object.values(plaques)) {
    assert.match(plaque, /野球殿堂レリーフ/);
    assert.match(plaque, /記者投票で得票率\d+\.\d%/);
    assert.match(plaque, /資格(を得た最初|\d+年目)/);
  }
  // No two careers get the same plaque.
  assert.equal(new Set(Object.values(plaques)).size, 4);
});

test('the season’s end announces the vote: who was elected, or the closest', () => {
  const elected = createHallOfFameVoteNotices(source(careers, 2030, 2035), 2035, 'giants');
  assert.deepEqual(
    elected.map((notice) => notice.title),
    ['【殿堂入り】legend'],
  );
  assert.match(elected[0]!.body, /得票率\d+\.\d%（資格1年目）で野球殿堂入り/);
  const none = createHallOfFameVoteNotices(source([careers[1]!], 2030, 2036), 2036, 'giants');
  assert.equal(none.length, 1);
  assert.match(none[0]!.body, /届いた候補がいませんでした。最多はbareの得票率/);
  // No one on the ballot: nothing to announce.
  assert.deepEqual(createHallOfFameVoteNotices(source(careers, 2030, 2034), 2034, 'giants'), []);
});
