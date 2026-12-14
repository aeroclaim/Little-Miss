// Delivery notes, invoices and receipts. Pure functions: no network, no storage.
import { num, round2, sumQty } from './format.js';
import { UNNUMBERED_NOTEBOOK_ID } from './serials.js';

export const DOCUMENT_SETTINGS_KEY = 'document_settings';

export const DOCUMENT_TYPES = {
  delivery_note: { he: 'תעודת משלוח', en: 'Delivery note', plural_he: 'תעודות משלוח' },
  invoice: { he: 'חשבונית', en: 'Invoice', plural_he: 'חשבוניות' },
  receipt: { he: 'קבלה', en: 'Receipt', plural_he: 'קבלות' },
};

export const VAT_MODES = ['none', 'added', 'included'];

export const DEFAULT_DOCUMENT_SETTINGS = {
  business_name: '',
  owner_name: '',
  tax_id: '',
  phone: '',
  email: '',
  address: '',
  logo_ref: '',
  show_logo: true,
  logo_position: 'end',
  logo_height: 90,
  accent_color: '#7b2d4e',
  font_size: 'normal',
  table_style: 'striped',
  header_text: '',
  footer_text: '',
  show_computerized_stamp: true,
  show_original_label: true,
  show_signature_line: true,
  vat_mode: 'included',
  vat_rate: 18,
  notes: { delivery_note: '', invoice: '', receipt: '' },
  numbering_start: { delivery_note: 100001, invoice: 300001, receipt: 800001 },
  ypay_invoice_type: '106',
  gmail_address: '',
  email_subject: '{type} {number} - {business}',
  email_body: 'שלום,\nמצורפ/ת {type} מספר {number} בסך {total}.\nתודה,\n{business}',
};

export function parseDocumentSettings(settings = []) {
  const stored = (settings || []).find((setting) => setting.key === DOCUMENT_SETTINGS_KEY)?.value;
  let parsed = {};
  try {
    parsed = stored ? JSON.parse(stored) : {};
  } catch {
    parsed = {};
  }
  const merged = {
    ...DEFAULT_DOCUMENT_SETTINGS,
    ...parsed,
    notes: { ...DEFAULT_DOCUMENT_SETTINGS.notes, ...(parsed.notes || {}) },
    numbering_start: { ...DEFAULT_DOCUMENT_SETTINGS.numbering_start, ...(parsed.numbering_start || {}) },
  };
  if (!VAT_MODES.includes(merged.vat_mode)) merged.vat_mode = 'none';
  return merged;
}

export function computeTotals(lines, vatMode = 'none', vatRate = 0) {
  const subtotalGross = round2((lines || []).reduce((sum, line) => sum + num(line.line_value), 0));
  const rate = Math.max(0, num(vatRate)) / 100;
  if (vatMode === 'added' && rate > 0) {
    const vat = round2(subtotalGross * rate);
    return { subtotal: subtotalGross, vat_amount: vat, total: round2(subtotalGross + vat) };
  }
  if (vatMode === 'included' && rate > 0) {
    const net = round2(subtotalGross / (1 + rate));
    return { subtotal: net, vat_amount: round2(subtotalGross - net), total: subtotalGross };
  }
  return { subtotal: subtotalGross, vat_amount: 0, total: subtotalGross };
}

export function nextDocumentNumber(documents, type, settings) {
  const start = Math.max(1, Math.floor(num(settings?.numbering_start?.[type])) || DEFAULT_DOCUMENT_SETTINGS.numbering_start[type]);
  const highest = (documents || [])
    .filter((doc) => doc.type === type)
    .reduce((max, doc) => Math.max(max, Math.floor(num(doc.number))), 0);
  return Math.max(start, highest + 1);
}

const lineOf = (description, quantity, unitPrice, lineValue) => {
  const qty = num(quantity);
  const value = lineValue == null ? round2(qty * num(unitPrice)) : round2(lineValue);
  const price = unitPrice == null ? (qty ? round2(value / qty) : 0) : round2(unitPrice);
  return { description, quantity: qty, unit_price: price, line_value: value };
};

export function notebookDescription(serial) {
  return serial === UNNUMBERED_NOTEBOOK_ID ? 'מחברות Little Miss (ללא מספור)' : `מחברת Little Miss מס' ${serial}`;
}

