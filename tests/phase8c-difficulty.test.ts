// 8c 難易度 (7.3 #6): a change in the middle of a season is explained and asked first (the
// season then counts for no difficulty); before the first game or after the season's
// evaluation it costs nothing and asks nothing.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { ManagerSeason } from '../src/engine/management';
import {
  difficultyChangeConfirmation,
  difficultyChangeIsMidSeason,
} from '../src/state/difficultyChange';

const season = (played: number) => ({
  year: 2027,
  schedule: Array.from({ length: 4 }, (_, index) => ({ played: index < played })),
});

test('a change asks first only while the season is under way', () => {
  const unplayed = { season: season(0), manager: { history: [], difficulty: 'normal' as const } };
  const underWay = { season: season(2), manager: { history: [], difficulty: 'normal' as const } };
  const evaluated = {
    season: season(4),
    manager: {
      history: [{ year: 2027 } as ManagerSeason],
      difficulty: 'normal' as const,
    },
  };
  assert.equal(difficultyChangeIsMidSeason(unplayed), false);
  assert.equal(difficultyChangeIsMidSeason(underWay), true);
  assert.equal(difficultyChangeIsMidSeason(evaluated), false);

  assert.equal(difficultyChangeConfirmation(unplayed, 'hard'), null);
  assert.equal(difficultyChangeConfirmation(evaluated, 'hard'), null);
  // The same difficulty again is no change.
  assert.equal(difficultyChangeConfirmation(underWay, 'normal'), null);

  const asked = difficultyChangeConfirmation(underWay, 'hard');
  assert.ok(asked);
  assert.match(asked.title, /シーズン途中/);
  assert.match(asked.title, /きびしい/);
  // What it costs, and when each part applies.
  assert.match(asked.message, /2027年/);
  assert.match(asked.message, /茨の道の日本一/);
  assert.match(asked.message, /今季の終了時から/);
  assert.match(asked.message, /すぐに/);
});
