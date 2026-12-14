import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFinancialReport } from './financialReport.js';

test('financial report includes date-filtered income, credits, expenses, and cash receipts without double counting', () => {
  const report = buildFinancialReport({
    start: '2026-03-01',
    end: '2026-03-31',
    stores: [{ id: 's1', name: 'Store One' }],
    deliveries: [
      { id: 'd1', store_id: 's1', delivery_date: '2026-03-05', payment_model: 'invoice', total_value: 100, total_units: 10, other_product_items: [{ product_id: 'a', quantity: 2 }] },
      { id: 'd2', store_id: 's1', delivery_date: '2026-03-06', payment_model: 'consignment', total_value: 80, total_units: 8 },
      { id: 'd3', store_id: 's1', delivery_date: '2026-04-01', payment_model: 'invoice', total_value: 50, total_units: 5 },
    ],
    sales: [{ id: 's1-sale', store_id: 's1', sale_date: '2026-03-10', total_value: 40, total_units: 4, other_product_items: [{ product_id: 'a', quantity: 1 }] }],
    returns: [{ id: 'r1', store_id: 's1', return_date: '2026-03-12', credit_value: 5 }],
    payments: [{ id: 'p1', store_id: 's1', payment_date: '2026-03-20', amount: 70 }],
    printOrders: [{ id: 'po1', order_date: '2026-03-02', provider: 'Print House', total_price: 20 }],
    otherProductOrders: [{ id: 'opo1', order_date: '2026-03-18', provider: 'Supplier', total_price: 15 }],
    expenses: [{ id: 'e1', expense_date: '2026-03-15', amount: 7, description: 'Packing material' }],
  });

  assert.deepEqual(report.summary, {
    income: 140,
    credits: 5,
    expenses: 42,
    cashReceived: 70,
    netIncome: 135,
    netResult: 93,
  });
  assert.equal(report.rows.length, 7);
  assert.equal(report.rows.find((row) => row.type === 'other_product_order_expense').expense, 15);
  assert.equal(report.rows.find((row) => row.type === 'payment_received').income, 0);
  assert.equal(report.units.delivered, 20);
  assert.equal(report.units.sold, 5);
});

test('empty financial report has zero totals and ignores records outside its range', () => {
  const report = buildFinancialReport({
    start: '2026-01-01',
    end: '2026-01-31',
    sales: [{ id: 's1', sale_date: '2025-12-31', total_value: 50 }],
  });
  assert.equal(report.rows.length, 0);
  assert.equal(report.summary.netResult, 0);
});
