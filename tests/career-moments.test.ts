import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  ENVELOPE_SEAL,
  INAUGURATION_FLASHES,
  INAUGURATION_WORLDS_KEPT,
  MANAGER_NUMBER,
  dismissalKey,
  envelopeSealBox,
  inaugurationQuote,
  inauguratedWorlds,
  jerseyHonourLine,
  keepsakeDate,
  keepsakeFromMark,
  keepsakeFromNotice,
  keepsakeShelfKey,
  rememberInauguration,
  retirementTotals,
  shelfOrder,
  splitMarkLabel,
} from '../src/components/widgets/careerMoments';
import { firstCareerMarkLabel } from '../src/engine/careerMilestones';
import { createBatterStats, createPitcherStats } from '../src/engine/stats';
import type { FirstCareerMark, FirstCareerMarkKind } from '../src/engine/types';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const KINDS: FirstCareerMarkKind[] = ['firstHit', 'firstHr', 'firstWin', 'firstSave'];
const SCOPES: Array<FirstCareerMark['scope']> = [undefined, 'pro', 'npb', 'return'];

/* --- J1 Keepsake balls ------------------------------------------------------- */

test('a ball is dated the way it is written by hand', () => {
  assert.equal(keepsakeDate('2026-04-03'), '2026.4.3');
  assert.equal(keepsakeDate('2031-10-12'), '2031.10.12');
  assert.equal(keepsakeDate(' 2026-07-09 '), '2026.7.9');
  // Anything that is not a date is written as it is; nothing is written for nothing.
  assert.equal(keepsakeDate('開幕戦'), '開幕戦');
  assert.equal(keepsakeDate(''), '');
  assert.equal(keepsakeDate(undefined), '');
});

test('a mark is written on its ball with the same name the game gives it', () => {
  for (const kind of KINDS) {
    for (const scope of SCOPES) {
      const writing = keepsakeFromMark({ kind, scope, date: '2026-05-01' });
      assert.equal(writing.label, firstCareerMarkLabel({ kind, scope }));
      assert.equal(`${writing.prefix}${writing.suffix}`, writing.label);
      assert.equal(writing.kind, kind);
      assert.equal(writing.date, '2026.5.1');
    }
  }
  assert.deepEqual(keepsakeFromMark({ kind: 'firstHr', scope: 'npb', date: '2026-06-14' }), {
    kind: 'firstHr',
    label: '来日初本塁打',
    prefix: '来日',
    suffix: '初本塁打',
    date: '2026.6.14',
  });
});

test('a mark name splits into its scope and the first itself', () => {
  assert.deepEqual(splitMarkLabel('日本復帰後初勝利', 'firstWin'), {
    prefix: '日本復帰後',
    suffix: '初勝利',
  });
  assert.deepEqual(splitMarkLabel('プロ初セーブ', 'firstSave'), {
    prefix: 'プロ',
    suffix: '初セーブ',
  });
  // A name that does not end in the kind's first is read as a career first.
  assert.deepEqual(splitMarkLabel('なにか', 'firstHit'), { prefix: 'プロ', suffix: '初安打' });
});

test('a first-mark notice carries the same ball as the mark it announces', () => {
  for (const kind of KINDS) {
    for (const scope of SCOPES) {
      const mark = { kind, scope, date: '2027-08-21' };
      // The notice as runtime.ts builds it.
      const notice = {
        id: `firstmark:p-123:${kind}`,
        title: `祝・山田 太郎が${firstCareerMarkLabel(mark)}！`,
        date: mark.date,
      };
      assert.deepEqual(keepsakeFromNotice(notice), keepsakeFromMark(mark));
    }
  }
});

test('a first-mark notice without a readable title still gets a career first', () => {
  assert.deepEqual(
    keepsakeFromNotice({ id: 'firstmark:p-9:firstWin', title: 'お知らせ', date: '2026-04-11' }),
    { kind: 'firstWin', label: 'プロ初勝利', prefix: 'プロ', suffix: '初勝利', date: '2026.4.11' },
  );
  // A title naming another kind of first is not trusted over the id.
  assert.equal(
    keepsakeFromNotice({ id: 'firstmark:p-9:firstHit', title: '祝・選手がプロ初本塁打！' })?.label,
    'プロ初安打',
  );
  assert.equal(keepsakeFromNotice({ id: 'firstmark:p-9:firstHit' })?.date, '');
});

test('only first-mark notices are keepsakes', () => {
  for (const id of [
    'mmvp:2026:5月:central:bat',
    'firstmark',
    'firstmark:p-1',
    'firstmark::firstHit',
    'firstmark:p-1:firstSteal',
    'firstmark:p-1:toString',
    'milestone:p-1:firstHit',
  ])
    assert.equal(keepsakeFromNotice({ id, title: '祝・選手がプロ初安打！' }), null, id);
});

