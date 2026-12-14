import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addPrintOrderReadyQuantity,
  computeDeliverySaleRemainders,
  computeStock,
  computeStoreStats,
  printOrderReadyQuantity,
  storeShelf,
} from './inventory.js';
import { findViolations } from './integrity.js';

test('new print orders only add ready quantities to stock', () => {
  const stock = computeStock({
    printOrders: [{ items: [
      { serial_number: 1, quantity: 20, ready_quantity: 0 },
      { serial_number: 2, quantity: 15, ready_quantity: 6 },
    ] }],
  });

  assert.equal(stock[1].printed, 0);
  assert.equal(stock[2].printed, 6);
  assert.equal(stock[2].available, 6);
});

test('legacy print orders without readiness data remain fully available', () => {
  assert.equal(printOrderReadyQuantity({ quantity: 12 }), 12);
  const stock = computeStock({ printOrders: [{ items: [{ serial_number: 3, quantity: 12 }] }] });
  assert.equal(stock[3].printed, 12);
});

test('ready print quantities are clamped to valid whole copies', () => {
  assert.equal(printOrderReadyQuantity({ quantity: 12, ready_quantity: 20 }), 12);
  assert.equal(printOrderReadyQuantity({ quantity: 12, ready_quantity: -1 }), 0);
  assert.equal(printOrderReadyQuantity({ quantity: 12, ready_quantity: 4.8 }), 4);
});

test('delivery-attributed sales reduce the exact delivery lots recorded on each item', () => {
  const remaining = computeDeliverySaleRemainders({
    storeId: 'store',
    deliveries: [
      { id: 'old', store_id: 'store', delivery_date: '2026-01-03', items: [{ serial_number: 12, quantity: 5 }] },
      { id: 'new', store_id: 'store', delivery_date: '2026-02-04', items: [{ serial_number: 12, quantity: 5 }] },
    ],
    sales: [{
      store_id: 'store',
      items: [{
        serial_number: 12,
        quantity: 5,
        delivery_allocations: [
          { delivery_id: 'old', quantity: 2 },
          { delivery_id: 'new', quantity: 3 },
        ],
      }],
    }],
  });
  assert.deepEqual(remaining.old.items, [{ serial_number: 12, quantity: 3, unit_price: 0 }]);
  assert.deepEqual(remaining.new.items, [{ serial_number: 12, quantity: 2, unit_price: 0 }]);
});

test('quick readiness adds new copies to the amount already ready', () => {
  assert.equal(addPrintOrderReadyQuantity({ quantity: 100 }, 40, 20), 60);
  assert.equal(addPrintOrderReadyQuantity({ quantity: 50 }, 40, 20), 50);
  assert.equal(addPrintOrderReadyQuantity({ quantity: 50 }, 40, -5), 40);
});

test('over-reserved ready packages do not make available stock negative', () => {
  const stock = computeStock({
    printOrders: [{ items: [{ serial_number: 1, quantity: 4 }] }],
    packages: [{ status: 'ready', items: [{ serial_number: 1, quantity: 7 }] }],
  });
  assert.equal(stock[1].physicalAvailable, 4);
  assert.equal(stock[1].reserved, 7);
  assert.equal(stock[1].available, 0);
  assert.deepEqual(findViolations({
    printOrders: [{ items: [{ serial_number: 1, quantity: 4 }] }],
    packages: [{ status: 'ready', items: [{ serial_number: 1, quantity: 7 }] }],
  }).map((violation) => ({ type: violation.type, shortage: violation.shortage })), [
    { type: 'stock', shortage: 3 },
  ]);
});

test('lettered Joker stock flows through print orders, deliveries, returns, sales, and packages', () => {
  const stock = computeStock({
    printOrders: [{ items: [{ serial_number: 'A', quantity: 10, ready_quantity: 8 }] }],
    deliveries: [{ items: [{ serial_number: 'A', quantity: 3 }] }],
    returns: [{ items: [{ serial_number: 'A', quantity: 1, faulty_quantity: 0 }] }],
    sales: [{ items: [{ serial_number: 'A', quantity: 1 }] }],
    packages: [{ status: 'ready', items: [{ serial_number: 'A', quantity: 2 }] }],
  });
  assert.equal(stock.A.printed, 8);
  assert.equal(stock.A.available, 4);
  assert.equal(stock.A.inStores, 1);
  const storeStats = computeStoreStats({
    deliveries: [{ store_id: 'store', items: [{ serial_number: 'A', quantity: 3 }] }],
    returns: [{ store_id: 'store', items: [{ serial_number: 'A', quantity: 1, faulty_quantity: 0 }] }],
    sales: [{ store_id: 'store', items: [{ serial_number: 'A', quantity: 1 }] }],
  });
  assert.deepEqual(storeShelf(storeStats.store), { A: 1 });
});

test('delivery sale remainders allocate legacy sales and returns oldest-first and honor linked sales', () => {
  const remainders = computeDeliverySaleRemainders({
    storeId: 'store',
    deliveries: [
      {
        id: 'old',
        store_id: 'store',
        delivery_date: '2025-01-01',
        items: [{ serial_number: 'A', quantity: 4 }, { serial_number: 1, quantity: 1 }],
        other_product_items: [{ product_id: 'product', quantity: 5 }],
      },
      {
        id: 'new',
        store_id: 'store',
        delivery_date: '2025-02-01',
        items: [{ serial_number: 'A', quantity: 3 }, { serial_number: 1, quantity: 5 }],
        other_product_items: [{ product_id: 'product', quantity: 4 }],
      },
    ],
    sales: [
      {
        store_id: 'store',
        items: [{ serial_number: 'A', quantity: 5 }, { serial_number: 1, quantity: 2 }],
        other_product_items: [{ product_id: 'product', quantity: 6 }],
      },
      {
        store_id: 'store',
        source_delivery_id: 'new',
        items: [{ serial_number: 'A', quantity: 1 }],
        other_product_items: [{ product_id: 'product', quantity: 1 }],
      },
    ],
    returns: [{
      store_id: 'store',
      items: [{ serial_number: 'A', quantity: 1 }],
      other_product_items: [{ product_id: 'product', quantity: 1 }],
    }],
  });

  assert.deepEqual(remainders.old, { items: [], other_product_items: [] });
  assert.deepEqual(remainders.new, {
    items: [{ serial_number: 1, quantity: 4, unit_price: 0 }],
    other_product_items: [{ product_id: 'product', quantity: 1, unit_price: 0 }],
  });
});
