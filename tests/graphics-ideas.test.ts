import assert from 'node:assert/strict';
import test from 'node:test';

import { newspaperFront } from '../src/components/newspaper/newspaperLayout';
import {
  derivePortraitTraits,
  jerseyPatternFor,
} from '../src/components/widgets/playerPortraitModel';
import { ballparkFor, BALLPARKS, CENTRAL, PACIFIC } from '../src/data';
import { initTeams } from '../src/engine';
import type { NarrativeArticle } from '../src/narrative/types';

test('every club has a dedicated home ballpark theme and valid field geometry', () => {
  const allTeams = [...CENTRAL, ...PACIFIC];
  assert.equal(allTeams.length, 12);
  const names = new Set<string>();
  for (const key of allTeams) {
    const park = ballparkFor(key);
    assert.equal(park, BALLPARKS[key]);
    assert.ok(park.name.length > 0);
    names.add(park.name);
    assert.ok(park.fairPath.startsWith('M 50 92 L 0'));
    assert.ok(park.fairPath.endsWith('Z'));
    assert.ok(park.fencePath.startsWith('M 0'));
  }
  assert.equal(names.size, 12, 'all 12 clubs have distinct ballpark names');
});

test('procedural player portrait traits are deterministic and assign role-appropriate numbers', () => {
  const roster = initTeams().tigers;
  const starter = roster.pitchers.find((p) => p.role === '先発') ?? roster.pitchers[0]!;
  const first = derivePortraitTraits(starter, 'tigers');
  const second = derivePortraitTraits(starter, 'tigers');
  assert.deepEqual(first, second);
  assert.equal(first.pattern, 'pinstripe');
  assert.equal(jerseyPatternFor('giants'), 'piping');
  assert.equal(jerseyPatternFor('hawks'), 'shoulder');

  const devPlayer = { ...starter, id: 'dev-test-99', isDev: true };
  const devTraits = derivePortraitTraits(devPlayer, 'tigers');
  const num = Number(devTraits.numberText);
  assert.ok(num >= 120 && num < 160, `development players receive 3-digit numbers, got ${num}`);
});

test('newspaper layout chooses dramatic action photo variants per story kind', () => {
  const base: NarrativeArticle = {
    id: 'test:1',
    generatorVersion: 2,
    kind: 'pennantClinch',
    year: 2026,
    publishedAt: '2026-09-18',
    asOfDate: '2026-09-18',
    viewMode: 'archival',
    headline: '阪神、2026年セ・リーグ優勝',
    teamKeys: ['tigers'],
    playerIds: [],
    segments: [{ class: 'FACTUAL', text: '優勝を決めた。', factRefs: [] }],
    factRefs: [],
  };

  assert.equal(newspaperFront(base).image, 'pennantToss');
  assert.equal(newspaperFront({ ...base, kind: 'championship' }).image, 'celebration');
  assert.equal(
    newspaperFront({
      ...base,
      kind: 'achievement',
      headline: '【快挙】佐藤 健太、ノーヒットノーラン達成',
    }).image,
    'noHitter',
  );
  assert.equal(
    newspaperFront({
      ...base,
      kind: 'achievement',
      headline: '【メモリアル】高橋 翔太、通算400本塁打',
    }).image,
    'walkoff',
  );
});
