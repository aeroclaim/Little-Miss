import { num } from './format.js';

export function isUnassignedNotebookCandidate(product) {
  if (!product || product.is_unassigned_notebook) return false;
  const name = String(product.name || '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
  return ['מכתביותללאשיוך', 'מחברותלאממוספרות', 'unassignednotebooks', 'unnumberednotebooks'].includes(name);
}

export function productItemsToMap(items = [], field = 'quantity') {
  const quantities = {};
  for (const item of items) {
    if (!item.product_id) continue;
    quantities[item.product_id] = (quantities[item.product_id] || 0) + num(item[field]);
  }
  return quantities;
}

export function mapToProductItems(quantities, extra = {}) {
  return Object.entries(quantities)
    .map(([product_id, quantity]) => ({ product_id, quantity: Math.max(0, Math.floor(num(quantity))), ...extra }))
    .filter((item) => item.quantity > 0);
}

export function productItemsTotal(items = [], field = 'quantity') {
  return items.reduce((total, item) => total + Math.max(0, num(item[field])), 0);
}

export function otherProductReadyQuantity(item) {
  const quantity = Math.max(0, Math.floor(num(item.quantity)));
  const regular = item.ready_quantity == null
    ? item.packaged === true ? quantity : 0
    : Math.min(quantity, Math.max(0, Math.floor(num(item.ready_quantity))));
  return regular + Math.max(0, Math.floor(num(item.extra_ready_quantity)));
}

export function computeOtherProductStock({
  otherProducts = [],
  otherProductOrders = [],
  deliveries = [],
  returns = [],
  sales = [],
}) {
  const notebookProductIds = new Set(otherProducts.filter((product) => product.is_unassigned_notebook).map((product) => product.id));
  const stock = Object.fromEntries(otherProducts.filter((product) => !product.is_unassigned_notebook).map((product) => [product.id, {
    ordered: 0,
    packaged: 0,
    delivered: 0,
    returned: 0,
    faulty: 0,
    sold: 0,
    returnedOk: 0,
    physicalAvailable: 0,
    available: 0,
  }]));
  const row = (id) => stock[id] || (stock[id] = {
    ordered: 0, packaged: 0, delivered: 0, returned: 0, faulty: 0, sold: 0,
    returnedOk: 0, physicalAvailable: 0, available: 0,
  });

  for (const order of otherProductOrders) {
    for (const item of order.items || []) {
      if (notebookProductIds.has(item.product_id)) continue;
      const current = row(item.product_id);
      current.ordered += Math.max(0, num(item.quantity));
      current.packaged += otherProductReadyQuantity(item);
    }
  }
  for (const delivery of deliveries) {
    for (const item of delivery.other_product_items || []) {
      if (!notebookProductIds.has(item.product_id)) row(item.product_id).delivered += Math.max(0, num(item.quantity));
    }
  }
  for (const ret of returns) {
    for (const item of ret.other_product_items || []) {
      if (notebookProductIds.has(item.product_id)) continue;
      const current = row(item.product_id);
      current.returned += Math.max(0, num(item.quantity));
      current.faulty += Math.max(0, num(item.faulty_quantity));
    }
  }
  for (const sale of sales) {
    for (const item of sale.other_product_items || []) {
      if (!notebookProductIds.has(item.product_id)) row(item.product_id).sold += Math.max(0, num(item.quantity));
    }
  }
  for (const current of Object.values(stock)) {
    current.returnedOk = current.returned - current.faulty;
    current.physicalAvailable = current.packaged - current.delivered + current.returnedOk;
    current.available = Math.max(0, current.physicalAvailable);
  }
  return stock;
}

export function computeOtherProductStoreStats({ otherProducts = [], deliveries = [], returns = [], sales = [] }) {
  const notebookProductIds = new Set(otherProducts.filter((product) => product.is_unassigned_notebook).map((product) => product.id));
  const stores = {};
  const row = (storeId, productId) => {
    stores[storeId] ||= {};
    stores[storeId][productId] ||= { delivered: 0, returned: 0, faulty: 0, sold: 0, inStore: 0 };
    return stores[storeId][productId];
  };
  for (const delivery of deliveries) {
    for (const item of delivery.other_product_items || []) {
      if (!notebookProductIds.has(item.product_id)) row(delivery.store_id, item.product_id).delivered += Math.max(0, num(item.quantity));
    }
  }
  for (const ret of returns) {
    for (const item of ret.other_product_items || []) {
      if (notebookProductIds.has(item.product_id)) continue;
      const current = row(ret.store_id, item.product_id);
      current.returned += Math.max(0, num(item.quantity));
      current.faulty += Math.max(0, num(item.faulty_quantity));
    }
  }
  for (const sale of sales) {
    for (const item of sale.other_product_items || []) {
      if (!notebookProductIds.has(item.product_id)) row(sale.store_id, item.product_id).sold += Math.max(0, num(item.quantity));
    }
  }
  for (const products of Object.values(stores)) {
    for (const current of Object.values(products)) {
      current.inStore = current.delivered - current.returned - current.sold;
    }
  }
  return stores;
}

export function validateProductOrder(order) {
  const seen = new Set();
  for (const item of order.items || []) {
    if (!item.product_id || seen.has(item.product_id)) throw new Error('Choose each other product at most once per order');
    seen.add(item.product_id);
    if (!Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1) {
      throw new Error('Ordered product quantities must be positive whole numbers');
    }
  }
  if (!seen.size) throw new Error('Add at least one product to the order');
  if (!Number.isFinite(Number(order.total_price)) || Number(order.total_price) < 0) {
    throw new Error('Enter a valid product-order expense amount');
  }
}
