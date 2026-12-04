import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseArguments,
  pooledSeasonEvaluation,
  ROLLING_TAIL_METRICS,
  rollingTailEvaluation,
} from '../scripts/franchise-drift';

test('the drift diagnostic runs several worlds by default and still takes a single seed', () => {
  assert.deepEqual(parseArguments([]).seeds, [20260724, 202, 505, 808]);
  assert.deepEqual(parseArguments(['--seed', '7']).seeds, [7]);
  assert.deepEqual(parseArguments(['--seeds', '11, 12,13', '--years', '4']), {
    startYear: 2026,
    years: 4,
    seeds: [11, 12, 13],
    output: 'baseline/franchise-drift.json',
    winter: 'game',
  });
  // The winter is run as the game runs it unless asked otherwise.
  assert.equal(parseArguments(['--winter', 'off']).winter, 'off');
  assert.equal(parseArguments(['--winter', 'user-only']).winter, 'user-only');
  assert.throws(() => parseArguments(['--winter', 'cpu']), /one of game, user-only, off/);
  assert.throws(() => parseArguments(['--seeds', '1,1']), /twice/);
  assert.throws(() => parseArguments(['--seeds', '1,x']), /positive integer/);
  assert.throws(() => parseArguments(['--seeds']), /requires a value/);
});

const tailSeason = (homeRuns40Plus: number) => ({
  homeRuns30Plus: 5,
  homeRuns40Plus,
  battingAverage300PlusCount: 9,
  runsBattedIn100Plus: 3,
  era200MinusCount: 4,
  errorsPerTeam: 80,
});

test('whole-number tail counts are judged on rolling means, not season by season', () => {
  // A 40-HR hitter in only some seasons: most single seasons have none, yet every five-year
  // stretch averages inside the target range.
  const seasons = [0, 0, 2, 0, 1, 0, 0, 2].map(tailSeason);
  const evaluation = rollingTailEvaluation(seasons, 5);
  assert.equal(evaluation.windowYears, 5);
  assert.deepEqual(evaluation.metrics.homeRuns40Plus, {
    passedWindows: 4,
    totalWindows: 4,
    windowMeans: [0.6, 0.6, 0.6, 0.6],
  });
  assert.deepEqual(Object.keys(evaluation.metrics), [...ROLLING_TAIL_METRICS]);

  const drought = rollingTailEvaluation([0, 0, 0, 0, 0, 1].map(tailSeason), 5);
  assert.equal(drought.metrics.homeRuns40Plus.passedWindows, 1);
  assert.equal(drought.metrics.homeRuns40Plus.totalWindows, 2);

  // A run shorter than the window is judged as one window.
  const short = rollingTailEvaluation([1, 2].map(tailSeason), 5);
  assert.equal(short.windowYears, 2);
  assert.equal(short.metrics.homeRuns40Plus.totalWindows, 1);
});

test('pooled means cover every season of every world', () => {
  const pooled = pooledSeasonEvaluation([
    { homeRuns: 1000, homeRuns40Plus: 0, label: 'ignored' },
    { homeRuns: 1200, homeRuns40Plus: 2, label: 'ignored' },
  ]);
  assert.equal(pooled.seasons, 2);
  assert.deepEqual(pooled.means, { homeRuns: 1100, homeRuns40Plus: 1 });
  assert.equal(pooled.targetEvaluation.comparison.homeRuns.passed, true);
});
