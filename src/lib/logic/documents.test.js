import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDraft, computeTotals, DEFAULT_DOCUMENT_SETTINGS, linesFromRecords, nextDocumentNumber, nextPendingStep, uninvoicedRecords, invoicesAwaitingReceipt,
} from './documents.js';
import { renderDocumentHtml } from './documentHtml.js';

test('VAT modes: none, added and included', () => {
  const lines = [{ line_value: 118 }];
  assert.deepEqual(computeTotals(lines, 'none', 18), { subtotal: 118, vat_amount: 0, total: 118 });
  assert.deepEqual(computeTotals(lines, 'added', 18), { subtotal: 118, vat_amount: 21.24, total: 139.24 });
  assert.deepEqual(computeTotals(lines, 'included', 18), { subtotal: 100, vat_amount: 18, total: 118 });
});

test('lines merge repeated items and keep the record total via an adjustment', () => {
  const lines = linesFromRecords([
    { total_value: 15, items: [{ serial_number: 5, quantity: 2, unit_price: 10 }] },
    { total_value: 10, items: [{ serial_number: 5, quantity: 1, unit_price: 10 }] },
  ]);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].quantity, 3);
  assert.equal(lines[0].line_value, 30);
  assert.equal(lines[1].line_value, -5);
});

test('numbering continues from the highest number and respects the configured start', () => {
  const settings = { numbering_start: { invoice: 300001 } };
  assert.equal(nextDocumentNumber([], 'invoice', settings), 300001);
  assert.equal(nextDocumentNumber([{ type: 'invoice', number: 300005 }, { type: 'receipt', number: 900000 }], 'invoice', settings), 300006);
});

test('invoiced records and receipted invoices are excluded', () => {
  const data = {
    sales: [{ id: 's1', store_id: 'a', total_value: 10 }, { id: 's2', store_id: 'a', total_value: 20 }],
    deliveries: [{ id: 'd1', store_id: 'a', payment_model: 'invoice', total_value: 5 }, { id: 'd2', store_id: 'a', payment_model: 'consignment', total_value: 9 }],
    documents: [{ id: 'i1', type: 'invoice', source_sale_ids: ['s1'] }],
  };
  const open = uninvoicedRecords('a', data);
  assert.deepEqual(open.sales.map((s) => s.id), ['s2']);
  assert.deepEqual(open.deliveries.map((d) => d.id), ['d1']);
  assert.equal(invoicesAwaitingReceipt([...data.documents, { type: 'receipt', related_document_id: 'i1' }]).length, 0);
});

test('YPAY issue and PDF retrieval precede any explicitly requested e-mail', () => {
  assert.equal(nextPendingStep({ ypay_requested: true, ypay_status: 'pending', email_requested: true, email_status: 'pending' }), 'ypay');
  assert.equal(nextPendingStep({ ypay_requested: true, ypay_status: 'issued', ypay_pdf_status: 'pending', email_requested: true, email_status: 'pending' }), 'ypay_pdf');
  assert.equal(nextPendingStep({ ypay_requested: true, ypay_status: 'issued', ypay_pdf_status: 'saved', email_requested: true, email_status: 'pending' }), 'email');
  assert.equal(nextPendingStep({ ypay_requested: true, ypay_status: 'unknown', email_requested: true, email_status: 'pending' }), null);
  assert.equal(nextPendingStep({ ypay_requested: true, ypay_status: 'failed', ypay_pdf_status: 'none', email_requested: true, email_status: 'pending' }), null);
});

test('a receipt created before its YPAY invoice stays queued for invoice linking', () => {
  const draft = buildDraft({
    type: 'receipt',
    store: { id: 'store-1', name: 'Store', email: 'store@example.com' },
    settings: DEFAULT_DOCUMENT_SETTINGS,
    relatedInvoice: { id: 'invoice-1', number: 123 },
    today: '2026-12-14',
    canSend: true,
  });
  assert.equal(draft.ypay_link_status, 'pending');
});

test('document HTML escapes user text', () => {
  const html = renderDocumentHtml({
    type: 'invoice', number: 1, issue_date: '2026-11-13', customer: { name: '<script>x</script>' }, lines: [], snapshot: {},
  });
  assert.ok(!html.includes('<script>'));
});
