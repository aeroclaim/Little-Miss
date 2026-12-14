// Stock and distribution maths. Pure functions over plain arrays of records.
import { num } from './format.js';
import { itemsToMap, mapToItems } from './items.js';
import { normalizeIdentifier, UNNUMBERED_NOTEBOOK_ID } from './serials.js';
import {
  computeOtherProductStock,
  computeOtherProductStoreStats,
  otherProductReadyQuantity,
  mapToProductItems,
  productItemsToMap,
} from './otherProducts.js';

export const ZERO_STOCK = Object.freeze({
  printed: 0, delivered: 0, returned: 0, faulty: 0, sold: 0, preordered: 0,
  returnedOk: 0, reserved: 0, physicalAvailable: 0, available: 0, inMarket: 0, inStores: 0,
});

export const EXTRA_READY_STOCK_SETTING = 'extra_ready_stock_by_notebook';

export function getExtraReadyStock(settings = []) {
  const setting = settings.find((entry) => entry.key === EXTRA_READY_STOCK_SETTING);
  if (!setting?.value) return {};
  const parsed = JSON.parse(setting.value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Stored extra-ready notebook stock is invalid.');
  }
  return Object.fromEntries(Object.entries(parsed).map(([serialText, quantity]) => {
    const serial = normalizeIdentifier(serialText);
    if (serial === null || !Number.isInteger(Number(quantity)) || Number(quantity) < 0) {
      throw new Error(`Stored extra-ready stock for item ${serialText} is invalid.`);
    }
    return [serial, Number(quantity)];
  }).filter(([, quantity]) => quantity > 0));
}

export function printOrderReadyQuantity(item) {
  const quantity = Math.max(0, num(item.quantity));
  const regular = item.ready_quantity == null ? quantity : Math.min(quantity, Math.max(0, Math.floor(num(item.ready_quantity))));
  return regular + Math.max(0, Math.floor(num(item.extra_ready_quantity)));
}

export function addPrintOrderReadyQuantity(item, readyQuantity, additionalQuantity) {
  const quantity = Math.max(0, num(item.quantity));
  const alreadyReady = Math.min(quantity, Math.max(0, Math.floor(num(readyQuantity))));
  const additional = Math.max(0, Math.floor(num(additionalQuantity)));
  return Math.min(quantity, alreadyReady + additional);
}

// Per serial number:
//   available = printed - delivered + returned (non faulty)   -> sellable stock in the warehouse
//   inMarket  = delivered - returned                          -> copies out in stores' towns (used for rarity)
//   inStores  = delivered - returned - reported sold          -> copies physically still on store shelves
export function computeStock({
  printOrders = [],
  otherProducts = [],
  otherProductOrders = [],
  deliveries = [],
  returns = [],
  sales = [],
  preorders = [],
  packages = [],
  settings = [],
}) {
  const rows = {};
  const row = (serial) => {
    if (!rows[serial]) rows[serial] = { printed: 0, delivered: 0, returned: 0, faulty: 0, sold: 0, preordered: 0, reserved: 0 };
    return rows[serial];
  };
  for (const o of printOrders) for (const it of o.items || []) row(it.serial_number).printed += printOrderReadyQuantity(it);
  const unnumberedProductIds = new Set(otherProducts.filter((product) => product.is_unassigned_notebook).map((product) => product.id));
  for (const order of otherProductOrders) {
    for (const item of order.items || []) {
      if (unnumberedProductIds.has(item.product_id)) {
        row(UNNUMBERED_NOTEBOOK_ID).printed += otherProductReadyQuantity(item);
      }
    }
  }
  for (const [serial, quantity] of Object.entries(getExtraReadyStock(settings))) {
    row(serial).printed += quantity;
  }
  for (const d of deliveries) for (const it of d.items || []) row(it.serial_number).delivered += num(it.quantity);
  for (const r of returns) {
    for (const it of r.items || []) {
      const x = row(it.serial_number);
      x.returned += num(it.quantity);
      x.faulty += num(it.faulty_quantity);
    }
  }
  for (const s of sales) for (const it of s.items || []) row(it.serial_number).sold += num(it.quantity);
  for (const p of preorders) {
    if (p.status === 'open') for (const it of p.items || []) row(it.serial_number).preordered += num(it.quantity);
  }
  for (const pkg of packages) {
    if (pkg.status === 'ready') for (const it of pkg.items || []) row(it.serial_number).reserved += num(it.quantity);
  }
  for (const x of Object.values(rows)) {
    x.returnedOk = x.returned - x.faulty;
    x.physicalAvailable = x.printed - x.delivered + x.returnedOk;
    x.available = Math.max(0, x.physicalAvailable - x.reserved);
    x.inMarket = x.delivered - x.returned;
    x.inStores = x.delivered - x.returned - x.sold;
  }
  return rows;
}

