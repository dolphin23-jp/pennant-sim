import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  GameBoxScore,
  PostseasonResults,
  SeriesGame,
  SeriesResult,
  TeamKey,
} from '../src/engine';
import {
  championLead,
  gameOutcomeFor,
  ownPostseasonFate,
  seriesRecord,
  seriesRecordText,
} from '../src/state/postseasonView';

function game(n: number, home: TeamKey, away: TeamKey, hs: number, as: number): SeriesGame {
  return {
    id: `postseason:2026-10-10:${home}:${away}:${n}`,
    game: n,
    date: `2026-10-${String(9 + n).padStart(2, '0')}`,
    home,
    away,
    homeScore: hs,
    awayScore: as,
    winner: hs === as ? null : hs > as ? home : away,
    box: {} as GameBoxScore,
  };
}

/** A series from its games; the leader's advantage win is added to `first`. */
function series(first: TeamKey, second: TeamKey, games: SeriesGame[], advantage = 0): SeriesResult {
  const firstWins = advantage + games.filter((entry) => entry.winner === first).length;
  const secondWins = games.filter((entry) => entry.winner === second).length;
  return {
    first,
    second,
    firstWins,
    secondWins,
    winner: firstWins >= secondWins ? first : second,
    games,
    narrativeEvents: [],
  };
}

// Central: tigers 1st, giants 2nd, carp 3rd. Pacific: eagles, marines, fighters.
const centralFirst = series('giants', 'carp', [
  game(1, 'giants', 'carp', 4, 4),
  game(2, 'carp', 'giants', 3, 5),
  game(3, 'giants', 'carp', 2, 5),
  game(4, 'carp', 'giants', 3, 5),
]);
const centralFinal = series(
  'tigers',
  'giants',
  [
    game(1, 'tigers', 'giants', 1, 0),
    game(2, 'giants', 'tigers', 6, 5),
    game(3, 'tigers', 'giants', 3, 2),
    game(4, 'giants', 'tigers', 2, 3),
  ],
  1,
);
const pacificFirst = series('marines', 'fighters', [
  game(1, 'marines', 'fighters', 1, 0),
  game(2, 'fighters', 'marines', 0, 9),
]);
const pacificFinal = series(
  'eagles',
  'marines',
  [
    game(1, 'eagles', 'marines', 3, 2),
    game(2, 'marines', 'eagles', 1, 3),
    game(3, 'eagles', 'marines', 3, 2),
  ],
  1,
);
const japanSeries = series('tigers', 'eagles', [
  game(1, 'tigers', 'eagles', 2, 3),
  game(2, 'eagles', 'tigers', 2, 1),
  game(3, 'tigers', 'eagles', 4, 0),
  game(4, 'eagles', 'tigers', 5, 3),
  game(5, 'tigers', 'eagles', 1, 8),
]);
const results: PostseasonResults = {
  centralFirst,
  centralFinal,
  pacificFirst,
  pacificFinal,
  japanSeries,
};

test('series records count the advantage win and ties', () => {
  assert.deepEqual(seriesRecord(centralFirst, 'giants'), { wins: 2, losses: 1, ties: 1 });
  assert.equal(seriesRecordText(centralFirst, 'carp'), '1勝2敗1分');
  // The leader's advantage is a win for it and a loss for the challenger.
  assert.equal(seriesRecordText(centralFinal, 'tigers'), '4勝1敗');
  assert.equal(seriesRecordText(centralFinal, 'giants'), '1勝4敗');
});

test('game outcomes are read from the given club', () => {
  const tie = centralFirst.games[0]!;
  const loss = centralFirst.games[2]!;
  assert.equal(gameOutcomeFor(tie, 'giants'), 'tie');
  assert.equal(gameOutcomeFor(loss, 'giants'), 'loss');
  assert.equal(gameOutcomeFor(loss, 'carp'), 'win');
  assert.equal(gameOutcomeFor(loss, 'tigers'), null);
  assert.equal(gameOutcomeFor(loss, null), null);
});

test('the header lead names the champion and its Japan Series', () => {
  assert.deepEqual(championLead(results), {
    headline: '日本一：東北楽天ゴールデンイーグルス',
    detail: '（日本シリーズ 4勝1敗 vs 阪神）',
  });
});

const line = (fate: { headline: string; detail?: string }) => fate.headline + (fate.detail ?? '');

test("the user's line says where the club starts and how far it went", () => {
  const waiting = ownPostseasonFate(null, 'giants', 2, 'carp');
  assert.equal(waiting.tone, 'waiting');
  assert.equal(
    line(waiting),
    '巨人：レギュラーシーズン2位。CSファーストステージで広島と対戦します',
  );
  assert.equal(
    line(ownPostseasonFate(null, 'tigers', 1)),
    '阪神：リーグ優勝。CSファイナルステージから登場します（1勝のアドバンテージ）',
  );
  // Out of the top three: the same line before and after the games.
  for (const done of [null, results]) {
    const out = ownPostseasonFate(done, 'baystars', 4);
    assert.equal(out.tone, 'out');
    assert.equal(line(out), 'DeNA：レギュラーシーズン4位（ポストシーズン進出ならず）');
  }
  const champion = ownPostseasonFate(results, 'eagles', 1);
  assert.equal(champion.tone, 'champion');
  assert.equal(champion.headline, '楽天：日本一');
  assert.equal(champion.detail, '（CSファイナル 4勝0敗・日本シリーズ 4勝1敗）');
  const runnerUp = ownPostseasonFate(results, 'tigers', 1);
  assert.equal(runnerUp.tone, 'advanced');
  assert.equal(line(runnerUp), '阪神：日本シリーズ敗退（楽天に1勝4敗）');
  const finalStage = ownPostseasonFate(results, 'giants', 2);
  assert.equal(finalStage.tone, 'eliminated');
  assert.equal(
    line(finalStage),
    '巨人：CSファイナルステージ敗退（阪神に1勝4敗、アドバンテージ1勝を含む）',
  );
  assert.equal(
    line(ownPostseasonFate(results, 'fighters', 3)),
    '日本ハム：CSファーストステージ敗退（ロッテに0勝2敗）',
  );
});

test('a champion from the First Stage has its whole road in the line', () => {
  const giantsFinal = series(
    'tigers',
    'giants',
    [
      game(1, 'tigers', 'giants', 0, 1),
      game(2, 'giants', 'tigers', 6, 5),
      game(3, 'tigers', 'giants', 2, 3),
      game(4, 'giants', 'tigers', 4, 3),
    ],
    1,
  );
  const giantsJapan = series('giants', 'eagles', [
    game(1, 'giants', 'eagles', 3, 2),
    game(2, 'eagles', 'giants', 2, 5),
    game(3, 'giants', 'eagles', 4, 4),
    game(4, 'eagles', 'giants', 1, 3),
    game(5, 'giants', 'eagles', 8, 1),
  ]);
  const fate = ownPostseasonFate(
    { ...results, centralFinal: giantsFinal, japanSeries: giantsJapan },
    'giants',
    2,
  );
  assert.equal(fate.tone, 'champion');
  assert.equal(
    line(fate),
    '巨人：日本一（CSファースト 2勝1敗1分・CSファイナル 4勝1敗・日本シリーズ 4勝0敗1分）',
  );
});
