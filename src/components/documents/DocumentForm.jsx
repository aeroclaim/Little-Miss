import React, { useMemo, useState } from 'react';
import { Plus, Trash2, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import FormDialog from '@/components/shared/FormDialog';
import Field from '@/components/shared/Field';
import StoreCombobox from '@/components/shared/StoreCombobox';
import { useAppData } from '@/hooks/useAppData';
import { useDocuments } from '@/hooks/useDocuments';
import { useLang } from '@/lib/lang';
import { isDesktop } from '@/lib/runtime';
import { PAYMENT_METHODS } from '@/lib/logic/options';
import { round2, todayISO } from '@/lib/logic/format';
import {
  buildDraft, computeTotals, DOCUMENT_TYPES, invoicesAwaitingReceipt, receiptTotals, uninvoicedRecords, VAT_MODES,
} from '@/lib/logic/documents';
import { buildYpayDocumentRequest } from '@/lib/logic/ypay';

const VAT_LABELS = { none: ['ללא מע"מ', 'No VAT'], added: ['מע"מ נוסף למחיר', 'VAT added to prices'], included: ['מע"מ כלול במחיר', 'VAT included in prices'] };

// One dialog for all three document types. Defaults come from the store's open records and the document settings.
export default function DocumentForm({ type, storeId: initialStoreId, deliveryId, invoiceId, onClose }) {
  const { t, money } = useLang();
  const { data } = useAppData();
  const { settings, issue } = useDocuments();
  const today = todayISO();
  const documents = data.documents || [];
  const invoice = invoiceId ? documents.find((doc) => doc.id === invoiceId) : null;

  const recordsFor = (storeId, selection) => {
    if (type === 'receipt') return { sales: [], deliveries: [] };
    if (type === 'delivery_note') return { sales: [], deliveries: (data.deliveries || []).filter((d) => selection.deliveries.includes(d.id)) };
    const open = uninvoicedRecords(storeId, data);
    return {
      sales: open.sales.filter((sale) => selection.sales.includes(sale.id)),
      deliveries: open.deliveries.filter((delivery) => selection.deliveries.includes(delivery.id)),
    };
  };
  const defaultSelection = (storeId) => {
    if (type === 'receipt') return { sales: [], deliveries: [] };
    if (type === 'delivery_note') return { sales: [], deliveries: deliveryId ? [deliveryId] : [] };
    const open = uninvoicedRecords(storeId, data);
    return { sales: open.sales.map((sale) => sale.id), deliveries: open.deliveries.map((delivery) => delivery.id) };
  };
  const makeDraft = (storeId, selection, related) => buildDraft({
    type, store: data.stores.find((store) => store.id === storeId), ...recordsFor(storeId, selection),
    otherProducts: data.otherProducts, settings, relatedInvoice: related, today, canSend: isDesktop,
  });

  const startStore = initialStoreId || invoice?.store_id || (deliveryId && (data.deliveries || []).find((d) => d.id === deliveryId)?.store_id) || '';
  const [storeId, setStoreId] = useState(startStore);
  const [selection, setSelection] = useState(() => defaultSelection(startStore));
  const [draft, setDraft] = useState(() => makeDraft(startStore, defaultSelection(startStore), invoice));
  const [recordPayments, setRecordPayments] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const rebuild = (nextStore, nextSelection, related) => {
    const next = makeDraft(nextStore, nextSelection, related);
    setDraft((current) => ({ ...next, issue_date: current.issue_date }));
  };
  const changeStore = (id) => {
    const next = defaultSelection(id);
    setStoreId(id);
    setSelection(next);
    rebuild(id, next, null);
  };
  const toggle = (kind, id) => {
    const current = selection[kind];
    const next = { ...selection, [kind]: current.includes(id) ? current.filter((x) => x !== id) : [...current, id] };
    setSelection(next);
    rebuild(storeId, next, null);
  };
  const patch = (values) => setDraft((current) => ({ ...current, ...values }));

  const open = useMemo(() => (storeId ? uninvoicedRecords(storeId, data) : { sales: [], deliveries: [] }), [storeId, data]);
  const storeDeliveries = (data.deliveries || []).filter((d) => d.store_id === storeId).sort((a, b) => String(b.delivery_date).localeCompare(String(a.delivery_date)));
  const awaiting = invoicesAwaitingReceipt(documents).filter((doc) => doc.store_id === storeId);

  const editLine = (index, values) => patch({
    lines: draft.lines.map((line, i) => {
      if (i !== index) return line;
      const next = { ...line, ...values };
      return { ...next, line_value: round2(Number(next.quantity) * Number(next.unit_price)) };
    }),
  });
  const editPayment = (index, values) => patch({ payments: draft.payments.map((payment, i) => (i === index ? { ...payment, ...values } : payment)) });

  const totals = type === 'receipt' ? receiptTotals(draft.payments, draft.withholding_tax) : computeTotals(draft.lines, draft.vat_mode, draft.vat_rate);
  const valid = !!storeId && !!draft.customer.email && (type === 'receipt' ? totals.received > 0 : draft.lines.length > 0 && totals.total !== 0);
  const label = DOCUMENT_TYPES[type];

  const submit = async () => {
    if (isDesktop) {
      try {
        buildYpayDocumentRequest(draft, { invoiceType: settings.ypay_invoice_type });
      } catch (validationError) {
        setError(validationError.message || String(validationError));
        return;
      }
    }
    setSaving(true);
    setError('');
    const result = await issue(draft, { recordPayments: type === 'receipt' && recordPayments });
    setSaving(false);
    if (result.ok) onClose(result.record);
    else setError(result.message);
  };

  return (
    <FormDialog
      wide
      title={t(`${label.he} חדשה`, `New ${label.en.toLowerCase()}`)}
      submitLabel={t('הפקה', 'Issue')}
      onClose={() => onClose(null)} onSubmit={submit} saving={saving} canSubmit={valid}
      error={error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('חנות', 'Store')}><StoreCombobox stores={data.stores} value={storeId} onChange={changeStore} /></Field>
        <Field label={t('תאריך', 'Date')}><Input type="date" value={draft.issue_date} onChange={(e) => patch({ issue_date: e.target.value })} /></Field>
        {type === 'receipt' ? (
          <Field label={t('חשבונית משויכת', 'Linked invoice')}>
            <Select
              value={draft.related_document_id || 'none'}
              onValueChange={(id) => {
                const related = awaiting.find((doc) => doc.id === id) || null;
                rebuild(storeId, selection, related);
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t('ללא', 'None')}</SelectItem>
                {awaiting.map((doc) => <SelectItem key={doc.id} value={doc.id}>{`${doc.number} - ${money(doc.total)}`}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        ) : type === 'invoice' ? (
          <Field label={t('מע"מ', 'VAT')}>
            <Select value={draft.vat_mode} onValueChange={(vat_mode) => patch({ vat_mode })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{VAT_MODES.map((mode) => <SelectItem key={mode} value={mode}>{t(...VAT_LABELS[mode])}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        ) : <div />}
      </div>

      {storeId && type === 'invoice' && (
        <Field label={t('פריטים שנמכרו ולא שולמו', 'Sold, not yet invoiced')}>
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border p-2 text-sm">
            {!open.sales.length && !open.deliveries.length && <p className="text-muted-foreground">{t('אין רשומות פתוחות לחנות זו.', 'No open records for this store.')}</p>}
            {open.sales.map((sale) => (
              <label key={sale.id} className="flex items-center gap-2">
                <Checkbox checked={selection.sales.includes(sale.id)} onCheckedChange={() => toggle('sales', sale.id)} />
                {t('דיווח מכירות', 'Sales report')} {sale.sale_date} - {money(sale.total_value)}
              </label>
            ))}
            {open.deliveries.map((delivery) => (
              <label key={delivery.id} className="flex items-center gap-2">
                <Checkbox checked={selection.deliveries.includes(delivery.id)} onCheckedChange={() => toggle('deliveries', delivery.id)} />
                {t('אספקה', 'Delivery')} {delivery.delivery_date} - {money(delivery.total_value)}
              </label>
            ))}
          </div>
        </Field>
      )}

      {storeId && type === 'delivery_note' && (
        <Field label={t('אספקות', 'Deliveries')}>
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border p-2 text-sm">
            {storeDeliveries.map((delivery) => (
              <label key={delivery.id} className="flex items-center gap-2">
                <Checkbox checked={selection.deliveries.includes(delivery.id)} onCheckedChange={() => toggle('deliveries', delivery.id)} />
                {delivery.delivery_date} - {delivery.total_units || 0} {t('יח׳', 'units')} - {money(delivery.total_value)}
              </label>
            ))}
          </div>
        </Field>
      )}

      {type === 'receipt' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">{t('אמצעי תשלום', 'Payment methods')}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => patch({ payments: [...draft.payments, { method: 'cash', details: '', date: draft.issue_date, amount: 0 }] })}>
              <Plus className="h-4 w-4" />{t('הוספה', 'Add')}
            </Button>
          </div>
          {draft.payments.map((payment, index) => (
            <div key={index} className="grid gap-2 sm:grid-cols-[9rem_1fr_9rem_7rem_auto]">
              <Select value={payment.method} onValueChange={(method) => editPayment(index, { method })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{PAYMENT_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{t(m.he, m.en)}</SelectItem>)}</SelectContent>
              </Select>
              <Input placeholder={t("אסמכתא (מס' צ'ק / העברה / כרטיס)", 'Reference (cheque / transfer / card)')} value={payment.details} onChange={(e) => editPayment(index, { details: e.target.value })} />
              <Input type="date" value={payment.date} onChange={(e) => editPayment(index, { date: e.target.value })} />
              <Input type="number" step="0.01" dir="ltr" value={payment.amount} onChange={(e) => editPayment(index, { amount: e.target.value })} />
              <Button type="button" size="icon" variant="ghost" disabled={draft.payments.length === 1} onClick={() => patch({ payments: draft.payments.filter((_, i) => i !== index) })}><Trash2 className="h-4 w-4" /></Button>
              {payment.method === 'check' && (
                <div className="col-span-full grid gap-2 sm:grid-cols-3">
                  <Input type="number" min="1" placeholder={t('קוד בנק', 'Bank ID')} value={payment.bank_id || ''} onChange={(e) => editPayment(index, { bank_id: e.target.value })} />
                  <Input placeholder={t('סניף', 'Branch')} value={payment.bank_branch || ''} onChange={(e) => editPayment(index, { bank_branch: e.target.value })} />
                  <Input placeholder={t('חשבון', 'Account')} value={payment.bank_account || ''} onChange={(e) => editPayment(index, { bank_account: e.target.value })} />
                </div>
              )}
            </div>
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('ניכוי מס במקור (₪)', 'Tax withheld at source (ILS)')}>
              <Input type="number" step="0.01" min="0" dir="ltr" value={draft.withholding_tax} onChange={(e) => patch({ withholding_tax: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Checkbox checked={recordPayments} onCheckedChange={(v) => setRecordPayments(v === true)} />
              {t('רשום גם בתשלומים שהתקבלו (מעדכן את יתרת החנות)', 'Also record in Payments (updates the store balance)')}
            </label>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">{t('שורות', 'Lines')}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => patch({ lines: [...draft.lines, { description: '', quantity: 1, unit_price: 0, line_value: 0 }] })}>
              <Plus className="h-4 w-4" />{t('שורה', 'Line')}
            </Button>
          </div>
          {draft.lines.map((line, index) => (
            <div key={index} className="grid gap-2 sm:grid-cols-[1fr_6rem_7rem_7rem_auto]">
              <Input value={line.description} onChange={(e) => editLine(index, { description: e.target.value })} />
              <Input type="number" min="0" dir="ltr" value={line.quantity} onChange={(e) => editLine(index, { quantity: e.target.value })} />
              <Input type="number" step="0.01" dir="ltr" value={line.unit_price} onChange={(e) => editLine(index, { unit_price: e.target.value })} />
              <div className="flex items-center px-2 text-sm font-medium" dir="ltr">{money(line.line_value)}</div>
              <Button type="button" size="icon" variant="ghost" onClick={() => patch({ lines: draft.lines.filter((_, i) => i !== index) })}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-lg bg-muted/50 p-3 text-sm">
        {type === 'receipt' ? (
          <div className="flex justify-between font-bold"><span>{t('סה"כ התקבל', 'Total received')}</span><span>{money(totals.received)}</span></div>
        ) : (
          <>
            {draft.vat_mode !== 'none' && (
              <>
                <div className="flex justify-between"><span>{t('לפני מע"מ', 'Before VAT')}</span><span>{money(totals.subtotal)}</span></div>
                <div className="flex justify-between"><span>{t(`מע"מ (${draft.vat_rate}%)`, `VAT (${draft.vat_rate}%)`)}</span><span>{money(totals.vat_amount)}</span></div>
              </>
            )}
            <div className="flex justify-between font-bold"><span>{t('סה"כ', 'Total')}</span><span>{money(totals.total)}</span></div>
          </>
        )}
      </div>

      <Field label={t('הערות', 'Notes')}><Textarea rows={2} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} /></Field>

      {!draft.customer.email && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {t('YPAY דורשת כתובת אימייל ללקוח. יש להוסיף אימייל בכרטיס החנות לפני הפקת המסמך.', 'YPAY requires a customer e-mail address. Add one to the store record before issuing this document.')}
        </p>
      )}
      {isDesktop && (
        <div className="space-y-2 rounded-lg border p-3 text-sm">
          <p>{t('המסמך הרשמי יופק וייחתם דיגיטלית דרך YPAY. שליחה ללקוח היא פעולה נפרדת מכפתור האימייל ברשימת המסמכים.', 'The official document will be issued and digitally signed by YPAY. Sending it to the customer is a separate action from the e-mail button in the document list.')}</p>
          {!navigator.onLine && (
            <p className="flex items-center gap-1 text-amber-700"><WifiOff className="h-4 w-4" />{t('אין חיבור לרשת. ההפקה תמתין ותבוצע אוטומטית כשהרשת תחזור.', 'You are offline. Issuance will wait and run automatically when the network returns.')}</p>
          )}
        </div>
      )}
    </FormDialog>
  );
}
