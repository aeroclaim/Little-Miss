import { round2, round4 } from './format.js';
import { UNNUMBERED_NOTEBOOK_ID } from './serials.js';

function amount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function lineQuantity(items = []) {
  return items.reduce((sum, item) => sum + amount(item.quantity), 0);
}

function lineValue(item, fallbackUnitPrice) {
  if (item.line_value !== undefined && item.line_value !== null && item.line_value !== '' &&
      Number.isFinite(Number(item.line_value))) return Number(item.line_value);
  return amount(item.quantity) * amount(item.unit_price ?? fallbackUnitPrice);
}

function migrateLines(record, productId, fallbackUnitPrice) {
  const source = record.other_product_items || [];
  const moved = source.filter((item) => item.product_id === productId);
  if (!moved.length) return null;
  const converted = moved.map((item) => ({
    serial_number: UNNUMBERED_NOTEBOOK_ID,
    quantity: item.quantity,
    unit_price: item.unit_price ?? fallbackUnitPrice,
    line_value: lineValue(item, fallbackUnitPrice),
    ...(item.faulty_quantity == null ? {} : { faulty_quantity: item.faulty_quantity }),
  }));
  return {
    movedUnits: lineQuantity(moved),
    movedValue: moved.reduce((sum, item) => sum + lineValue(item, fallbackUnitPrice), 0),
    converted,
    remaining: source.filter((item) => item.product_id !== productId),
  };
}

function notebookValueBefore(record, notebookField, otherField) {
  if (record[notebookField] != null) return amount(record[notebookField]);
  return Math.max(0, amount(record.total_value) - amount(record[otherField]));
}

function migratedStoreRecord(record, productId, fallbackUnitPrice, type) {
  const migrated = migrateLines(record, productId, fallbackUnitPrice);
  if (!migrated) return null;
  const items = [...(record.items || []), ...migrated.converted];
  const notebookUnits = record.total_units == null
    ? lineQuantity(record.items)
    : amount(record.total_units);
  const totalUnits = notebookUnits + migrated.movedUnits;
  const otherProductValue = Math.max(0, amount(record.other_product_value) - migrated.movedValue);
  const notebookField = 'notebook_value';
  const nextNotebookValue = round2(notebookValueBefore(record, notebookField, 'other_product_value') + migrated.movedValue);
  const updates = {
    items,
    other_product_items: migrated.remaining,
    total_units: totalUnits,
    other_product_units: lineQuantity(migrated.remaining),
    other_product_value: round2(otherProductValue),
    notebook_value: nextNotebookValue,
    unit_price: totalUnits ? round4(nextNotebookValue / totalUnits) : 0,
  };
  if (type === 'return') {
    delete updates.other_product_value;
    delete updates.notebook_value;
    delete updates.unit_price;
    updates.faulty_units = amount(record.faulty_units);
  }
  return updates;
}

export function migrateUnassignedNotebookHistory({ productId, fallbackUnitPrice = 0, deliveries = [], returns = [], sales = [] }) {
  return {
    deliveryUpdates: deliveries
      .map((record) => ({ id: record.id, values: migratedStoreRecord(record, productId, fallbackUnitPrice, 'delivery') }))
      .filter((record) => record.values),
    returnUpdates: returns
      .map((record) => ({ id: record.id, values: migratedStoreRecord(record, productId, fallbackUnitPrice, 'return') }))
      .filter((record) => record.values),
    saleUpdates: sales
      .map((record) => ({ id: record.id, values: migratedStoreRecord(record, productId, fallbackUnitPrice, 'sale') }))
      .filter((record) => record.values),
  };
}
