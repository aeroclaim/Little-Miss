import assert from 'node:assert/strict';
import test from 'node:test';
import { filterApprovedSaleStockViolations } from './integrity.js';

test('sale approval only bypasses the selected item at the selected store', () => {
  const violations = [
    { type: 'store', storeId: 'store-a', serial: 12, shortage: 2 },
    { type: 'store', storeId: 'store-b', serial: 12, shortage: 1 },
    { type: 'store', storeId: 'store-a', serial: 24, shortage: 1 },
    { type: 'stock', serial: 12, shortage: 1 },
  ];
  assert.deepEqual(filterApprovedSaleStockViolations(violations, 'store-a', ['12']), violations.slice(1));
});
