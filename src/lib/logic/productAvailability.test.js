import assert from 'node:assert/strict';
import test from 'node:test';
import { isDistributionPaused, normalizeProductAvailability } from './productAvailability.js';

test('legacy not-for-sale items migrate to the merged paused state', () => {
  assert.equal(isDistributionPaused({ not_for_sale: true }), true);
  assert.deepEqual(normalizeProductAvailability({
    serial_number: 4,
    distribution_paused: false,
    not_for_sale: true,
  }), {
    serial_number: 4,
    distribution_paused: true,
    not_for_sale: false,
  });
});

test('unpaused products remain available after normalization', () => {
  assert.deepEqual(normalizeProductAvailability({ serial_number: 5 }), {
    serial_number: 5,
    distribution_paused: false,
    not_for_sale: false,
  });
});
