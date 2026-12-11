import assert from 'node:assert/strict';
import test from 'node:test';

import { formatManYen } from '../src/engine/contracts';
import {
  reelTurns,
  salaryGlyphs,
  salaryTrend,
  signatureLayout,
  slotReel,
  tradeSides,
  tradeSummary,
} from '../src/components/widgets/ceremonyModel';
import { uniformName } from '../src/components/widgets/uniformName';

test('the uniform carries the family name alone', () => {
  assert.equal(uniformName('山田 太郎'), '山田');
  assert.equal(uniformName('山田　太郎'), '山田');
  assert.equal(uniformName('スミス・ジョン'), 'スミス');
  assert.equal(uniformName('  イチロー  '), 'イチロー');
  assert.equal(uniformName('ジョンソン マイケル'), 'ジョンソン');
});

test('a signature is written a square per character, the space a short gap', () => {
  const layout = signatureLayout('山田 太郎');
  assert.deepEqual(
    layout.glyphs.map((glyph) => [glyph.char, glyph.x, glyph.advance]),
    [
      ['山', 0, 1],
      ['田', 1, 1],
      ['太', 2.5, 1],
      ['郎', 3.5, 1],
    ],
  );
  assert.equal(layout.width, 4.5);
  // The pen moves evenly: each character's share of the time is its share of the width.
  assert.equal(layout.glyphs[0]?.start, 0);
  assert.equal(layout.glyphs[2]?.start, 2.5 / 4.5);
  const last = layout.glyphs[3]!;
  assert.ok(Math.abs(last.start + last.span - 1) < 1e-9);
});

test('a signature in kana and Latin letters keeps the pen on the strokes', () => {
  const kana = signatureLayout('スミス ジョン');
  assert.equal(kana.glyphs.length, 6);
  assert.equal(kana.width, 6.5);
  const latin = signatureLayout('Ri');
  assert.equal(latin.width, 1.2);
  assert.deepEqual(
    latin.glyphs.map((glyph) => glyph.x),
    [0, 0.6],
  );
  assert.deepEqual(signatureLayout('  ').glyphs, []);
  assert.equal(signatureLayout('').width, 0);
});

test('a salary splits into reels for the digits and the units between them', () => {
  assert.deepEqual(salaryGlyphs('1億2000万円'), [
    { kind: 'digit', digit: 1, column: 0 },
    { kind: 'text', text: '億' },
    { kind: 'digit', digit: 2, column: 1 },
    { kind: 'digit', digit: 0, column: 2 },
    { kind: 'digit', digit: 0, column: 3 },
    { kind: 'digit', digit: 0, column: 4 },
    { kind: 'text', text: '万円' },
  ]);
  // Below 1億 the 万 are grouped (「8,500万円」): the separator stands still like a unit.
  assert.deepEqual(salaryGlyphs('8,500万円'), [
    { kind: 'digit', digit: 8, column: 0 },
    { kind: 'text', text: ',' },
    { kind: 'digit', digit: 5, column: 1 },
    { kind: 'digit', digit: 0, column: 2 },
    { kind: 'digit', digit: 0, column: 3 },
    { kind: 'text', text: '万円' },
  ]);
});

test('the reels put formatManYen back together, units and all', () => {
  for (const value of [450, 8500, 10000, 12000, 31500, 100000]) {
    const text = formatManYen(value);
    const rebuilt = salaryGlyphs(text)
      .map((glyph) => (glyph.kind === 'digit' ? String(glyph.digit) : glyph.text))
      .join('');
    assert.equal(rebuilt, text);
  }
});

test('a renewal is a raise, a cut or the same pay', () => {
  assert.equal(salaryTrend(3000, 4500), 'up');
  assert.equal(salaryTrend(4500, 3000), 'down');
  assert.equal(salaryTrend(1200, 1200), 'same');
});

test('each reel spins whole turns and stops on its digit, longer to the right', () => {
  const first = slotReel(7, 0);
  assert.equal(first.cells.length, reelTurns(0) * 10 + 8);
  assert.equal(first.stop, first.cells.length - 1);
  assert.equal(first.cells[first.stop], 7);
  assert.deepEqual(first.cells.slice(0, 10), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  const zero = slotReel(0, 2);
  assert.equal(zero.cells[zero.stop], 0);
  assert.equal(zero.stop, reelTurns(2) * 10);

  assert.ok(reelTurns(1) > reelTurns(0));
  assert.equal(reelTurns(9), reelTurns(4));
  assert.equal(slotReel(12, 0).cells.at(-1), 9);
});

test('a trade crosses as the user sees it: sent away, received, and the cash', () => {
  const offer = {
    give: [{ name: '佐藤 一郎' }],
    receive: [{ name: '鈴木 二郎' }, { name: '高橋 三郎' }],
    cash: -5000,
  };
  const sides = tradeSides(offer);
  // formatManYen groups the 万 with the locale's separator (「5,000万円」).
  const cash = `金銭${formatManYen(5000)}`;
  assert.deepEqual(sides.outgoing, { players: ['鈴木 二郎', '高橋 三郎'], cash });
  assert.deepEqual(sides.incoming, { players: ['佐藤 一郎'], cash: null });
  assert.equal(
    tradeSummary('阪神タイガース', sides),
    `阪神タイガースとのトレードが成立しました。放出：鈴木 二郎・高橋 三郎・${cash}。獲得：佐藤 一郎。`,
  );

  const forCash = tradeSides({ give: [], receive: [{ name: '田中 四郎' }], cash: 10000 });
  assert.deepEqual(forCash.incoming, { players: [], cash: '金銭1億円' });
  assert.match(tradeSummary('巨人', forCash), /獲得：金銭1億円。$/);
  assert.match(
    tradeSummary('巨人', tradeSides({ give: [], receive: [], cash: 0 })),
    /放出：なし。獲得：なし。/,
  );
});
