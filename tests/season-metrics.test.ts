import assert from 'node:assert/strict';
import test from 'node:test';

import { createBatterStats, createPitcherStats } from '../src/engine';
import { babip, earnedRunAverage, eraUnderTwoCount, lineBabip } from '../scripts/season-metrics';

test('BABIP counts sacrifice flies as balls in play: (H - HR) / (AB - K - HR + SF)', () => {
  const batter = { ...createBatterStats('打者'), ab: 500, h: 150, hr: 20, k: 100, sf: 5 };
  assert.equal(lineBabip(batter), 130 / 385);
  // Pooled over the lines, not a mean of each batter's BABIP.
  const other = { ...createBatterStats('控え'), ab: 100, h: 20, hr: 0, k: 30, sf: 0 };
  assert.equal(babip([batter, other]), 150 / 455);
  assert.equal(babip([]), 0);
});

test('an ERA of exactly 2.00 is not under 2.00', () => {
  const pitcher = (er: number, ip3: number) => ({ ...createPitcherStats('投手'), er, ip3 });
  // 180 innings: 40 earned runs is 2.00, 39 is 1.95, 41 is 2.05.
  assert.equal(earnedRunAverage(pitcher(40, 540)), 2);
  assert.equal(eraUnderTwoCount([pitcher(40, 540), pitcher(39, 540), pitcher(41, 540)]), 1);
});