// Per store, and per serial inside each store.
export function computeStoreStats({ deliveries = [], returns = [], sales = [] }) {
  const stores = {};
  const ensure = (id) => {
    if (!stores[id]) {
      stores[id] = {
        delivered: 0, returned: 0, faulty: 0, sold: 0, inStore: 0,
        deliveryCount: 0, returnCount: 0, saleCount: 0,
        lastDelivery: null, lastReturn: null, serials: {},
      };
    }
    return stores[id];
  };
  const ser = (st, serial) => {
    if (!st.serials[serial]) st.serials[serial] = { delivered: 0, returned: 0, faulty: 0, sold: 0, inStore: 0 };
    return st.serials[serial];
  };

  for (const d of deliveries) {
    const st = ensure(d.store_id);
    st.deliveryCount += 1;
    if (!st.lastDelivery || d.delivery_date > st.lastDelivery) st.lastDelivery = d.delivery_date;
    for (const it of d.items || []) {
      const q = num(it.quantity);
      ser(st, it.serial_number).delivered += q;
      st.delivered += q;
    }
  }
  for (const r of returns) {
    const st = ensure(r.store_id);
    st.returnCount += 1;
    if (!st.lastReturn || r.return_date > st.lastReturn) st.lastReturn = r.return_date;
    for (const it of r.items || []) {
      const q = num(it.quantity);
      const f = num(it.faulty_quantity);
      const s = ser(st, it.serial_number);
      s.returned += q;
      s.faulty += f;
      st.returned += q;
      st.faulty += f;
    }
  }
  for (const sale of sales) {
    const st = ensure(sale.store_id);
    st.saleCount += 1;
    for (const it of sale.items || []) {
      const q = num(it.quantity);
      ser(st, it.serial_number).sold += q;
      st.sold += q;
    }
  }
  for (const st of Object.values(stores)) {
    st.inStore = 0;
    for (const r of Object.values(st.serials)) {
      r.inStore = r.delivered - r.returned - r.sold;
      st.inStore += r.inStore;
    }
  }
  return stores;
}

// Quantities currently on a store's shelves, as { serial: qty } (only positive values).
export function storeShelf(storeStatsRow) {
  const out = {};
  if (!storeStatsRow) return out;
  for (const [serial, r] of Object.entries(storeStatsRow.serials)) if (r.inStore > 0) out[serial] = r.inStore;
  return out;
}

// What a store may still report as sold / return: its shelf plus what the edited record already holds.
export function shelfLimits(storeStatsRow, original = {}) {
  const out = storeShelf(storeStatsRow);
  for (const [serial, q] of Object.entries(original)) out[serial] = (out[serial] || 0) + (Number(q) || 0);
  return out;
}

function deliveryLots(deliveries, storeId, field, toMap, fallbackPrices = {}) {
  return deliveries
    .filter((delivery) => delivery.store_id === storeId && delivery.id)
    .slice()
    .sort((a, b) =>
      String(a.delivery_date || '').localeCompare(String(b.delivery_date || '')) ||
      String(a.id).localeCompare(String(b.id))
    )
    .map((delivery) => {
      const items = delivery[field] || [];
      const quantities = toMap(items);
      const prices = Object.fromEntries(items.map((item) => {
        const key = field === 'items' ? String(item.serial_number) : String(item.product_id);
        const legacyPrice = field === 'items'
          ? delivery.unit_price
          : num(delivery.other_product_value) && num(delivery.other_product_units)
            ? num(delivery.other_product_value) / num(delivery.other_product_units)
            : fallbackPrices[key];
        return [key, num(item.unit_price ?? legacyPrice)];
      }));
      return {
        id: delivery.id,
        quantities: Object.fromEntries(
          Object.entries(quantities)
            .map(([key, quantity]) => [key, Math.max(0, Math.floor(num(quantity)))])
            .filter(([, quantity]) => quantity > 0)
        ),
        prices,
      };
    });
}

