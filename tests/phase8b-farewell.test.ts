// 8b: the winter's words and lists. A farewell is told from the player's own path (the
// clubs in order, a draftee or a player from abroad, the seasons in MLB), the coach's word
// follows the change, the retirement list is ordered by this winter's decline as it says,
// and a newcomer's number is decided as the player joins (the portrait shows it).
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calcOVR,
  careerPath,
  configureRandom,
  initTeams,
  resetRandom,
  welcomeJerseyNumber,
  type Player,
  type PlayerSeasonRecord,
  type TeamKey,
} from '../src/engine';
import { buildRetirementSpeech, describeCoachTrainingComment } from '../src/presentation/prose';
import { retirementCandidates, uiPlayerOverall } from '../src/state/offseasonView';
import { jerseyNumberFor } from '../src/components/widgets/playerPortraitModel';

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

const teams = withSeed(8201, () => initTeams());
const batter = teams.giants.fielders[0]!;

const season = (year: number, teamKey: TeamKey): PlayerSeasonRecord =>
  ({ playerId: batter.id, year, teamKey }) as unknown as PlayerSeasonRecord;

test('a career path: the clubs in order, how the player came in, the seasons in MLB', () => {
  const traded: Player = { ...batter, tk: 'tigers', originTeam: 'giants', draftRound: 3 };
  const books = [season(2030, 'carp'), season(2026, 'giants'), season(2028, 'carp')];
  const path = careerPath(traded, books);
  assert.deepEqual(path.clubs, ['giants', 'carp', 'tigers']);
  assert.equal(path.entry, 'draft');
  assert.equal(path.seasons, Math.max(3, traded.serviceYears ?? 0));
  assert.equal(path.mlbSeasons, 0);

  const fromAbroad: Player = {
    ...batter,
    tk: 'hawks',
    originTeam: undefined,
    draftRound: undefined,
    draftOrigin: undefined,
    signedVia: '外国人契約',
  };
  assert.equal(careerPath(fromAbroad, [season(2027, 'hawks')]).entry, 'foreign');

  const unknown: Player = {
    ...batter,
    originTeam: undefined,
    draftRound: undefined,
    draftOrigin: undefined,
  };
  assert.equal(careerPath(unknown, undefined).entry, 'unknown');
  assert.deepEqual(careerPath(unknown, undefined).clubs, ['giants']);

  const returnee: Player = { ...batter, mlbSeasons: 3 };
  assert.equal(careerPath(returnee, [season(2026, 'giants')]).mlbSeasons, 3);
});

test('a farewell is told from the path: 生え抜き, from abroad, many clubs, MLB', () => {
  const speech = (input: Partial<Parameters<typeof buildRetirementSpeech>[0]>, id: string) =>
    buildRetirementSpeech({
      playerId: id,
      playerName: '選手',
      isPitcher: false,
      seasons: 12,
      clubs: ['giants'],
      honorsCount: 0,
      ...input,
    });
  for (let index = 0; index < 12; index += 1) {
    const foreign = speech({ entry: 'foreign' }, `foreign-${index}`);
    assert.doesNotMatch(foreign.narrative, /生え抜き/);
    assert.doesNotMatch(foreign.quote, /ドラフト/);

    const unknown = speech({ entry: 'unknown' }, `unknown-${index}`);
    assert.doesNotMatch(unknown.quote, /ドラフトで指名/);

    const journey = speech({ clubs: ['giants', 'carp', 'tigers'] }, `journey-${index}`);
    assert.match(journey.narrative, /3球団/);
    assert.doesNotMatch(journey.narrative, /一筋/);
    assert.doesNotMatch(journey.quote, /このユニフォームのまま/);

    const returnee = speech({ mlbSeasons: 3 }, `mlb-${index}`);
    assert.match(returnee.narrative, /メジャー/);
    assert.doesNotMatch(returnee.narrative, /一筋/);
  }
  // A draftee who stayed with one club is still 一筋, as before.
  assert.match(speech({}, 'draftee').narrative, /一筋12年/);
});

