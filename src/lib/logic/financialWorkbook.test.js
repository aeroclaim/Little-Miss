import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createFinancialWorkbook } from './financialWorkbook.js';

test('financial workbook includes summary and transaction sheets with escaped text', () => {
  const files = unzipSync(createFinancialWorkbook({
    start: '2026-03-01',
    end: '2026-03-31',
    summary: { income: 100, credits: 5, netIncome: 95, expenses: 20, netResult: 75, cashReceived: 40 },
    rows: [{
      date: '2026-03-04',
      type: 'sale_income',
      description: 'Sale & supplies',
      store: 'Store <A>',
      income: 100,
      credit: 0,
      expense: 0,
      cashReceived: 0,
    }],
    labels: {
      metric: 'Metric',
      amount: 'Amount',
      dateRange: 'Date range',
      income: 'Income',
      credits: 'Credits',
      netIncome: 'Net income',
      expenses: 'Expenses',
      netResult: 'Net result',
      cashReceived: 'Cash received',
      date: 'Date',
      type: 'Type',
      description: 'Description',
      store: 'Store',
      types: { sale_income: 'Sale' },
    },
  }));
  const workbook = strFromU8(files['xl/workbook.xml']);
  const overview = strFromU8(files['xl/worksheets/sheet1.xml']);
  const transactions = strFromU8(files['xl/worksheets/sheet2.xml']);

  assert.match(workbook, /name="Summary"/);
  assert.match(workbook, /name="Transactions"/);
  assert.match(overview, /<v>75<\/v>/);
  assert.match(transactions, /Sale &amp; supplies/);
  assert.match(transactions, /Store &lt;A&gt;/);
});