// Merges the item lists of delivery / sale records into document lines with amounts and prices.
export function linesFromRecords(records, otherProducts = []) {
  const grouped = new Map();
  const add = (key, description, quantity, unitPrice, lineValue) => {
    const price = unitPrice == null ? (num(quantity) ? num(lineValue) / num(quantity) : 0) : num(unitPrice);
    const mapKey = `${key}|${round2(price)}`;
    const current = grouped.get(mapKey);
    if (current) {
      current.quantity += num(quantity);
      current.value += lineValue == null ? num(quantity) * price : num(lineValue);
    } else {
      grouped.set(mapKey, { description, quantity: num(quantity), price, value: lineValue == null ? num(quantity) * price : num(lineValue) });
    }
  };
  const adjustments = [];
  for (const record of records || []) {
    let itemised = 0;
    for (const item of record.items || []) {
      if (!num(item.quantity)) continue;
      add(`n:${item.serial_number}`, notebookDescription(item.serial_number), item.quantity, item.unit_price, item.line_value);
      itemised += item.line_value == null ? num(item.quantity) * num(item.unit_price) : num(item.line_value);
    }
    for (const item of record.other_product_items || []) {
      if (!num(item.quantity)) continue;
      const product = otherProducts.find((entry) => entry.id === item.product_id);
      add(`p:${item.product_id}`, product?.name || 'מוצר', item.quantity, item.unit_price, item.line_value);
      itemised += item.line_value == null ? num(item.quantity) * num(item.unit_price) : num(item.line_value);
    }
    const difference = round2(num(record.total_value) - itemised);
    if (record.total_value != null && Math.abs(difference) >= 0.01) adjustments.push(difference);
  }
  const lines = [...grouped.values()].map((entry) => lineOf(entry.description, entry.quantity, entry.price, entry.value));
  const adjustment = round2(adjustments.reduce((sum, value) => sum + value, 0));
  if (Math.abs(adjustment) >= 0.01) lines.push(lineOf('התאמת מחיר / הנחה', 1, adjustment, adjustment));
  return lines;
}

const linkedIds = (documents, field) => new Set(
  (documents || []).filter((doc) => doc.type === 'invoice' && doc.status !== 'cancelled').flatMap((doc) => doc[field] || [])
);

// Everything a store has sold or been invoiced for that is not yet on an invoice.
export function uninvoicedRecords(storeId, { sales = [], deliveries = [], documents = [] }) {
  const invoicedSales = linkedIds(documents, 'source_sale_ids');
  const invoicedDeliveries = linkedIds(documents, 'source_delivery_ids');
  return {
    sales: sales.filter((sale) => sale.store_id === storeId && !invoicedSales.has(sale.id) && num(sale.total_value) > 0),
    deliveries: deliveries.filter((delivery) =>
      delivery.store_id === storeId && delivery.payment_model === 'invoice' && !invoicedDeliveries.has(delivery.id) && num(delivery.total_value) > 0
    ),
  };
}

export function storesReadyToInvoice(data) {
  return (data.stores || [])
    .map((store) => {
      const { sales, deliveries } = uninvoicedRecords(store.id, data);
      const lines = linesFromRecords([...sales, ...deliveries], data.otherProducts);
      return {
        store, sales, deliveries,
        units: [...sales, ...deliveries].reduce((sum, record) => sum + (num(record.total_units) || sumQty(record.items) + sumQty(record.other_product_items)), 0),
        amount: round2(lines.reduce((sum, line) => sum + line.line_value, 0)),
      };
    })
    .filter((entry) => entry.sales.length || entry.deliveries.length);
}

export function invoicesAwaitingReceipt(documents) {
  const receipted = new Set((documents || []).filter((doc) => doc.type === 'receipt' && doc.status !== 'cancelled').map((doc) => doc.related_document_id));
  return (documents || []).filter((doc) => doc.type === 'invoice' && doc.status !== 'cancelled' && !receipted.has(doc.id));
}

export function receiptTotals(payments, withholdingTax = 0) {
  const received = round2((payments || []).reduce((sum, payment) => sum + num(payment.amount), 0));
  const withholding = round2(Math.max(0, num(withholdingTax)));
  return { received, withholding, before_withholding: round2(received + withholding) };
}

