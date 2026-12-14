import assert from 'node:assert/strict';
import test from 'node:test';
import { allocateReadinessAdditions } from './readiness.js';
import { UNNUMBERED_NOTEBOOK_ID } from './serials.js';

test('readiness additions fill older print jobs first and report excess', () => {
  const result = allocateReadinessAdditions({
    additions: { 12: 9 },
    printOrders: [
      { id: 'new', order_date: '2026-02-01', items: [{ serial_number: 12, quantity: 10, ready_quantity: 2 }] },
      { id: 'old', order_date: '2026-01-01', items: [{ serial_number: 12, quantity: 5, ready_quantity: 4 }] },
    ],
  });

  assert.deepEqual(result.printOrderUpdates.map((order) => [order.id, order.items[0].ready_quantity]), [
    ['old', 5],
    ['new', 10],
  ]);
  assert.deepEqual(result.overflowBySerial, {});
});

test('readiness overflow is left for the user to confirm as additional stock', () => {
  const result = allocateReadinessAdditions({
    additions: { 12: 15 },
    printOrders: [{ id: 'old', items: [{ serial_number: 12, quantity: 5, ready_quantity: 4 }] }],
  });
  assert.equal(result.printOrderUpdates[0].items[0].ready_quantity, 5);
  assert.deepEqual(result.overflowBySerial, { 12: 14 });
});

test('unassigned notebook readiness is allocated to its older product-order lines', () => {
  const result = allocateReadinessAdditions({
    additions: { [UNNUMBERED_NOTEBOOK_ID]: 6 },
    unassignedNotebookProductId: 'unassigned-product',
    otherProductOrders: [
      { id: 'later', order_date: '2026-02-01', items: [{ product_id: 'unassigned-product', quantity: 8, ready_quantity: 0 }] },
      { id: 'earlier', order_date: '2026-01-01', items: [{ product_id: 'unassigned-product', quantity: 3, ready_quantity: 1 }] },
    ],
  });
  assert.deepEqual(result.otherProductOrderUpdates.map((order) => [order.id, order.items[0].ready_quantity]), [
    ['earlier', 3],
    ['later', 4],
  ]);
});
