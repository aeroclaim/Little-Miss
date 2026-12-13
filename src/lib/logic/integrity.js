// Guards the books: no mutation may leave a negative warehouse stock or a negative shelf quantity.
// Every create / edit / delete is simulated first, then checked with findViolations.
import { computeOtherProductStock, computeOtherProductStoreStats, computeStock, computeStoreStats } from './inventory.js';
import { normalizeIdentifier } from './serials.js';

export function simulate(data, table, op, record) {
  const list = data[table] || [];
  let next;
  if (op === 'delete') next = list.filter((r) => r.id !== record.id);
  else if (op === 'update') next = list.map((r) => (r.id === record.id ? { ...r, ...record } : r));
  else next = [...list, { ...record, id: record.id || '__new__' }];
  return { ...data, [table]: next };
}

export function excludeRecord(data, table, id) {
  if (!id) return data;
  return { ...data, [table]: (data[table] || []).filter((r) => r.id !== id) };
}

export function findViolations(data) {
  const out = [];
  const stock = computeStock({ ...data, preorders: [] });
  for (const [serial, r] of Object.entries(stock)) {
    const available = r.physicalAvailable - r.reserved;
    if (available < 0) out.push({ type: 'stock', serial: normalizeIdentifier(serial), shortage: -available });
  }
  const otherProductStock = computeOtherProductStock(data);
  for (const [productId, current] of Object.entries(otherProductStock)) {
    if (current.physicalAvailable < 0) out.push({ type: 'other_product_stock', productId, shortage: -current.physicalAvailable });
  }
  const otherProductStats = computeOtherProductStoreStats(data);
  const stats = computeStoreStats(data);
  for (const [storeId, st] of Object.entries(stats)) {
    for (const [serial, r] of Object.entries(st.serials)) {
      if (r.inStore < 0) out.push({ type: 'store', storeId, serial: normalizeIdentifier(serial), shortage: -r.inStore });
    }
  }
  for (const [storeId, products] of Object.entries(otherProductStats)) {
    for (const [productId, current] of Object.entries(products)) {
      if (current.inStore < 0) out.push({ type: 'other_product_store', storeId, productId, shortage: -current.inStore });
    }
  }
  for (const rt of data.returns || []) {
    for (const it of rt.items || []) {
      if ((Number(it.faulty_quantity) || 0) > (Number(it.quantity) || 0)) {
        out.push({ type: 'faulty', serial: it.serial_number, shortage: (Number(it.faulty_quantity) || 0) - (Number(it.quantity) || 0) });
      }
    }
    for (const it of rt.other_product_items || []) {
      if ((Number(it.faulty_quantity) || 0) > (Number(it.quantity) || 0)) {
        out.push({ type: 'other_product_faulty', storeId: rt.store_id, productId: it.product_id, shortage: (Number(it.faulty_quantity) || 0) - (Number(it.quantity) || 0) });
      }
    }
  }
  return out;
}

const keyOf = (v) => `${v.type}|${v.storeId || ''}|${v.serial || v.productId || ''}`;

// Only violations that are new, or worse than before, block an action.
export function newViolations(before, after) {
  const prior = new Map(before.map((v) => [keyOf(v), v.shortage]));
  return after.filter((v) => !prior.has(keyOf(v)) || v.shortage > prior.get(keyOf(v)));
}

export function filterApprovedSaleStockViolations(violations, storeId, serials = []) {
  const approvedSerials = new Set(serials.map(normalizeIdentifier));
  return violations.filter((violation) => !(
    violation.type === 'store' &&
    violation.storeId === storeId &&
    approvedSerials.has(normalizeIdentifier(violation.serial))
  ));
}