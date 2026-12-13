import assert from 'node:assert/strict';
import test from 'node:test';
import { computeOtherProductStock, computeOtherProductStoreStats, isUnassignedNotebookCandidate, otherProductReadyQuantity, validateProductOrder } from './otherProducts.js';
import { findViolations, newViolations } from './integrity.js';

test('packaged quantities add product stock, including legacy fully packaged lines; good returns replenish it', () => {
  const stock = computeOtherProductStock({
    otherProducts: [{ id: 'a' }],
    otherProductOrders: [{
      items: [
        { product_id: 'a', quantity: 10, packaged: true },
        { product_id: 'b', quantity: 4, packaged: false },
      ],
    }],
    deliveries: [{ other_product_items: [{ product_id: 'a', quantity: 3 }] }],
    returns: [{ other_product_items: [{ product_id: 'a', quantity: 2, faulty_quantity: 1 }] }],
    sales: [{ other_product_items: [{ product_id: 'a', quantity: 1 }] }],
  });
  assert.equal(stock.a.available, 8);
  assert.equal(stock.a.sold, 1);
  assert.equal(stock.a.faulty, 1);
  assert.equal(stock.b.available, 0);
});

test('partial readiness is clamped to the ordered quantity and supports legacy orders', () => {
  assert.equal(otherProductReadyQuantity({ quantity: 10, ready_quantity: 4 }), 4);
  assert.equal(otherProductReadyQuantity({ quantity: 10, ready_quantity: 14 }), 10);
  assert.equal(otherProductReadyQuantity({ quantity: 10, ready_quantity: -1 }), 0);
  assert.equal(otherProductReadyQuantity({ quantity: 10, packaged: true }), 10);
  assert.equal(otherProductReadyQuantity({ quantity: 10, packaged: false }), 0);
  const stock = computeOtherProductStock({
    otherProducts: [{ id: 'a' }],
    otherProductOrders: [{ items: [{ product_id: 'a', quantity: 12, ready_quantity: 5 }] }],
  });
  assert.equal(stock.a.available, 5);
  assert.equal(stock.a.packaged, 5);
});

test('store product shelf subtracts sales and all returns', () => {
  const stats = computeOtherProductStoreStats({
    deliveries: [{ store_id: 's1', other_product_items: [{ product_id: 'a', quantity: 8 }] }],
    returns: [{ store_id: 's1', other_product_items: [{ product_id: 'a', quantity: 2, faulty_quantity: 1 }] }],
    sales: [{ store_id: 's1', other_product_items: [{ product_id: 'a', quantity: 3 }] }],
  });
  assert.equal(stats.s1.a.inStore, 3);
  assert.equal(stats.s1.a.sold, 3);
});

test('recognizes the unassigned-notebook product name without classifying unrelated products', () => {
  assert.equal(isUnassignedNotebookCandidate({ name: 'מכתביות ללא שיוך' }), true);
  assert.equal(isUnassignedNotebookCandidate({ name: 'Unnumbered notebooks' }), true);
  assert.equal(isUnassignedNotebookCandidate({ name: 'מכתביות ללא שיוך', is_unassigned_notebook: true }), false);
  assert.equal(isUnassignedNotebookCandidate({ name: 'Notebook stickers' }), false);
});

test('product-order lines require unique products and positive integer quantities', () => {
  assert.doesNotThrow(() => validateProductOrder({
    total_price: 10,
    items: [{ product_id: 'a', quantity: 2 }],
  }));
  assert.throws(() => validateProductOrder({
    total_price: 10,
    items: [{ product_id: 'a', quantity: 1 }, { product_id: 'a', quantity: 2 }],
  }));
  assert.throws(() => validateProductOrder({ total_price: 10, items: [{ product_id: 'a', quantity: 0 }] }));
});

test('guards reject overselling or over-delivering other products', () => {
  const data = {
    otherProducts: [{ id: 'a' }],
    otherProductOrders: [{ id: 'o1', items: [{ product_id: 'a', quantity: 5, packaged: true }] }],
    deliveries: [],
    returns: [],
    sales: [],
    stores: [{ id: 's1' }],
  };
  const before = findViolations(data);
  const after = findViolations({
    ...data,
    deliveries: [{ store_id: 's1', other_product_items: [{ product_id: 'a', quantity: 6 }] }],
  });
  assert.ok(newViolations(before, after).some((violation) => violation.type === 'other_product_stock'));

  const storeShelfBefore = findViolations({
    ...data,
    deliveries: [{ store_id: 's1', other_product_items: [{ product_id: 'a', quantity: 2 }] }],
  });
  const storeShelfAfter = findViolations({
    ...data,
    deliveries: [{ store_id: 's1', other_product_items: [{ product_id: 'a', quantity: 2 }] }],
    sales: [{ store_id: 's1', other_product_items: [{ product_id: 'a', quantity: 3 }] }],
  });
  assert.ok(newViolations(storeShelfBefore, storeShelfAfter).some((violation) => violation.type === 'other_product_store'));
});

test('warehouse stock displays zero after an overridden over-delivery while integrity retains the shortage', () => {
  const data = {
    otherProducts: [{ id: 'a' }],
    otherProductOrders: [{ id: 'o1', items: [{ product_id: 'a', quantity: 5, packaged: true }] }],
    deliveries: [{ id: 'd1', store_id: 's1', other_product_items: [{ product_id: 'a', quantity: 7 }] }],
  };
  const stock = computeOtherProductStock(data);
  assert.equal(stock.a.physicalAvailable, -2);
  assert.equal(stock.a.available, 0);
  assert.ok(findViolations(data).some((violation) =>
    violation.type === 'other_product_stock' && violation.shortage === 2
  ));
});
