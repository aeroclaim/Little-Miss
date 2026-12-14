// Builds the printable (A4, RTL Hebrew) HTML of a document. Pure: the logo arrives as a data URL.
import { num } from './format.js';
import { DOCUMENT_TYPES } from './documents.js';

const METHOD_LABELS = { cash: 'מזומן', check: "צ'ק", bank_transfer: 'העברה בנקאית', credit_card: 'כרטיס אשראי', other: 'אחר' };
const FONT_SIZES = { small: 12, normal: 14, large: 16 };

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
));

const money = (value) => `${num(value).toFixed(2)} ₪`;
const dateText = (iso) => {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
};
const safeColor = (value) => (/^#[0-9a-f]{3,8}$/i.test(String(value)) ? value : '#7b2d4e');
const multiline = (value) => escapeHtml(value).replace(/\r?\n/g, '<br>');

export function documentTitle(doc) {
  const label = DOCUMENT_TYPES[doc.type]?.he || '';
  const original = doc.snapshot?.show_original_label === false ? '' : ' (מקור)';
  return `${label} ${doc.number}${original}`;
}

export function renderDocumentHtml(doc, { logoDataUrl = '' } = {}) {
  const style = doc.snapshot || {};
  const accent = safeColor(style.accent_color);
  const fontSize = FONT_SIZES[style.font_size] || FONT_SIZES.normal;
  const logoAlign = { start: 'flex-start', center: 'center', end: 'flex-end' }[style.logo_position] || 'flex-end';
  const showLogo = style.show_logo !== false && logoDataUrl;
  const striped = style.table_style !== 'lines';
  const issuer = [
    ['מאת', style.business_name || style.owner_name],
    style.business_name && style.owner_name && style.owner_name !== style.business_name ? ['איש קשר', style.owner_name] : null,
    ['ע.פ', style.tax_id],
    ['טלפון', style.phone],
    ['אימייל', style.email],
    ['כתובת', style.address],
  ].filter((row) => row && row[1]);
  const customer = doc.customer || {};
  const recipient = [
    ['עבור', customer.name],
    ['ע.מ/ת.ז', customer.business_id],
    ['כתובת', customer.address],
    ['טלפון', customer.phone],
  ].filter((row) => row[1]);
  const infoBlock = (rows) => rows.map(([label, value]) => `<div class="row"><b>${escapeHtml(label)}:</b> <span>${escapeHtml(value)}</span></div>`).join('');

  let body = '';
  if (doc.type === 'receipt') {
    const withholding = num(doc.withholding_tax);
    const received = (doc.payments || []).reduce((sum, payment) => sum + num(payment.amount), 0);
    body = `
      <table><thead><tr><th>אמצעי תשלום</th><th>פרטים</th><th>תאריך</th><th class="num">סכום</th></tr></thead><tbody>
      ${(doc.payments || []).map((payment) => `<tr><td>${escapeHtml(METHOD_LABELS[payment.method] || payment.method)}</td><td>${escapeHtml(payment.details)}</td><td>${dateText(payment.date)}</td><td class="num">${money(payment.amount)}</td></tr>`).join('')}
      </tbody></table>
      <table class="totals"><tbody>
        <tr class="grand"><td>סה"כ</td><td class="num">${money(received)}</td></tr>
        <tr><td>ניכוי מס במקור</td><td class="num">${money(withholding)}</td></tr>
        <tr><td>סה"כ לפני ניכוי מס במקור</td><td class="num">${money(received + withholding)}</td></tr>
      </tbody></table>`;
  } else {
    const vatRow = doc.vat_mode && doc.vat_mode !== 'none'
      ? `<tr><td>סה"כ לפני מע"מ</td><td class="num">${money(doc.subtotal)}</td></tr><tr><td>מע"מ (${num(doc.vat_rate)}%)${doc.vat_mode === 'included' ? ' - כלול במחיר' : ''}</td><td class="num">${money(doc.vat_amount)}</td></tr>`
      : '';
    body = `
      <table><thead><tr><th>#</th><th>תיאור</th><th class="num">כמות</th><th class="num">מחיר ליחידה</th><th class="num">סה"כ</th></tr></thead><tbody>
      ${(doc.lines || []).map((line, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(line.description)}</td><td class="num">${num(line.quantity)}</td><td class="num">${money(line.unit_price)}</td><td class="num">${money(line.line_value)}</td></tr>`).join('')}
      </tbody></table>
      <table class="totals"><tbody>${vatRow}<tr class="grand"><td>סה"כ לתשלום</td><td class="num">${money(doc.total)}</td></tr></tbody></table>`;
  }

  const notes = [doc.related_number ? `${doc.type === 'receipt' ? 'קבלה זו משויכת לחשבונית מספר' : 'מסמך זה משויך למסמך מספר'} ${doc.related_number}` : '', doc.notes]
    .filter(Boolean).join('\n');

  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(documentTitle(doc))}</title><style>
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Segoe UI', Arial, 'Noto Sans Hebrew', sans-serif; font-size: ${fontSize}px; color: #222; direction: rtl; }
.head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid ${accent}; padding-bottom: 12px; gap: 16px; }
.head .main { flex: 1; display: flex; flex-direction: column; align-items: ${logoAlign}; }
.head img { max-height: ${Math.min(180, Math.max(30, num(style.logo_height) || 90))}px; max-width: 260px; object-fit: contain; }
h1 { margin: 6px 0 2px; font-size: ${fontSize * 2}px; color: ${accent}; }
.sub { color: #555; }
.stamp { border: 2px solid ${accent}; color: ${accent}; border-radius: 8px; padding: 6px 12px; font-weight: bold; align-self: flex-start; }
.parties { display: flex; justify-content: space-between; gap: 24px; margin: 18px 0; }
.parties > div { flex: 1; }
.row { margin: 3px 0; }
table { width: 100%; border-collapse: collapse; margin-top: 14px; }
th { text-align: right; padding: 8px; border-bottom: 2px solid ${accent}; }
td { padding: 7px 8px; ${striped ? '' : 'border-bottom: 1px solid #ddd;'} }
${striped ? 'tbody tr:nth-child(odd) td { background: #f5f3f4; }' : ''}
.num { text-align: left; white-space: nowrap; }
th.num { text-align: left; }
table.totals { width: 55%; margin-inline-start: 0; margin-inline-end: auto; }
table.totals td { border-bottom: 1px solid #ddd; background: none !important; }
tr.grand td { font-weight: bold; font-size: ${fontSize + 2}px; border-bottom: 2px solid ${accent}; }
.notes { margin-top: 22px; line-height: 1.6; }
.notes h3 { margin: 0 0 4px; text-decoration: underline; font-size: ${fontSize}px; }
.footer { position: fixed; bottom: 0; left: 0; right: 0; display: flex; justify-content: space-between; font-size: ${Math.max(10, fontSize - 3)}px; color: #555; border-top: 1px solid #ccc; padding-top: 6px; }
.sig { border-bottom: 1px solid #333; min-width: 160px; display: inline-block; text-align: center; margin-inline-start: 6px; }
</style></head><body>
<div class="head">
  ${style.show_computerized_stamp === false ? '<div></div>' : '<div class="stamp">מסמך ממוחשב</div>'}
  <div class="main">
    ${showLogo ? `<img src="${logoDataUrl}" alt="">` : `<b style="font-size:${fontSize * 1.6}px;color:${accent}">${escapeHtml(style.business_name)}</b>`}
    <h1>${escapeHtml(documentTitle(doc))}</h1>
    <div class="sub">הופק ב: ${dateText(doc.issue_date)}</div>
    ${style.header_text ? `<div class="sub">${multiline(style.header_text)}</div>` : ''}
  </div>
</div>
<div class="parties"><div>${infoBlock(issuer)}</div><div>${infoBlock(recipient)}</div></div>
${body}
${notes ? `<div class="notes"><h3>הערות:</h3>${multiline(notes)}</div>` : ''}
<div class="footer"><span>${style.show_signature_line !== false ? `חתימה: <span class="sig">&nbsp;</span>` : ''}<span style="color:#fff;font-size:1px">/lmsign/</span></span><span>${escapeHtml(style.footer_text)}</span></div>
</body></html>`;
}
