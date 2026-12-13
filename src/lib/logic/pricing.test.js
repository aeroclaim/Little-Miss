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