test('the shelf keeps its balls in the order they were earned', () => {
  const marks = [
    { kind: 'firstSave', date: '2026-06-02' },
    { kind: 'firstHr', date: '2026-04-10' },
    { kind: 'firstHit', date: '2026-04-10' },
    { kind: 'firstWin', date: '2026-04-01' },
  ] as const;
  assert.deepEqual(
    shelfOrder(marks).map((mark) => mark.kind),
    ['firstWin', 'firstHit', 'firstHr', 'firstSave'],
  );
  // The marks themselves are left as they were.
  assert.equal(marks[0].kind, 'firstSave');
});

test('a new ball on the shelf brings its entrance back once', () => {
  assert.equal(keepsakeShelfKey('w1', 'p1', 2), 'w1:keepsakes:p1:2');
  assert.notEqual(keepsakeShelfKey('w1', 'p1', 2), keepsakeShelfKey('w1', 'p1', 3));
  assert.notEqual(keepsakeShelfKey('w1', 'p1', 2), keepsakeShelfKey('w2', 'p1', 2));
  assert.notEqual(keepsakeShelfKey('w1', 'p1', 2), keepsakeShelfKey('w1', 'p2', 2));
});

/* --- J3 Retirement ceremony -------------------------------------------------- */

test("a batter's ceremony counts up games, hits, home runs and RBI", () => {
  const stats = { ...createBatterStats('打者'), g: 1820, ab: 6400, h: 1903, hr: 312, rbi: 1088 };
  const totals = retirementTotals(stats);
  assert.ok(totals);
  assert.deepEqual(
    totals.figures.map((figure) => [figure.label, figure.value]),
    [
      ['試合', 1820],
      ['安打', 1903],
      ['本塁打', 312],
      ['打点', 1088],
    ],
  );
  assert.deepEqual(totals.rate, { label: '通算打率', text: '.297' });
  assert.equal(totals.spoken, '通算1820試合、1903安打、312本塁打、1088打点、打率.297');
});

test("a pitcher's ceremony counts saves, or hold points for a set-up arm with more of them", () => {
  const closer = {
    ...createPitcherStats('投手'),
    g: 640,
    w: 41,
    l: 38,
    sv: 284,
    hld: 60,
    rw: 12,
    k: 702,
    ip3: 2100,
    er: 180,
  };
  const closing = retirementTotals(closer);
  assert.ok(closing);
  assert.deepEqual(
    closing.figures.map((figure) => figure.label),
    ['登板', '勝利', 'セーブ', '奪三振'],
  );
  assert.equal(closing.figures[2]!.value, 284);
  assert.deepEqual(closing.rate, { label: '通算防御率', text: '2.31' });
  assert.equal(closing.spoken, '通算640登板、41勝38敗、284セーブ、702奪三振、防御率2.31');

  const setUp = { ...closer, sv: 20, hld: 210, rw: 30 };
  const holding = retirementTotals(setUp);
  assert.ok(holding);
  assert.equal(holding.figures[2]!.label, 'ホールドポイント');
  assert.equal(holding.figures[2]!.value, 240);
  assert.match(holding.spoken, /240ホールドポイント/);

  // No innings: no rate to state.
  const none = retirementTotals({ ...createPitcherStats('投手'), g: 1 });
  assert.equal(none?.rate.text, '-.--');
  assert.equal(retirementTotals(undefined), null);
});

test('a retired or qualifying number is named under the totals', () => {
  assert.equal(
    jerseyHonourLine({ kind: 'retired', number: 8, reason: '通算2000安打' }),
    '背番号8は永久欠番に（通算2000安打）',
  );
  assert.equal(
    jerseyHonourLine({ kind: 'eligible', number: 18, reason: '通算200勝' }),
    '背番号18は永久欠番の資格を満たしています（通算200勝）',
  );
  assert.equal(jerseyHonourLine({ kind: 'retired', number: 1, reason: '' }), '背番号1は永久欠番に');
});

/* --- K1 Inauguration press conference --------------------------------------- */

test('the new manager holds up the manager’s number', () => {
  assert.equal(MANAGER_NUMBER, 77);
});

test('each world has its inauguration once, and the list stays bounded', () => {
  assert.deepEqual(inauguratedWorlds(['w1', 3, null, 'w2']), ['w1', 'w2']);
  assert.deepEqual(inauguratedWorlds('w1'), []);
  assert.deepEqual(inauguratedWorlds(undefined), []);

  let list: string[] = [];
  list = rememberInauguration(list, 'w1');
  list = rememberInauguration(list, 'w2');
  list = rememberInauguration(list, 'w1');
  assert.deepEqual(list, ['w2', 'w1']);

  for (let index = 0; index < INAUGURATION_WORLDS_KEPT + 5; index += 1)
    list = rememberInauguration(list, `world-${index}`);
  assert.equal(list.length, INAUGURATION_WORLDS_KEPT);
  assert.equal(list.at(-1), `world-${INAUGURATION_WORLDS_KEPT + 4}`);
  assert.ok(!list.includes('w1'));
});

