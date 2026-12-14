// Item pricing, sales, and print-order calculations. Pure functions.
import { num, round2, round4 } from './format.js';

export const notebookPriceKey = (serial) => `notebook:${String(serial)}`;
export const otherProductPriceKey = (productId) => `product:${String(productId)}`;
export const NOTEBOOK_PRICE_SETTING = 'notebook_unit_price';

export function rememberedItemPrice(store, key, generalPrice) {
  const overrides = store?.item_price_defaults || {};
  const value = overrides[key];
  return value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0
    ? Number(value)
    : num(generalPrice);
}

export function notebookUnitPrice({ settings = [], store, products = [] } = {}) {
  const storePrice = Number(store?.notebook_unit_price);
  if (store?.notebook_unit_price !== undefined && store?.notebook_unit_price !== null &&
      store?.notebook_unit_price !== '' && Number.isFinite(storePrice) && storePrice >= 0) return storePrice;

  const legacyStorePrices = Object.entries(store?.item_price_defaults || {})
    .filter(([key]) => key.startsWith('notebook:'))
    .map(([, value]) => Number(value))
    .filter((price) => Number.isFinite(price) && price >= 0);
  if (legacyStorePrices.length) {
    return round4(legacyStorePrices.reduce((sum, price) => sum + price, 0) / legacyStorePrices.length);
  }

  const setting = settings.find((entry) => entry.key === NOTEBOOK_PRICE_SETTING)?.value;
  const generalPrice = Number(setting);
  if (setting !== undefined && setting !== null && setting !== '' &&
      Number.isFinite(generalPrice) && generalPrice >= 0) return generalPrice;

  const legacyPrices = products.map((product) => Number(product.default_price))
    .filter((price) => Number.isFinite(price) && price >= 0);
  return legacyPrices.length
    ? round4(legacyPrices.reduce((sum, price) => sum + price, 0) / legacyPrices.length)
    : 0;
}

export function itemizedValue(items = []) {
  const pricedItems = items.map((item) => {
    const unitPrice = round4(item.unit_price);
    const lineValue = round2(num(item.quantity) * unitPrice);
    return { ...item, unit_price: unitPrice, line_value: lineValue };
  });
  const totalUnits = pricedItems.reduce((sum, item) => sum + num(item.quantity), 0);
  const totalValue = round2(pricedItems.reduce((sum, item) => sum + item.line_value, 0));
  return {
    items: pricedItems,
    total_units: totalUnits,
    total_value: totalValue,
    unit_price: totalUnits > 0 ? round4(totalValue / totalUnits) : 0,
  };
}

export function priceSaleItemsByDelivery({
  items = [],
  deliveries = [],
  remainders = {},
  field,
  keyField,
  fallbackPrices = {},
  preferredDeliveryId,
}) {
  const orderedDeliveries = [...deliveries].sort((a, b) =>
    String(a.delivery_date || '').localeCompare(String(b.delivery_date || '')) ||
    String(a.id).localeCompare(String(b.id))
  );
  const lots = orderedDeliveries.map((delivery) => ({
    id: delivery.id,
    delivery_date: delivery.delivery_date || '',
    reference: delivery.reference || '',
    items: (remainders[delivery.id]?.[field] || []).map((item) => ({ ...item })),
  }));
  const pricedItems = items.map((item) => {
    let remaining = Math.max(0, num(item.quantity));
    let value = 0;
    const delivery_allocations = [];
    const consumeFromLot = (lot) => {
      const available = lot.items.find((entry) => String(entry[keyField]) === String(item[keyField]));
      if (!available || remaining <= 0) return;
      const quantity = Math.min(remaining, Math.max(0, num(available.quantity)));
      const unitPrice = num(available.unit_price);
      value += quantity * unitPrice;
      available.quantity -= quantity;
      remaining -= quantity;
      if (quantity > 0) {
        delivery_allocations.push({
          delivery_id: lot.id,
          delivery_date: lot.delivery_date,
          reference: lot.reference,
          quantity,
          unit_price: unitPrice,
        });
      }
    };

    if (preferredDeliveryId) {
      const preferred = lots.find((lot) => String(lot.id) === String(preferredDeliveryId));
      if (preferred) consumeFromLot(preferred);
    }
    for (const lot of lots) {
      if (remaining <= 0) break;
      consumeFromLot(lot);
    }
    if (remaining > 0) {
      const fallback = fallbackPrices[String(item[keyField])];
      value += remaining * num(fallback ?? item.unit_price);
    }

    const lineValue = round2(value);
    return {
      ...item,
      unit_price: num(item.quantity) > 0 ? round4(lineValue / num(item.quantity)) : 0,
      line_value: lineValue,
      delivery_allocations,
      unallocated_quantity: remaining,
    };
  });
  const totalUnits = pricedItems.reduce((sum, item) => sum + num(item.quantity), 0);
  const totalValue = round2(pricedItems.reduce((sum, item) => sum + item.line_value, 0));
  return {
    items: pricedItems,
    total_units: totalUnits,
    total_value: totalValue,
    unit_price: totalUnits > 0 ? round4(totalValue / totalUnits) : 0,
  };
}

// Print order: the owner types either the total or the unit price; the other one follows the copy count.
export function derivePrinting({ mode, value, copies }) {
  const v = num(value);
  const c = num(copies);
  if (mode === 'unit') return { total: round2(v * c), unit: round4(v) };
  return { total: round2(v), unit: c > 0 ? round4(v / c) : 0 };
}
