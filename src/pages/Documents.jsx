import React, { useMemo, useState } from 'react';
import { AlertTriangle, Eye, FilePlus2, FileText, Mail, RefreshCw, WifiOff, XCircle, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { useAppData } from '@/hooks/useAppData';
import { useDocuments } from '@/hooks/useDocuments';
import { useLang } from '@/lib/lang';
import { isDesktop } from '@/lib/runtime';
import { requestDocumentSync } from '@/lib/documentService';
import { todayISO } from '@/lib/logic/format';
import { buildDraft, DOCUMENT_TYPES, invoicesAwaitingReceipt, storesReadyToInvoice } from '@/lib/logic/documents';
import PageHeader from '@/components/shared/PageHeader';
import Section from '@/components/shared/Section';
import DataTable from '@/components/shared/DataTable';
import EmptyState from '@/components/shared/EmptyState';
import LoadingBlock from '@/components/shared/LoadingBlock';
import SearchInput from '@/components/shared/SearchInput';
import StoreName from '@/components/shared/StoreName';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import DocumentForm from '@/components/documents/DocumentForm';
import DocumentPreview from '@/components/documents/DocumentPreview';

const TONES = {
  ok: 'bg-emerald-100 text-emerald-800',
  wait: 'bg-amber-100 text-amber-800',
  bad: 'bg-rose-100 text-rose-800',
  mute: 'bg-muted text-muted-foreground',
};
const Pill = ({ tone, children, title }) => <span title={title} className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;

export default function Documents() {
  const { t, money, date } = useLang();
  const { data, model } = useAppData();
  const { settings, issue, retry, requestEmail, retryYpay, cancel } = useDocuments();
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [ambiguousTarget, setAmbiguousTarget] = useState(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [busy, setBusy] = useState('');
  const documents = useMemo(() => data?.documents || [], [data]);
  const ready = useMemo(() => (data ? storesReadyToInvoice(data) : []), [data]);
  const unreceipted = useMemo(() => invoicesAwaitingReceipt(documents), [documents]);
  const undelivered = useMemo(() => {
    const noted = new Set(documents.filter((doc) => doc.type === 'delivery_note' && doc.status !== 'cancelled').flatMap((doc) => doc.source_delivery_ids || []));
    return (data?.deliveries || []).filter((delivery) => !noted.has(delivery.id)).sort((a, b) => String(b.delivery_date).localeCompare(String(a.delivery_date))).slice(0, 15);
  }, [data, documents]);
  if (!model) return <LoadingBlock />;

  const storeOf = (id) => model.storeById[id];
  const pending = documents.filter((doc) => doc.status !== 'cancelled' &&
    (doc.ypay_status === 'pending' || doc.ypay_pdf_status === 'pending' || doc.ypay_link_status === 'pending' || doc.email_status === 'pending'));
  const failed = documents.filter((doc) => doc.ypay_status === 'failed' || doc.ypay_status === 'unknown' || doc.ypay_pdf_status === 'failed' || doc.ypay_link_status === 'failed' || doc.email_status === 'failed');

  const done = (result, doc) => {
    if (result.ok) toast({ title: t(`${DOCUMENT_TYPES[doc.type].he} נשמרה ונשלחה להפקה ב-YPAY`, `${DOCUMENT_TYPES[doc.type].en} queued for YPAY issuance`) });
    else toast({ title: result.message, variant: 'destructive' });
  };
  const quick = async (key, draftArgs) => {
    setBusy(key);
    const draft = buildDraft({ settings, today: todayISO(), canSend: isDesktop, otherProducts: data.otherProducts, ...draftArgs });
    done(await issue(draft), draft);
    setBusy('');
  };

  const rows = documents.filter((doc) =>
    (typeFilter === 'all' || doc.type === typeFilter)
    && (!query || `${doc.number} ${doc.customer?.name || ''}`.toLowerCase().includes(query.toLowerCase()))
  );

  const statusCell = (doc) => {
    if (doc.status === 'cancelled') return <Pill tone="mute">{t('בוטל', 'Cancelled')}</Pill>;
    return (
      <div className="flex flex-wrap gap-1">
        {doc.ypay_requested && (
          <Pill tone={{ issued: 'ok', pending: 'wait', failed: 'bad', unknown: 'bad' }[doc.ypay_status] || 'mute'} title={doc.last_error}>
            {{ issued: t('הופק ב-YPAY', 'Issued by YPAY'), pending: t('ממתין ל-YPAY', 'Waiting for YPAY'), failed: t('הפקת YPAY נכשלה', 'YPAY issue failed'), unknown: t('יש לבדוק ב-YPAY', 'Check YPAY before retry') }[doc.ypay_status]}
          </Pill>
        )}
        {doc.ypay_pdf_status === 'pending' && <Pill tone="wait">{t('מוריד PDF', 'Downloading PDF')}</Pill>}
        {doc.ypay_link_status === 'failed' && <Pill tone="bad" title={doc.last_error}>{t('קישור קבלה נכשל', 'Receipt link failed')}</Pill>}
        {doc.email_requested && (
          <Pill tone={{ sent: 'ok', pending: 'wait', failed: 'bad' }[doc.email_status] || 'mute'} title={doc.last_error}>
            {{ sent: t('נשלח', 'Sent'), pending: t('שליחה ממתינה', 'Send pending'), failed: t('השליחה נכשלה', 'Send failed') }[doc.email_status]}
          </Pill>
        )}
        {!doc.ypay_requested && !doc.email_requested && <span className="text-muted-foreground">—</span>}
      </div>
    );
  };

  const iconButton = (title, Icon, onClick, className = '') => (
    <Button type="button" variant="ghost" size="icon" className={`h-8 w-8 ${className}`} title={title} onClick={onClick}><Icon className="h-4 w-4" /></Button>
  );

  const columns = [
    { key: 'type', header: t('סוג', 'Type'), sort: (doc) => doc.type, cell: (doc) => t(DOCUMENT_TYPES[doc.type].he, DOCUMENT_TYPES[doc.type].en) },
    { key: 'number', header: t('מספר', 'Number'), sort: (doc) => doc.number, cell: (doc) => <b>{doc.number}</b> },
    { key: 'date', header: t('תאריך', 'Date'), sort: (doc) => doc.issue_date, cell: (doc) => date(doc.issue_date) },
    { key: 'store', header: t('חנות', 'Store'), sort: (doc) => doc.customer?.name || '', cell: (doc) => (storeOf(doc.store_id) ? <StoreName store={storeOf(doc.store_id)} /> : doc.customer?.name) },
    { key: 'total', header: t('סכום', 'Total'), sort: (doc) => doc.total, cell: (doc) => <b>{money(doc.total)}</b> },
    { key: 'status', header: t('סטטוס', 'Status'), cell: statusCell },
    {
      key: 'actions', header: '', align: 'end',
      cell: (doc) => (
        <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          {iconButton(t('תצוגה', 'View'), Eye, () => setPreview(doc))}
          {doc.type === 'invoice' && doc.status !== 'cancelled' && unreceipted.some((inv) => inv.id === doc.id)
            && iconButton(t('הפקת קבלה', 'Create receipt'), FileText, () => setForm({ type: 'receipt', invoiceId: doc.id }), 'text-emerald-700')}
          {isDesktop && doc.status !== 'cancelled' && doc.ypay_status === 'failed' && iconButton(t('ניסיון הפקה חוזר ב-YPAY', 'Retry YPAY issue'), RefreshCw, () => retryYpay(doc), 'text-amber-700')}
          {isDesktop && doc.status !== 'cancelled' && doc.ypay_status === 'unknown' && iconButton(t('בדיקה ואישור ניסיון חוזר', 'Check and confirm YPAY retry'), AlertTriangle, () => setAmbiguousTarget(doc), 'text-rose-700')}
          {isDesktop && doc.status !== 'cancelled' && doc.ypay_pdf_status === 'failed' && iconButton(t('ניסיון הורדת PDF חוזר', 'Retry PDF download'), RefreshCw, () => retryYpay(doc), 'text-amber-700')}
          {isDesktop && doc.status !== 'cancelled' && doc.ypay_link_status === 'failed' && iconButton(t('ניסיון קישור קבלה חוזר', 'Retry receipt link'), RefreshCw, () => retryYpay(doc), 'text-amber-700')}
          {isDesktop && doc.status !== 'cancelled' && doc.ypay_pdf_status === 'saved' && doc.email_status !== 'pending' && iconButton(
            doc.email_status === 'sent' ? t('שליחה חוזרת', 'Send again') : t('שליחה במייל', 'Send by e-mail'), Mail,
            () => {
              const to = doc.email_to || storeOf(doc.store_id)?.email || window.prompt(t('כתובת מייל של הנמען:', 'Recipient e-mail address:'), '');
              if (to) requestEmail(doc, to);
            }
          )}
          {doc.email_status === 'failed' && iconButton(t('ניסיון מייל חוזר', 'Retry e-mail'), RefreshCw, () => retry(doc), 'text-amber-700')}
          {doc.status !== 'cancelled' && ['none', 'failed'].includes(doc.ypay_status) && iconButton(t('ביטול מסמך מקומי', 'Cancel local document'), XCircle, () => setCancelTarget(doc), 'text-destructive')}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('מסמכים', 'Documents')}
        subtitle={t('תעודות משלוח, חשבוניות וקבלות רשמיות המופקות ונחתמות ב-YPAY; שליחה ללקוח נעשית בנפרד דרך Gmail.', 'Official delivery notes, invoices and receipts issued and digitally signed by YPAY; send them separately via Gmail.')}
        actions={['delivery_note', 'invoice', 'receipt'].map((type) => (
          <Button key={type} variant={type === 'invoice' ? 'default' : 'outline'} onClick={() => setForm({ type })}>
            <FilePlus2 className="h-4 w-4" />{t(DOCUMENT_TYPES[type].he, DOCUMENT_TYPES[type].en)}
          </Button>
        ))}
      />

      {(pending.length > 0 || failed.length > 0) && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <WifiOff className="h-4 w-4" />
          <span>
            {pending.length > 0 && t(`${pending.length} מסמכים ממתינים להפקה ב-YPAY/הורדת PDF/שליחה — יטופלו אוטומטית כשתהיה רשת. `, `${pending.length} documents are waiting for YPAY issuance, PDF download or e-mail and will resume when online. `)}
            {failed.length > 0 && t(`${failed.length} נכשלו או דורשים בדיקה וניסיון חוזר ידני.`, `${failed.length} failed or need checking and a manual retry.`)}
          </span>
          <Button size="sm" variant="outline" onClick={requestDocumentSync}><RefreshCw className="h-4 w-4" />{t('נסה עכשיו', 'Try now')}</Button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={t('חנויות לחיוב בחשבונית', 'Stores ready to invoice')} description={t('כל מה שנמכר ועדיין לא חויב.', 'Everything sold and not yet invoiced.')} bodyClassName="p-0">
          {!ready.length ? (
            <div className="p-5 text-sm text-muted-foreground">{t('אין חנויות עם פריטים פתוחים לחיוב.', 'No stores have items waiting to be invoiced.')}</div>
          ) : ready.map(({ store, sales, deliveries, units, amount }) => (
            <div key={store.id} className="flex items-center justify-between gap-3 border-b px-5 py-3 last:border-0">
              <div className="min-w-0"><StoreName store={store} /><div className="text-xs text-muted-foreground">{units} {t('יח׳', 'units')} · {money(amount)}</div></div>
              <div className="flex gap-1">
                <Button size="sm" disabled={busy === `inv-${store.id}`} onClick={() => quick(`inv-${store.id}`, { type: 'invoice', store, sales, deliveries })}><Zap className="h-4 w-4" />{t('הפק חשבונית', 'Issue invoice')}</Button>
                <Button size="sm" variant="outline" onClick={() => setForm({ type: 'invoice', storeId: store.id })}>{t('עריכה', 'Edit')}</Button>
              </div>
            </div>
          ))}
        </Section>

        <Section title={t('חשבוניות ממתינות לקבלה', 'Invoices awaiting a receipt')} description={t('לאחר קבלת התשלום.', 'Once payment is received.')} bodyClassName="p-0">
          {!unreceipted.length ? (
            <div className="p-5 text-sm text-muted-foreground">{t('כל החשבוניות קיבלו קבלה.', 'Every invoice has a receipt.')}</div>
          ) : unreceipted.map((doc) => (
            <div key={doc.id} className="flex items-center justify-between gap-3 border-b px-5 py-3 last:border-0">
              <div className="min-w-0"><b>{doc.number}</b> · {doc.customer?.name}<div className="text-xs text-muted-foreground">{date(doc.issue_date)} · {money(doc.total)}</div></div>
              <Button size="sm" onClick={() => setForm({ type: 'receipt', invoiceId: doc.id })}><FileText className="h-4 w-4" />{t('הפק קבלה', 'Issue receipt')}</Button>
            </div>
          ))}
        </Section>
      </div>

      <Section className="mt-6" title={t('אספקות ללא תעודת משלוח', 'Deliveries without a delivery note')} bodyClassName="p-0">
        {!undelivered.length ? (
          <div className="p-5 text-sm text-muted-foreground">{t('לכל האספקות יש תעודת משלוח.', 'Every delivery has a delivery note.')}</div>
        ) : undelivered.map((delivery) => (
          <div key={delivery.id} className="flex items-center justify-between gap-3 border-b px-5 py-3 last:border-0">
            <div className="min-w-0"><StoreName store={storeOf(delivery.store_id)} /><div className="text-xs text-muted-foreground">{date(delivery.delivery_date)} · {delivery.total_units || 0} {t('יח׳', 'units')} · {money(delivery.total_value)}</div></div>
            <div className="flex gap-1">
              <Button size="sm" disabled={busy === `dn-${delivery.id}`} onClick={() => quick(`dn-${delivery.id}`, { type: 'delivery_note', store: storeOf(delivery.store_id), deliveries: [delivery] })}><Zap className="h-4 w-4" />{t('הפק תעודת משלוח', 'Issue delivery note')}</Button>
              <Button size="sm" variant="outline" onClick={() => setForm({ type: 'delivery_note', deliveryId: delivery.id })}>{t('עריכה', 'Edit')}</Button>
            </div>
          </div>
        ))}
      </Section>

      <Section
        className="mt-6" bodyClassName="p-0" title={t('כל המסמכים', 'All documents')}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {['all', 'delivery_note', 'invoice', 'receipt'].map((type) => (
              <Button key={type} size="sm" variant={typeFilter === type ? 'default' : 'outline'} onClick={() => setTypeFilter(type)}>
                {type === 'all' ? t('הכל', 'All') : t(DOCUMENT_TYPES[type].plural_he, DOCUMENT_TYPES[type].en)}
              </Button>
            ))}
            <SearchInput className="w-56" value={query} onChange={setQuery} placeholder={t('מספר או לקוח...', 'Number or customer...')} />
          </div>
        )}
      >
        <DataTable
          columns={columns} rows={rows} initialSort={{ key: 'date', dir: 'desc' }} className="border-0 shadow-none"
          empty={<EmptyState icon={FileText} title={t('אין מסמכים', 'No documents')} text={t('הפיקו תעודת משלוח, חשבונית או קבלה.', 'Issue a delivery note, invoice or receipt.')} />}
        />
      </Section>

      {form && (
        <DocumentForm
          {...form}
          onClose={(record) => {
            setForm(null);
            if (record) {
              toast({ title: t(`${DOCUMENT_TYPES[record.type].he} ${record.number} הופקה`, `${DOCUMENT_TYPES[record.type].en} ${record.number} issued`) });
              setPreview(record);
            }
          }}
        />
      )}
      {preview && <DocumentPreview doc={documents.find((doc) => doc.id === preview.id) || preview} onClose={() => setPreview(null)} />}
      {cancelTarget && (
        <ConfirmDialog
          open
          title={t('לבטל את המסמך?', 'Cancel this document?')}
          text={t('המסמך יסומן כמבוטל והפריטים יחזרו להיות פתוחים להפקה מחדש. המספר לא ישוחזר.', 'The document is marked cancelled and its items become available to issue again. The number is not reused.')}
          confirmLabel={t('ביטול מסמך', 'Cancel document')}
          onClose={() => setCancelTarget(null)}
          onConfirm={async () => { await cancel(cancelTarget); setCancelTarget(null); }}
        />
      )}
      {ambiguousTarget && (
        <ConfirmDialog
          title={t('האם לבדוק לפני ניסיון חוזר?', 'Check YPAY before retrying?')}
          text={t(
            `לא התקבלה תשובה מ-YPAY לאחר שליחת הבקשה למסמך ${ambiguousTarget.number}. ייתכן שהמסמך כבר הופק. בדקו תחילה בחשבון YPAY. אם המסמך לא קיים שם, אפשר לאשר ניסיון חוזר שעלול ליצור מסמך כפול.`,
            `YPAY did not return a response after the request for document ${ambiguousTarget.number}. It may already have been issued. Check your YPAY account first. Retry only if it is not there; otherwise this could create a duplicate official document.`
          )}
          confirmLabel={t('בדקתי — נסה שוב', 'Checked — retry')}
          onClose={() => setAmbiguousTarget(null)}
          onConfirm={async () => { await retryYpay(ambiguousTarget); setAmbiguousTarget(null); }}
        />
      )}
    </>
  );
}
