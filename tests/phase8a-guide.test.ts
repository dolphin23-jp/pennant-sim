// 8a: はじめてのガイド keeps its progress per save (by world), so a new game starts it
// afresh instead of 「済み」; doing a step ticks it as its button would.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GUIDE_WORLDS_KEPT,
  guideActions,
  guideSnapshot,
  setGuideWorld,
} from '../src/state/onboarding';
import { clearSessionPreferences, readJsonPreference } from '../src/state/preferenceStore';

test('each save has its own guide progress', () => {
  clearSessionPreferences();
  setGuideWorld('guide-a');
  guideActions.complete('game');
  guideActions.complete('lineup');
  assert.deepEqual(guideSnapshot().done, ['game', 'lineup']);

  // A new game: the guide starts again.
  setGuideWorld('guide-b');
  assert.deepEqual(guideSnapshot(), { dismissed: false, done: [] });
  guideActions.complete('news');
  guideActions.dismiss();

  // Back to the first save: its own progress, not dismissed.
  setGuideWorld('guide-a');
  assert.deepEqual(guideSnapshot(), { dismissed: false, done: ['game', 'lineup'] });
  setGuideWorld('guide-b');
  assert.deepEqual(guideSnapshot(), { dismissed: true, done: ['news'] });
});

test('a step done twice is ticked once, and nothing is kept on the title screen', () => {
  clearSessionPreferences();
  setGuideWorld('guide-c');
  guideActions.complete('squad');
  guideActions.complete('squad');
  assert.deepEqual(guideSnapshot().done, ['squad']);
  setGuideWorld(null);
  guideActions.complete('glossary');
  assert.deepEqual(guideSnapshot().done, []);
  setGuideWorld('guide-c');
  assert.deepEqual(guideSnapshot().done, ['squad']);
  guideActions.restart();
  assert.deepEqual(guideSnapshot(), { dismissed: false, done: [] });
});

test('only the latest saves are remembered', () => {
  clearSessionPreferences();
  for (let index = 0; index < GUIDE_WORLDS_KEPT + 3; index += 1) {
    setGuideWorld(`guide-many-${index}`);
    guideActions.complete('game');
  }
  const stored = readJsonPreference('pennant-sim:guide:v2') as Record<string, unknown>;
  assert.equal(Object.keys(stored).length, GUIDE_WORLDS_KEPT);
  assert.ok(!('guide-many-0' in stored), 'the oldest was let go');
  assert.ok(`guide-many-${GUIDE_WORLDS_KEPT + 2}` in stored);
});
