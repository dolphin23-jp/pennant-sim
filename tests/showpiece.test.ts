import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CARD_RARITY_FLOOR,
  CARD_RARITY_LABEL,
  cardRarity,
  cardRarityNote,
} from '../src/components/widgets/cardRarity';
import { driftSeasonFor } from '../src/components/widgets/driftSeason';

test('a card takes its frame from the overall rating, at the floors the portraits use', () => {
  assert.equal(cardRarity(42), 'bronze');
  assert.equal(cardRarity(69), 'bronze');
  assert.equal(cardRarity(CARD_RARITY_FLOOR.silver), 'silver');
  assert.equal(cardRarity(79), 'silver');
  assert.equal(cardRarity(CARD_RARITY_FLOOR.gold), 'gold');
  assert.equal(cardRarity(99), 'gold');
  assert.equal(cardRarity(CARD_RARITY_FLOOR.legend), 'legend');
  assert.equal(cardRarity(125), 'legend');
  assert.equal(CARD_RARITY_LABEL.legend, 'LEGEND');
  assert.match(cardRarityNote('gold'), /OVR 80以上/);
  assert.match(cardRarityNote('bronze'), /70未満/);
});

test('the drift follows the time of year of the game', () => {
  assert.equal(driftSeasonFor('2026-03-27'), 'sakura');
  assert.equal(driftSeasonFor('2026-04-30'), 'sakura');
  assert.equal(driftSeasonFor('2026-05-01'), 'green');
  assert.equal(driftSeasonFor('2026-06-30'), 'green');
  assert.equal(driftSeasonFor('2026-07-15'), 'summer');
  assert.equal(driftSeasonFor('2026-08-31'), 'summer');
  assert.equal(driftSeasonFor('2026-09-01'), 'autumn');
  assert.equal(driftSeasonFor('2026-11-03'), 'autumn');
  assert.equal(driftSeasonFor('2026-12-10'), 'snow');
  assert.equal(driftSeasonFor('2027-02-01'), 'snow');
});
