import { round2 } from './format.js';

export const YPAY_DOCUMENT_TYPES = {
  delivery_note: 105,
  receipt: 108,
};

const PAYMENT_TYPES = {
  cash: 1,
  bank_transfer: 2,
  check: 3,
  credit_card: 4,
  paypal: 5,
  other: 6,
};

export function ypayDocumentType(type, invoiceType = '106') {
  if (type === 'invoice') return [104, 106].includes(Number(invoiceType)) ? Number(invoiceType) : null;
  return YPAY_DOCUMENT_TYPES[type] || null;
}

function ypayMethods(payments = []) {
  return payments.map((payment) => {
    const type = PAYMENT_TYPES[payment.method];
    if (!type) throw new Error(`Unsupported YPAY payment method: ${payment.method || 'empty'}`);
    const method = {
      type,
      total: round2(payment.amount),
      date: payment.date,
    };
    if (['bank_transfer', 'check', 'credit_card', 'paypal'].includes(payment.method)) {
      if (!payment.details) throw new Error(`YPAY needs transaction/reference details for ${payment.method}.`);
      method.transactionId = payment.details;
    }
    if (payment.method === 'check') {
      if (!payment.bank_id || !payment.bank_branch || !payment.bank_account) {
        throw new Error('YPAY requires the bank, branch, and account number for a cheque.');
      }
      method.bankId = Number(payment.bank_id);
      method.bankBranch = payment.bank_branch;
      method.bankAccount = payment.bank_account;
    }
    if (payment.method === 'other') method.app_type = 'other';
    return method;
  });
}

export function buildYpayDocumentRequest(doc, { invoiceType = '106' } = {}) {
  const docType = ypayDocumentType(doc.type, invoiceType);
  if (!docType) throw new Error(`Unsupported YPAY document type: ${doc.type}`);
  const customer = doc.customer || {};
  if (!customer.name?.trim()) throw new Error('A customer name is required by YPAY.');
  if (!customer.email?.trim()) throw new Error('A customer e-mail address is required by YPAY, even when e-mail sending is manual.');

  const payload = {
    docType,
    mail: false,
    rounding: false,
    signDoc: true,
    details: String(doc.notes || '').trim().slice(0, 500) || `${doc.type} ${doc.number}`,
    lang: 'he',
    currency: 'ILS',
    contact: {
      name: customer.name.trim(),
      email: customer.email.trim(),
      ...(customer.business_id ? { businessID: customer.business_id } : {}),
      ...(customer.phone ? { phone: customer.phone } : {}),
      ...(customer.address ? { address: customer.address } : {}),
    },
  };

  if (doc.type === 'receipt') {
    if (Number(doc.withholding_tax || 0) > 0) {
      throw new Error('YPAY API documentation does not specify how to submit withholding tax. Confirm YPAY support before issuing this receipt.');
    }
    payload.methods = ypayMethods(doc.payments);
    if (!payload.methods.length) throw new Error('A YPAY receipt requires at least one payment method.');
    return { docType, payload };
  }

  if (doc.type === 'invoice' && docType === 106 && doc.vat_mode === 'none') {
    throw new Error('A tax invoice requires VAT mode “added” or “included” in Document settings.');
  }
  const discounts = (doc.lines || []).filter((line) => Number(line.line_value) < 0);
  const items = (doc.lines || []).filter((line) => Number(line.line_value) >= 0);
  if (!items.length || items.some((line) => Number(line.quantity) <= 0 || Number(line.unit_price) < 0)) {
    throw new Error('YPAY invoice and delivery-note lines must have positive quantities and non-negative prices.');
  }
  const subtotal = round2(items.reduce((sum, line) => sum + Number(line.line_value || 0), 0));
  const discount = round2(discounts.reduce((sum, line) => sum + Math.abs(Number(line.line_value)), 0));
  if (discount >= subtotal && discount > 0) throw new Error('The discount must be less than the YPAY document subtotal.');
  payload.items = items.map((line) => ({
    price: Number(line.unit_price),
    quantity: Number(line.quantity),
    vatIncluded: doc.vat_mode !== 'added',
    name: String(line.description || 'Item').slice(0, 50),
    description: String(line.description || 'Item'),
  }));
  if (discount > 0) {
    payload.discount = discount;
    payload.discountType = 'sum';
  }
  return { docType, payload };
}