// Work that still has to happen against YPAY and the e-mail provider.
export function documentWork(doc) {
  const needsYpay = !!doc.ypay_requested && doc.ypay_status === 'pending';
  const needsPdf = doc.ypay_status === 'issued' && doc.ypay_pdf_status === 'pending';
  const needsLink = doc.type === 'receipt' && doc.ypay_status === 'issued' && doc.ypay_pdf_status === 'saved' && doc.ypay_link_status === 'pending';
  const needsEmail = !!doc.email_requested && doc.email_status !== 'sent'
    && (!doc.ypay_requested || (doc.ypay_status === 'issued' && doc.ypay_pdf_status === 'saved'));
  return { needsYpay, needsPdf, needsLink, needsEmail };
}

export function nextPendingStep(doc) {
  if (doc.status === 'cancelled') return null;
  const { needsYpay, needsPdf, needsLink, needsEmail } = documentWork(doc);
  if (needsYpay) return 'ypay';
  if (doc.ypay_status === 'unknown') return null;
  if (needsPdf) return 'ypay_pdf';
  if (needsLink) return 'ypay_link';
  if (needsEmail && doc.email_status !== 'failed') return 'email';
  return null;
}

export function applyTemplate(template, values) {
  return String(template || '').replace(/\{(\w+)\}/g, (match, key) => (values[key] == null ? match : String(values[key])));
}

const SNAPSHOT_FIELDS = [
  'business_name', 'owner_name', 'tax_id', 'phone', 'email', 'address', 'show_logo', 'logo_position', 'logo_height', 'accent_color',
  'font_size', 'table_style', 'header_text', 'footer_text', 'show_computerized_stamp', 'show_original_label', 'show_signature_line',
];

export function customerOf(store) {
  return {
    name: store?.name || '',
    business_id: store?.business_id || '',
    address: [store?.address, store?.town].filter(Boolean).join(', '),
    phone: store?.phone || '',
    email: store?.email || '',
  };
}

// Default content of a new document; the form lets the user adjust it before it is issued.
export function buildDraft({ type, store, sales = [], deliveries = [], otherProducts = [], settings, relatedInvoice = null, today, canSend = false }) {
  const records = [...sales, ...deliveries];
  const customer = customerOf(store);
  const draft = {
    type,
    store_id: store?.id || '',
    issue_date: today,
    customer,
    lines: type === 'receipt' ? [] : linesFromRecords(records, otherProducts),
    vat_mode: type === 'invoice' ? settings.vat_mode : 'none',
    vat_rate: num(settings.vat_rate),
    payments: [],
    withholding_tax: 0,
    notes: settings.notes?.[type] || '',
    source_sale_ids: sales.map((sale) => sale.id),
    source_delivery_ids: deliveries.map((delivery) => delivery.id),
    related_document_id: relatedInvoice?.id || '',
    related_number: relatedInvoice?.number,
    ypay_requested: !!canSend,
    ypay_status: canSend ? 'pending' : 'none',
    ypay_pdf_status: canSend ? 'pending' : 'none',
    ypay_link_status: canSend && type === 'receipt' && relatedInvoice?.id ? 'pending' : 'none',
    email_requested: false,
    email_to: customer.email,
  };
  if (type === 'receipt') {
    draft.payments = [{ method: 'bank_transfer', details: '', date: today, amount: relatedInvoice ? relatedInvoice.total : 0 }];
  }
  return draft;
}

export function finalizeDocument(draft, settings, documents) {
  const snapshot = Object.fromEntries(SNAPSHOT_FIELDS.map((field) => [field, settings[field]]));
  const totals = draft.type === 'receipt'
    ? { subtotal: 0, vat_amount: 0, total: receiptTotals(draft.payments, draft.withholding_tax).before_withholding }
    : computeTotals(draft.lines, draft.vat_mode, draft.vat_rate);
  return {
    ...draft,
    ...totals,
    number: nextDocumentNumber(documents, draft.type, settings),
    status: 'issued',
    snapshot,
    signature_status: 'none',
    email_status: draft.email_requested ? 'pending' : 'none',
    last_error: '',
  };
}