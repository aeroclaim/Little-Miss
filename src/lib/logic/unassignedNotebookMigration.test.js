import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateUnassignedNotebookHistory } from './unassignedNotebookMigration.js';
import { UNNUMBERED_NOTEBOOK_ID } from './serials.js';

test('migration moves selected OtherProduct history into notebook transaction lines and preserves totals', () => {
  const result = migrateUnassignedNotebookHistory({
    productId: 'unassigned',
    fallbackUnitPrice: 4,
    deliveries: [{
      id: 'delivery',
      items: [{ serial_number: 12, quantity: 2, unit_price: 3, line_value: 6 }],
      other_product_items: [
        { product_id: 'unassigned', quantity: 3, unit_price: 4, line_value: 12 },
        { product_id: 'other', quantity: 1, unit_price: 8, line_value: 8 },
      ],
      total_units: 2,
      other_product_units: 4,
      total_value: 26,
      notebook_value: 6,
      other_product_value: 20,
    }],
    returns: [{
      id: 'return',
      items: [],
      other_product_items: [{ product_id: 'unassigned', quantity: 2, faulty_quantity: 1, unit_price: 4 }],
      total_units: 0,
      other_product_units: 2,
      faulty_units: 1,
    }],
    sales: [{
      id: 'sale',
      items: [],
      other_product_items: [{ product_id: 'unassigned', quantity: 1, unit_price: 4, line_value: 4 }],
      total_units: 0,
      other_product_units: 1,
      total_value: 4,
      notebook_value: 0,
      other_product_value: 4,
    }],
  });

  assert.deepEqual(result.deliveryUpdates[0].values.items[1], {
    serial_number: UNNUMBERED_NOTEBOOK_ID,
    quantity: 3,
    unit_price: 4,
    line_value: 12,
  });
  assert.equal(result.deliveryUpdates[0].values.total_units, 5);
  assert.equal(result.deliveryUpdates[0].values.other_product_units, 1);
  assert.equal(result.deliveryUpdates[0].values.total_value, undefined);
  assert.equal(result.deliveryUpdates[0].values.notebook_value, 18);
  assert.equal(result.deliveryUpdates[0].values.other_product_value, 8);
  assert.equal(result.returnUpdates[0].values.items[0].faulty_quantity, 1);
  assert.equal(result.returnUpdates[0].values.other_product_units, 0);
  assert.equal(result.saleUpdates[0].values.notebook_value, 4);
  assert.equal(result.saleUpdates[0].values.other_product_value, 0);
  assert.equal(result.saleUpdates[0].values.total_value, undefined);
});