test("the new manager's words follow the owner's goal", () => {
  const goals = ['リーグ優勝', 'CS進出', 'Aクラス入り', '4位以上', '最下位脱出'];
  const quotes = goals.map(inaugurationQuote);
  assert.equal(new Set(quotes).size, goals.length);
  assert.match(inaugurationQuote('リーグ優勝'), /リーグ優勝/);
  assert.match(inaugurationQuote('最下位脱出'), /最下位脱出/);
  const fallback = inaugurationQuote(null);
  assert.ok(fallback.length > 0);
  assert.ok(!quotes.includes(fallback));
  assert.equal(inaugurationQuote(undefined), fallback);
  assert.equal(inaugurationQuote('未知の目標'), fallback);
});

test('the flashes fire from inside the press room as an uneven volley', () => {
  assert.ok(INAUGURATION_FLASHES.length >= 8);
  for (const [x, y, delay, every] of INAUGURATION_FLASHES) {
    assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100);
    assert.ok(delay >= 0 && every >= 1000);
  }
  assert.ok(new Set(INAUGURATION_FLASHES.map((flash) => flash[3])).size > 4);
});

/* --- K2 Sealed offers -------------------------------------------------------- */

test("the crest's seal sits exactly on the envelope picture's wax", () => {
  const box = envelopeSealBox();
  assert.equal(box.width, ENVELOPE_SEAL.size);
  assert.equal(box.left, 40.47);
  assert.equal(box.top, 52.83);
  assert.equal(box.height, 27.55);
  // The box's centre is the wax's centre.
  assert.ok(Math.abs(box.left + box.width / 2 - ENVELOPE_SEAL.x) < 0.01);
  assert.ok(Math.abs(box.top + box.height / 2 - ENVELOPE_SEAL.y) < 0.01);
  // A circle: as tall in pixels as it is wide.
  assert.ok(Math.abs(box.height / ENVELOPE_SEAL.aspect - box.width) < 0.01);
  // The picture, scaled so the box shows only the seal, is placed so the seal lands in it.
  assert.equal(box.backgroundSize.x, 520.83);
  assert.equal(box.backgroundSize.y, 362.96);
  assert.equal(box.backgroundPosition.x, 50.09);
  assert.equal(box.backgroundPosition.y, 72.93);
});

test('each dismissal is remembered on its own', () => {
  assert.equal(dismissalKey({ year: 2029, teamKey: 'carp' }), '2029:carp');
  assert.notEqual(
    dismissalKey({ year: 2029, teamKey: 'carp' }),
    dismissalKey({ year: 2030, teamKey: 'carp' }),
  );
});

/* --- Stylesheet -------------------------------------------------------------- */

test('every career-moment animation stands still when effects are reduced', () => {
  const css = readFileSync(join(root, 'src/styles/career-moments.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  const firstReduced = css.indexOf(":root[data-effects='reduced']");
  assert.ok(firstReduced > 0);
  const main = css.slice(0, firstReduced);
  const reduced = css.slice(firstReduced);
  const media = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  const animated = new Set<string>();
  for (const block of main.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/\banimation(?:-name)?\s*:/.test(block[2]!)) continue;
    if (/\banimation\s*:\s*none\s*;/.test(block[2]!)) continue;
    for (const selector of block[1]!.split(',')) animated.add(selector.trim());
  }
  assert.ok(animated.size >= 20);
  for (const selector of animated) {
    assert.ok(
      reduced.includes(`:root[data-effects='reduced'] ${selector}`),
      `${selector} is still under data-effects='reduced'`,
    );
    assert.ok(media.includes(selector), `${selector} is still under prefers-reduced-motion`);
  }
  // The guards stop transitions too, and say so explicitly.
  assert.match(reduced, /animation:\s*none;\s*transition:\s*none;/);
  assert.match(media, /animation:\s*none;\s*transition:\s*none;/);
});

test('nothing in the career moments loops except on transform and opacity', () => {
  const css = readFileSync(join(root, 'src/styles/career-moments.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  const looping = new Set<string>();
  for (const declaration of css.matchAll(/animation\s*:\s*([^;]+);/g)) {
    if (!/\binfinite\b/.test(declaration[1]!)) continue;
    const name = declaration[1]!.trim().split(/\s+/)[0]!;
    looping.add(name);
  }
  for (const name of looping) {
    const body = css.slice(css.indexOf(`@keyframes ${name}`));
    const keyframes = body.slice(0, body.indexOf('\n}\n'));
    for (const prop of keyframes.matchAll(/^\s*([a-z-]+)\s*:/gm))
      assert.ok(['transform', 'opacity'].includes(prop[1]!), `${name} animates ${prop[1]}`);
  }
});

test('the career moments keep nothing in storage outside preferenceStore', () => {
  for (const file of [
    'src/components/widgets/Keepsake.tsx',
    'src/components/widgets/RetirementCeremony.tsx',
    'src/components/widgets/InaugurationCeremony.tsx',
    'src/components/widgets/OfferEnvelope.tsx',
    'src/components/widgets/JobOffersModal.tsx',
    'src/components/widgets/inauguration.ts',
    'src/components/widgets/careerMoments.ts',
  ]) {
    const source = readFileSync(join(root, file), 'utf8');
    assert.ok(
      !/localStorage|sessionStorage/.test(source),
      `${file} stores through preferenceStore`,
    );
  }
});
