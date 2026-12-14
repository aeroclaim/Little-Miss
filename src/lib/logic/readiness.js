import { UNNUMBERED_NOTEBOOK_ID, normalizeIdentifier } from './serials.js';

function regularPrintReady(item) {
  const quantity = Math.max(0, Math.floor(Number(item.quantity) || 0));
  return item.ready_quantity == null
    ? quantity
    : Math.min(quantity, Math.max(0, Math.floor(Number(item.ready_quantity) || 0)));
}

function regularOtherProductReady(item) {
  const quantity = Math.max(0, Math.floor(Number(item.quantity) || 0));
  return item.ready_quantity == null
    ? item.packaged === true ? quantity : 0
    : Math.min(quantity, Math.max(0, Math.floor(Number(item.ready_quantity) || 0)));
}

export function allocateReadinessAdditions({
  additions = {},
  printOrders = [],
  otherProductOrders = [],
  unassignedNotebookProductId,
}) {
  const jobs = [];
  for (const order of printOrders) {
    (order.items || []).forEach((item, index) => {
      jobs.push({
        kind: 'print',
        order,
        index,
        serial: normalizeIdentifier(item.serial_number),
        quantity: Math.max(0, Math.floor(Number(item.quantity) || 0)),
        ready: regularPrintReady(item),
      });
    });
  }
  if (unassignedNotebookProductId) {
    for (const order of otherProductOrders) {
      (order.items || []).forEach((item, index) => {
        if (item.product_id !== unassignedNotebookProductId) return;
        jobs.push({
          kind: 'other',
          order,
          index,
          serial: UNNUMBERED_NOTEBOOK_ID,
          quantity: Math.max(0, Math.floor(Number(item.quantity) || 0)),
          ready: regularOtherProductReady(item),
        });
      });
    }
  }
  jobs.sort((a, b) =>
    String(a.order.order_date || '').localeCompare(String(b.order.order_date || '')) ||
    String(a.order.id || '').localeCompare(String(b.order.id || '')) ||
    a.index - b.index
  );

  const printUpdates = new Map();
  const otherProductUpdates = new Map();
  const overflowBySerial = {};
  for (const [serialText, rawAddition] of Object.entries(additions)) {
    const serial = normalizeIdentifier(serialText);
    let remaining = Math.max(0, Math.floor(Number(rawAddition) || 0));
    if (serial === null || !remaining) continue;
    for (const job of jobs) {
      if (job.serial !== serial || remaining <= 0) continue;
      const allocated = Math.min(remaining, Math.max(0, job.quantity - job.ready));
      if (!allocated) continue;
      const updates = job.kind === 'print' ? printUpdates : otherProductUpdates;
      const updatedOrder = updates.get(job.order.id) || { ...job.order, items: (job.order.items || []).map((item) => ({ ...item })) };
      const updatedItem = updatedOrder.items[job.index];
      const nextReady = job.ready + allocated;
      updatedItem.ready_quantity = nextReady;
      if (job.kind === 'other') updatedItem.packaged = nextReady >= job.quantity;
      updates.set(job.order.id, updatedOrder);
      job.ready = nextReady;
      remaining -= allocated;
    }
    if (remaining > 0) overflowBySerial[serial] = remaining;
  }

  return {
    printOrderUpdates: [...printUpdates.values()],
    otherProductOrderUpdates: [...otherProductUpdates.values()],
    overflowBySerial,
  };
}
