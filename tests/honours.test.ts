import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCeremonyAwards,
  CEREMONY_STEP_MAX_MS,
  CEREMONY_STEP_MS,
  ceremonyCue,
  ceremonySectionOrder,
  ceremonyShelves,
  ceremonyStepMs,
  ceremonyWinnersLine,
  honorTrophy,
  sortByPosition,
  titleFigure,
  titleTrophy,
  TROPHY,
} from '../src/components/screens/postseason/ceremonyAwards';
import {
  hallSeenKey,
  parseSeen,
  rememberSeen,
  retiredSeenKey,
} from '../src/components/widgets/firstView';
import type {
  SeasonHonorId,
  SeasonHonorRecord,
  SeasonTitleId,
  SeasonTitleRecord,
  TeamKey,
} from '../src/engine';

const honor = (
  honorId: SeasonHonorId,
  league: 'central' | 'pacific',
  playerId: string,
  teamKey: TeamKey,
  position?: string,
): SeasonHonorRecord => ({
  year: 2027,
  league,
  honorId,
  ...(position ? { position } : {}),
  playerId,
  playerName: `選手 ${playerId}`,
  teamKey,
  summary: `${playerId}の成績`,
});

const title = (
  titleId: SeasonTitleId,
  titleLabel: string,
  league: 'central' | 'pacific',
  playerId: string,
  teamKey: TeamKey,
  displayValue: string,
): SeasonTitleRecord => ({
  year: 2027,
  league,
  titleId,
  titleLabel,
  playerId,
  playerName: `選手 ${playerId}`,
  teamKey,
  value: Number(displayValue),
  displayValue,
});

test('each award stands on the trophy that suits it', () => {
  assert.equal(honorTrophy('mvp'), TROPHY.cup);
  assert.equal(honorTrophy('japanSeriesMvp'), TROPHY.cup);
  assert.equal(honorTrophy('climaxMvp'), TROPHY.cup);
  assert.equal(honorTrophy('rookieOfYear'), TROPHY.star);
  assert.equal(honorTrophy('goldenGlove'), TROPHY.glove);
  assert.equal(honorTrophy('sawamura'), TROPHY.hand);
  assert.equal(honorTrophy('pitchingTripleCrown'), TROPHY.hand);
  assert.equal(honorTrophy('tripleCrown'), TROPHY.column);
  for (const id of ['battingAverage', 'hits', 'homeRuns', 'runsBattedIn', 'stolenBases'] as const)
    assert.equal(titleTrophy(id), TROPHY.column, id);
  for (const id of ['earnedRunAverage', 'wins', 'strikeouts', 'saves', 'holds'] as const)
    assert.equal(titleTrophy(id), TROPHY.obelisk, id);
  // Six cells in the atlas, left to right.
  assert.deepEqual(
    Object.values(TROPHY).sort((a, b) => a - b),
    [0, 1, 2, 3, 4, 5],
  );
});

test('a title is called with its figure in words', () => {
  assert.equal(titleFigure({ titleId: 'homeRuns', displayValue: '41' }), '41本塁打');
  assert.equal(titleFigure({ titleId: 'battingAverage', displayValue: '.331' }), '打率.331');
  assert.equal(titleFigure({ titleId: 'earnedRunAverage', displayValue: '1.87' }), '防御率1.87');
  assert.equal(titleFigure({ titleId: 'wins', displayValue: '16' }), '16勝');
  assert.equal(titleFigure({ titleId: 'holds', displayValue: '44' }), '44HP');
});

test("the user's league is called first, then the other, then the awards from both", () => {
  assert.deepEqual(ceremonySectionOrder('hawks'), ['pacific', 'central', 'npb']);
  assert.deepEqual(ceremonySectionOrder('tigers'), ['central', 'pacific', 'npb']);
  assert.deepEqual(ceremonySectionOrder(null), ['central', 'pacific', 'npb']);
});

test('the ceremony runs honours from the MVP down, then the titles, league by league', () => {
  const honors = [
    honor('bestNine', 'central', 'c-b9-of', 'giants', '外野手'),
    honor('bestNine', 'central', 'c-b9-p', 'tigers', '投手'),
    honor('rookieOfYear', 'central', 'c-roy', 'carp'),
    honor('mvp', 'central', 'c-mvp', 'giants'),
    honor('mvp', 'pacific', 'p-mvp', 'hawks'),
    honor('sawamura', 'pacific', 'p-sawamura', 'lions'),
    honor('japanSeriesMvp', 'central', 'c-js', 'giants'),
    honor('goldenGlove', 'pacific', 'p-gg-c', 'eagles', '捕手'),
  ];
  const titles = [
    title('wins', '最多勝利', 'central', 'c-wins', 'tigers', '15'),
    title('homeRuns', '本塁打王', 'central', 'c-hr-a', 'giants', '38'),
    title('homeRuns', '本塁打王', 'central', 'c-hr-b', 'swallows', '38'),
    title('saves', '最多セーブ', 'pacific', 'p-sv', 'marines', '41'),
  ];
  const awards = buildCeremonyAwards({ titles, honors, ownTeam: 'hawks' });
  assert.deepEqual(
    awards.map((award) => award.key),
    [
      'pacific:honor:mvp',
      'pacific:honor:goldenGlove',
      'pacific:title:saves',
      'central:honor:mvp',
      'central:honor:rookieOfYear',
      'central:honor:bestNine',
      'central:title:homeRuns',
      'central:title:wins',
      'npb:honor:sawamura',
      'npb:honor:japanSeriesMvp',
    ],
  );
  const byKey = new Map(awards.map((award) => [award.key, award]));

  // Players tied for a title share one award, with the figure in words.
  const homeRuns = byKey.get('central:title:homeRuns')!;
  assert.deepEqual(
    homeRuns.winners.map((winner) => [winner.playerId, winner.detail]),
    [
      ['c-hr-a', '38本塁打'],
      ['c-hr-b', '38本塁打'],
    ],
  );
  assert.equal(homeRuns.eyebrow, 'セ・リーグ');
  assert.equal(homeRuns.trophy, TROPHY.column);

  // The Best Nine is read as a roster, pitcher first.
  const bestNine = byKey.get('central:honor:bestNine')!;
  assert.equal(bestNine.layout, 'roster');
  assert.deepEqual(
    bestNine.winners.map((winner) => winner.position),
    ['投手', '外野手'],
  );

  // 沢村賞 and the Japan Series MVP close the ceremony, whatever league they came from.
  assert.equal(byKey.get('npb:honor:sawamura')!.eyebrow, '両リーグから選考');
  assert.equal(byKey.get('npb:honor:japanSeriesMvp')!.eyebrow, '日本シリーズ');
  assert.equal(byKey.get('pacific:honor:mvp')!.label, 'MVP');
  assert.equal(byKey.get('pacific:honor:mvp')!.winners[0]!.detail, 'p-mvpの成績');
});

