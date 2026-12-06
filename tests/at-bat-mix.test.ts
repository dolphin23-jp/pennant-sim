import assert from 'node:assert/strict';
import test from 'node:test';

import { AT_BAT_BALANCE, PITCHER_USAGE_BALANCE } from '../src/data';
import {
  homeRunPowerMultiplier,
  kneeSoftRatingDelta,
  pitcherContactEdge,
  shieldPitcherEdge,
  softRatingDelta,
} from '../src/engine';

test('soft rating delta keeps the strikeout softness as its default', () => {
  const strikeoutSoftness = PITCHER_USAGE_BALANCE.strikeoutTail.ratingDeltaSoftness;
  for (const rating of [20, 50, 75, 130])
    assert.equal(softRatingDelta(rating), softRatingDelta(rating, strikeoutSoftness));
  assert.equal(softRatingDelta(50), 0);
  assert.ok(softRatingDelta(80) > 0 && softRatingDelta(20) < 0);
  assert.equal(softRatingDelta(80), -softRatingDelta(20));
});

test('power keeps paying off at the top of the scale instead of saturating', () => {
  const { powerKnee, powerDeltaSoftness } = AT_BAT_BALANCE.homeRunOnFly;
  const marginal = (softness: number, low: number, high: number) =>
    softRatingDelta(high, softness) - softRatingDelta(low, softness);
  // With the shared strikeout softness a power point near 125 is worth under a fifth of one
  // near 55; power's own curve keeps it well above a third. 7d: power's curve is linear up
  // to its knee (120) and tapers above it (kneeSoftRatingDelta), in place of a softness
  // from 50, so that 30-homer seasons reach NPB's level; the same bound holds for it.
  assert.ok(marginal(45, 120, 130) / marginal(45, 50, 60) < 0.2);
  const powerCurve = (power: number) => kneeSoftRatingDelta(power, powerKnee, powerDeltaSoftness);
  assert.ok((powerCurve(130) - powerCurve(120)) / (powerCurve(60) - powerCurve(50)) > 0.4);

  let previous = 0;
  for (let power = 20; power <= 135; power += 5) {
    const multiplier = homeRunPowerMultiplier(power);
    assert.ok(multiplier > previous, `the curve must keep rising at ${power} power`);
    previous = multiplier;
  }
  // The clamp is a guard, not the shape of the curve: still unreached at 135.
  assert.ok(
    Math.log(homeRunPowerMultiplier(135)) < AT_BAT_BALANCE.homeRunOnFly.maximumPowerLogMultiplier,
  );
  assert.equal(homeRunPowerMultiplier(AT_BAT_BALANCE.homeRunOnFly.powerCurveReference), 1);
  assert.ok(homeRunPowerMultiplier(130) / homeRunPowerMultiplier(90) > 2.2);
});

test('the pitcher contact edge is neutral at the league reference', () => {
  const reference = AT_BAT_BALANCE.hitOnContact.pitcherContactReference;
  assert.ok(Math.abs(pitcherContactEdge(reference, reference, reference)) < 1e-12);
  // The three parts are averaged: trading velocity for breaking ball keeps the same edge.
  assert.ok(
    Math.abs(pitcherContactEdge(reference + 9, reference, reference - 9)) < 1e-12,
    'the stuff rating is the plain mean of velocity, movement and breaking ball',
  );
  const ace = pitcherContactEdge(80, 75, 80),
    fringe = pitcherContactEdge(40, 40, 45);
  assert.ok(ace > 0, 'better stuff takes hits away');
  assert.ok(fringe < 0, 'weaker stuff gives hits back');
  // A modest lever next to the 15-60% base hit rates: an ace removes about one point.
  assert.ok(ace > 0.005 && ace < 0.03, `ace edge ${ace}`);
});

test('speed and contact keep their full slope up to the knee and taper only above it', () => {
  const { topEndKnee, topEndSoftness } = AT_BAT_BALANCE.hitOnContact;
  const delta = (rating: number) => kneeSoftRatingDelta(rating, topEndKnee, topEndSoftness);
  for (const rating of [20, 40, 50, 60, 50 + topEndKnee]) assert.equal(delta(rating), rating - 50);
  let previous = delta(50 + topEndKnee),
    previousStep = 1;
  for (let rating = 51 + topEndKnee; rating <= 130; rating += 1) {
    const value = delta(rating),
      step = value - previous;
    assert.ok(step > 0, `still rising at ${rating}`);
    assert.ok(step <= previousStep + 1e-12, `diminishing returns at ${rating}`);
    previous = value;
    previousStep = step;
  }
  // A point `softness` past the knee is worth a quarter of one below it.
  const past = 50 + topEndKnee + topEndSoftness;
  assert.ok(Math.abs(delta(past + 0.001) - delta(past) - 0.00025) < 1e-6);
});

test('対エース○ cancels part of a pitcher edge but never turns it into a batter edge', () => {
  assert.equal(shieldPitcherEdge(0.2, 0), 0.2);
  assert.ok(Math.abs(shieldPitcherEdge(0.2, 0.75) - 0.05) < 1e-12);
  assert.equal(shieldPitcherEdge(0.2, 1), 0);
  // A pitcher with no edge, or a negative one, is untouched.
  assert.equal(shieldPitcherEdge(0, 0.75), 0);
  assert.equal(shieldPitcherEdge(-0.1, 0.75), -0.1);
  const perLevel = AT_BAT_BALANCE.specials.aceShieldPerLevel;
  assert.ok(perLevel * 5 < 1, 'even level 5 leaves the ace part of his edge');
});
