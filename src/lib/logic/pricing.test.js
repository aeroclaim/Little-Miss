import assert from 'node:assert/strict';
import test from 'node:test';
import {
  itemizedValue,
  NOTEBOOK_PRICE_SETTING,
  notebookUnitPrice,
  notebookPriceKey,
  otherProductPriceKey,
  priceSaleItemsByDelivery,
  rememberedItemPrice,
} from './pricing.js';

test('per-store item prices override general prices, including zero', () => {
  const store = { item_price_defaults: { [notebookPriceKey('A')]: 0, [otherProductPriceKey('box')]: 8.5 } };
  assert.equal(rememberedItemPrice(store, notebookPriceKey('A'), 12), 0);
  assert.equal(rememberedItemPrice(store, otherProductPriceKey('box'), 10), 8.5);
  assert.equal(rememberedItemPrice(store, notebookPriceKey('B'), 12), 12);
});

test('all notebook identifiers resolve to one shared price, with store and legacy fallbacks', () => {
  const settings = [{ key: NOTEBOOK_PRICE_SETTING, value: '14.5' }];
  const products = [{ default_price: 8 }, { default_price: 10 }];
  assert.equal(notebookUnitPrice({ settings, products }), 14.5);
  assert.equal(notebookUnitPrice({
    settings,
    store: { notebook_unit_price: 12 },
    products,
  }), 12);
  assert.equal(notebookUnitPrice({
    settings,
    store: { item_price_defaults: { 'notebook:1': 11, 'notebook:A': 13 } },
    products,
  }), 12);
  assert.equal(notebookUnitPrice({ products }), 9);
});

test('itemized supply values multiply each item quantity by its own price', () => {
  const value = itemizedValue([
    { serial_number: 1, quantity: 3, unit_price: 10.25 },
    { serial_number: 'A', quantity: 2, unit_price: 7.5 },
  ]);
  assert.equal(value.total_units, 5);
  assert.equal(value.total_value, 45.75);
  assert.deepEqual(value.items.map((item) => item.line_value), [30.75, 15]);
  assert.equal(value.unit_price, 9.15);
});

test('sales use the FIFO supply prices and can prefer a linked delivery', () => {
  const deliveries = [
    { id: 'old', delivery_date: '2025-01-01' },
    { id: 'new', delivery_date: '2025-02-01' },
  ];
  const remainders = {
    old: { items: [{ serial_number: 'A', quantity: 2, unit_price: 10 }] },
    new: { items: [{ serial_number: 'A', quantity: 3, unit_price: 12 }] },
  };
  const fifo = priceSaleItemsByDelivery({
    items: [{ serial_number: 'A', quantity: 4 }],
    deliveries,
    remainders,
    field: 'items',
    keyField: 'serial_number',
  });
  assert.equal(fifo.total_value, 44);
  assert.equal(fifo.items[0].unit_price, 11);

  const linked = priceSaleItemsByDelivery({
    items: [{ serial_number: 'A', quantity: 4 }],
    deliveries,
    remainders,
    field: 'items',
    keyField: 'serial_number',
    preferredDeliveryId: 'new',
  });
  assert.equal(linked.total_value, 46);
  assert.equal(linked.items[0].unit_price, 11.5);
});

test('sales retain exact per-item delivery allocations and dates', () => {
  const priced = priceSaleItemsByDelivery({
    items: [{ serial_number: 12, quantity: 5 }],
    deliveries: [
      { id: 'old', delivery_date: '2026-01-03', reference: 'D-1' },
      { id: 'new', delivery_date: '2026-02-04', reference: 'D-2' },
    ],
    remainders: {
      old: { items: [{ serial_number: 12, quantity: 2, unit_price: 8 }] },
      new: { items: [{ serial_number: 12, quantity: 4, unit_price: 9 }] },
    },
    field: 'items',
    keyField: 'serial_number',
  });
  assert.deepEqual(priced.items[0].delivery_allocations.map(({ delivery_id, delivery_date, quantity }) => ({ delivery_id, delivery_date, quantity })), [
    { delivery_id: 'old', delivery_date: '2026-01-03', quantity: 2 },
    { delivery_id: 'new', delivery_date: '2026-02-04', quantity: 3 },
  ]);
});

test('sales show approved quantity beyond recorded deliveries as unallocated', () => {
  const priced = priceSaleItemsByDelivery({
    items: [{ serial_number: 12, quantity: 3 }],
    deliveries: [{ id: 'one', delivery_date: '2026-01-03' }],
    remainders: { one: { items: [{ serial_number: 12, quantity: 2, unit_price: 8 }] } },
    field: 'items',
    keyField: 'serial_number',
  });
  assert.equal(priced.items[0].delivery_allocations[0].quantity, 2);
  assert.equal(priced.items[0].unallocated_quantity, 1);
});