test('nothing recorded, nothing called; a record arriving twice is called once', () => {
  assert.deepEqual(buildCeremonyAwards({ titles: [], honors: [] }), []);
  const twice = buildCeremonyAwards({
    titles: [],
    honors: [honor('mvp', 'central', 'a', 'giants'), honor('mvp', 'central', 'a', 'giants')],
  });
  assert.equal(twice.length, 1);
  assert.equal(twice[0]!.winners.length, 1);
});

test('the MVP-class honours get the fanfare, the rest the chime', () => {
  const awards = buildCeremonyAwards({
    titles: [title('hits', '最多安打', 'central', 'h', 'giants', '180')],
    honors: [
      honor('mvp', 'central', 'm', 'giants'),
      honor('rookieOfYear', 'central', 'r', 'giants'),
      honor('sawamura', 'central', 's', 'giants'),
      honor('climaxMvp', 'central', 'cs', 'giants'),
    ],
  });
  assert.deepEqual(
    awards.map((award) => [award.label, ceremonyCue(award)]),
    [
      ['MVP', 'fanfare'],
      ['新人王', 'chime'],
      ['CSファイナルMVP', 'chime'],
      ['最多安打', 'chime'],
      ['沢村賞', 'fanfare'],
    ],
  );
});

test('an award stays longer the more names it reads, up to a limit', () => {
  const winners = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      playerId: String(index),
      playerName: `選手${index}`,
      teamKey: 'giants' as const,
      detail: '',
    }));
  assert.equal(ceremonyStepMs({ winners: winners(1) }), CEREMONY_STEP_MS);
  assert.equal(ceremonyStepMs({ winners: winners(2) }), CEREMONY_STEP_MS + 200);
  assert.equal(ceremonyStepMs({ winners: winners(30) }), CEREMONY_STEP_MAX_MS);
  assert.equal(ceremonyWinnersLine({ winners: winners(2) }), '選手0・選手1');
  assert.equal(ceremonyWinnersLine({ winners: winners(10) }), '10名');
});

test('the closing line-up keeps one shelf per section in the order called', () => {
  const awards = buildCeremonyAwards({
    titles: [title('saves', '最多セーブ', 'pacific', 'sv', 'hawks', '40')],
    honors: [
      honor('mvp', 'central', 'cm', 'giants'),
      honor('mvp', 'pacific', 'pm', 'hawks'),
      honor('japanSeriesMvp', 'pacific', 'js', 'hawks'),
    ],
    ownTeam: 'giants',
  });
  const shelves = ceremonyShelves(awards);
  assert.deepEqual(
    shelves.map((shelf) => [shelf.label, shelf.awards.map((award) => award.label)]),
    [
      ['セ・リーグ', ['MVP']],
      ['パ・リーグ', ['MVP', '最多セーブ']],
      ['NPB', ['日本シリーズMVP']],
    ],
  );
});

test('positions sort in scorecard order, unknown ones last', () => {
  assert.deepEqual(
    sortByPosition([
      { position: '指名打者' },
      { position: '捕手' },
      {},
      { position: '投手' },
      { position: '外野手' },
    ]).map((record) => record.position),
    ['投手', '捕手', '外野手', '指名打者', undefined],
  );
});

test('an entrance is remembered once, the oldest forgotten past the limit', () => {
  assert.deepEqual(rememberSeen(['a', 'b'], 'c'), ['a', 'b', 'c']);
  assert.deepEqual(rememberSeen(['a', 'b'], 'a'), ['b', 'a']);
  assert.deepEqual(rememberSeen(['a', 'b', 'c'], 'd', 3), ['b', 'c', 'd']);
  assert.deepEqual(parseSeen(['x', 3, null, 'y']), ['x', 'y']);
  assert.deepEqual(parseSeen('broken'), []);
  assert.equal(hallSeenKey('w1', 'p9'), 'w1:hall:p9');
  assert.equal(retiredSeenKey('w1', 'giants', 3), 'w1:retired:giants:3');
});
