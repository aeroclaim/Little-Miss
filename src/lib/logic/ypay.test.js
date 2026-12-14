import assert from 'node:assert/strict';
import test from 'node:test';
import { buildYpayDocumentRequest, ypayDocumentType } from './ypay.js';

const customer = { name: 'Store', email: 'store@example.com', business_id: '515351310' };

test('YPAY document mapping uses the configured invoice type and signed document flag', () => {
  assert.equal(ypayDocumentType('delivery_note'), 105);
  assert.equal(ypayDocumentType('receipt'), 108);
  assert.equal(ypayDocumentType('invoice', '104'), 104);
  const { payload } = buildYpayDocumentRequest({
    type: 'invoice', customer, notes: 'Invoice', vat_mode: 'added',
    lines: [{ description: 'Notebook 12', quantity: 2, unit_price: 10, line_value: 20 }],
  }, { invoiceType: '106' });
  assert.equal(payload.docType, 106);
  assert.equal(payload.signDoc, true);
  assert.equal(payload.mail, false);
  assert.equal(payload.items[0].price, 10);
  assert.equal(payload.items[0].vatIncluded, false);
});

test('YPAY rejects unsupported invoice types and supplies document details when notes are blank', () => {
  assert.throws(() => buildYpayDocumentRequest({
    type: 'invoice', customer, vat_mode: 'added',
    lines: [{ description: 'Item', quantity: 1, unit_price: 10, line_value: 10 }],
  }, { invoiceType: '999' }), /Unsupported YPAY document type/);
  const { payload } = buildYpayDocumentRequest({
    type: 'delivery_note', number: 123, customer,
    lines: [{ description: 'Item', quantity: 1, unit_price: 10, line_value: 10 }],
  });
  assert.equal(payload.details, 'delivery_note 123');
});

test('YPAY retains store-specific item prices and represents discounts separately', () => {
  const { payload } = buildYpayDocumentRequest({
    type: 'invoice', customer, vat_mode: 'included',
    lines: [
      { description: 'Notebook 12', quantity: 2, unit_price: 8.5, line_value: 17 },
      { description: 'Discount', quantity: 1, unit_price: -2, line_value: -2 },
    ],
  });
  assert.equal(payload.items[0].price, 8.5);
  assert.equal(payload.items[0].vatIncluded, true);
  assert.equal(payload.discount, 2);
  assert.equal(payload.discountType, 'sum');
});

test('YPAY receipt preserves payment method, reference, and amount', () => {
  const { payload } = buildYpayDocumentRequest({
    type: 'receipt', customer,
    payments: [{ method: 'bank_transfer', details: 'REF-7', date: '2026-12-14', amount: 25 }],
  });
  assert.deepEqual(payload.methods, [{ type: 2, total: 25, date: '2026-12-14', transactionId: 'REF-7' }]);
});

test('YPAY refuses incomplete customer, taxable invoice, and cheque details', () => {
  assert.throws(() => buildYpayDocumentRequest({
    type: 'delivery_note', customer: { name: 'Store' }, lines: [{ quantity: 1, unit_price: 2, line_value: 2 }],
  }), /e-mail address/);
  assert.throws(() => buildYpayDocumentRequest({
    type: 'invoice', customer, vat_mode: 'none',
    lines: [{ quantity: 1, unit_price: 2, line_value: 2 }],
  }), /requires VAT mode/);
  assert.throws(() => buildYpayDocumentRequest({
    type: 'receipt', customer,
    payments: [{ method: 'check', details: '11', date: '2026-12-14', amount: 25 }],
  }), /bank, branch, and account/);
});