test("the coach's word follows the change and the role", () => {
  for (const policy of ['balanced', 'power', 'velocity'] as const) {
    for (const delta of [-4, -2]) {
      for (const isPitcher of [false, true]) {
        const comment = describeCoachTrainingComment(policy, delta, isPitcher);
        assert.match(comment, /^コーチ評「/);
        assert.doesNotMatch(comment, /土台を整え|目に見えて|向上|身についた|充実/);
      }
    }
  }
  assert.doesNotMatch(describeCoachTrainingComment('balanced', 6, true), /走攻守/);
  assert.match(describeCoachTrainingComment('balanced', 6, false), /ひと回り/);
  assert.doesNotMatch(describeCoachTrainingComment('balanced', 3, false), /ひと回り/);
  // A training's own lines are for a real gain; a flat winter says it has not shown yet.
  assert.match(describeCoachTrainingComment('power', 0), /パワー/);
  assert.match(describeCoachTrainingComment('power', 0), /まだ|これから/);
});

test('the retirement list puts the furthest in decline this winter first', () =>
  withSeed(8202, () => {
    const team = initTeams().giants;
    const veterans = [...team.fielders, ...team.pitchers]
      .slice(0, 8)
      .map((player) => ({ ...player, age: 36 }));
    const aged = {
      ...team,
      // Only the eight are veterans.
      fielders: team.fielders.map(
        (player) =>
          veterans.find((entry) => entry.id === player.id) ?? {
            ...player,
            age: Math.min(player.age, 30),
          },
      ),
      pitchers: team.pitchers.map(
        (player) =>
          veterans.find((entry) => entry.id === player.id) ?? {
            ...player,
            age: Math.min(player.age, 30),
          },
      ),
    };
    // Before the winter: the fifth veteran was far stronger (a big fall), the second a little.
    const before = new Map<string, Player>(
      veterans.map((player, index) => {
        const boost = index === 4 ? 12 : index === 1 ? 3 : 0;
        return [
          player.id,
          {
            ...player,
            p: Object.fromEntries(
              Object.entries(player.p).map(([key, value]) => [
                key,
                typeof value === 'number' ? value + boost : value,
              ]),
            ) as Player['p'],
          },
        ];
      }),
    );
    const candidates = retirementCandidates(aged, before);
    const falls = candidates.map(
      (player) => uiPlayerOverall(before.get(player.id)!) - uiPlayerOverall(player),
    );
    assert.equal(candidates[0]!.id, veterans[4]!.id);
    assert.deepEqual(
      falls,
      [...falls].sort((first, second) => second - first),
    );
    // Without the winter's starting point, the weakest for their age first, as before.
    const plain = retirementCandidates(aged);
    const standing = plain.map((player) => calcOVR(player, player.pos) - player.age);
    assert.deepEqual(
      standing,
      [...standing].sort((first, second) => first - second),
    );
  }));

test("a newcomer's number is decided as the player joins, and the portrait wears it", () => {
  const team = teams.giants;
  const incumbent = team.fielders[1]!;
  const takenNumber = incumbent.jerseyNumber ?? 8;
  const withNumbers = {
    ...team,
    fielders: team.fielders.map((player) =>
      player.id === incumbent.id ? { ...player, jerseyNumber: takenNumber } : player,
    ),
  };
  const star: Player = { ...teams.tigers.fielders[0]!, jerseyNumber: takenNumber, tk: 'giants' };
  const joined = welcomeJerseyNumber(
    { ...withNumbers, fielders: [...withNumbers.fielders, star] },
    star.id,
  );
  const roster = [...joined.fielders, ...joined.pitchers];
  const newcomer = roster.find((player) => player.id === star.id)!;
  assert.notEqual(newcomer.jerseyNumber, takenNumber, 'the number is already worn');
  assert.equal(roster.find((player) => player.id === incumbent.id)!.jerseyNumber, takenNumber);
  const numbers = roster.map((player) => player.jerseyNumber);
  assert.equal(new Set(numbers).size, numbers.length, 'no two players share a number');
  assert.equal(jerseyNumberFor(newcomer, 80), String(newcomer.jerseyNumber));

  // A free number the player brings along is kept, unless the club has retired it.
  const free = [...Array(100).keys()].find((number) => !numbers.includes(number))!;
  const keeps = welcomeJerseyNumber(
    { ...withNumbers, fielders: [...withNumbers.fielders, { ...star, jerseyNumber: free }] },
    star.id,
  );
  assert.equal([...keeps.fielders].find((player) => player.id === star.id)!.jerseyNumber, free);
  const retired = welcomeJerseyNumber(
    { ...withNumbers, fielders: [...withNumbers.fielders, { ...star, jerseyNumber: free }] },
    star.id,
    [{ teamKey: 'giants', number: free } as never],
  );
  assert.notEqual(
    [...retired.fielders].find((player) => player.id === star.id)!.jerseyNumber,
    free,
  );
});