function consumeQuantity(lots, key, quantity, preferredId) {
  let remaining = quantity;
  const consumeFromLot = (lot) => {
    const available = Math.max(0, num(lot.quantities[key]));
    const consumed = Math.min(available, remaining);
    lot.quantities[key] = available - consumed;
    remaining -= consumed;
  };

  if (preferredId) {
    const preferred = lots.find((lot) => String(lot.id) === String(preferredId));
    if (preferred) consumeFromLot(preferred);
  }
  for (const lot of lots) {
    if (remaining <= 0) break;
    consumeFromLot(lot);
  }
}

function addQuantities(target, source) {
  for (const [key, quantity] of Object.entries(source)) {
    target[key] = (target[key] || 0) + Math.max(0, Math.floor(num(quantity)));
  }
}

function consumeOldest(lots, quantities) {
  for (const [key, quantity] of Object.entries(quantities)) {
    consumeQuantity(lots, key, quantity);
  }
}

// Estimates the remaining contents of each delivery. Unlinked historical sales and all returns
// are attributed oldest-first; new one-click reports can point to their exact delivery.
export function computeDeliverySaleRemainders({ deliveries = [], returns = [], sales = [], otherProducts = [], storeId }) {
  const productDefaults = Object.fromEntries(otherProducts.map((product) => [product.id, product.selling_price]));
  const notebookLots = deliveryLots(deliveries, storeId, 'items', itemsToMap);
  const productLots = deliveryLots(deliveries, storeId, 'other_product_items', productItemsToMap, productDefaults);
  const notebookRemainders = {};
  const productRemainders = {};

  for (const sale of sales) {
    if (sale.store_id !== storeId) continue;
    const hasSource = notebookLots.some((lot) => String(lot.id) === String(sale.source_delivery_id)) ||
      productLots.some((lot) => String(lot.id) === String(sale.source_delivery_id));
    const consumeSaleItems = (lots, items, keyField, remainder) => {
      for (const item of items || []) {
        const key = String(item[keyField]);
        const quantity = Math.max(0, Math.floor(num(item.quantity)));
        const allocations = item.delivery_allocations || [];
        if (allocations.length) {
          let allocated = 0;
          for (const allocation of allocations) {
            const amount = Math.min(quantity - allocated, Math.max(0, Math.floor(num(allocation.quantity))));
            if (!amount) continue;
            consumeQuantity(lots, key, amount, allocation.delivery_id);
            allocated += amount;
          }
          if (quantity > allocated) addQuantities(remainder, { [key]: quantity - allocated });
        } else if (hasSource) {
          consumeQuantity(lots, key, quantity, sale.source_delivery_id);
        } else {
          addQuantities(remainder, { [key]: quantity });
        }
      }
    };
    consumeSaleItems(notebookLots, sale.items, 'serial_number', notebookRemainders);
    consumeSaleItems(productLots, sale.other_product_items, 'product_id', productRemainders);
  }

  for (const ret of returns) {
    if (ret.store_id !== storeId) continue;
    addQuantities(notebookRemainders, itemsToMap(ret.items));
    addQuantities(productRemainders, productItemsToMap(ret.other_product_items));
  }

  consumeOldest(notebookLots, notebookRemainders);
  consumeOldest(productLots, productRemainders);

  const withPrices = (lot, field, toItems) => toItems(lot.quantities).map((item) => {
    const key = field === 'items' ? String(item.serial_number) : String(item.product_id);
    return { ...item, unit_price: num(lot.prices[key]) };
  });
  return Object.fromEntries(notebookLots.map((lot, index) => [
    lot.id,
    {
      items: withPrices(lot, 'items', mapToItems),
      other_product_items: productLots[index] ? withPrices(productLots[index], 'other_product_items', mapToProductItems) : [],
    },
  ]));
}

export { computeOtherProductStock, computeOtherProductStoreStats };