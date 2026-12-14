import assert from 'node:assert/strict';
import test from 'node:test';
import { computeStoreFinance } from './finance.js';

test('other-product charges do not distort notebook unit-price defaults', () => {
  const finance = computeStoreFinance({
    stores: [{ id: 's1' }],
    deliveries: [{
      store_id: 's1',
      payment_model: 'invoice',
      total_units: 10,
      total_value: 150,
      notebook_value: 100,
      other_product_value: 50,
    }],
  });
  assert.equal(finance.s1.charges, 150);
  assert.equal(finance.s1.invoiceUnitPrice, 10);
  assert.equal(finance.s1.avgUnitPrice, 10);
});
