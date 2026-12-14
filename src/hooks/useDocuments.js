import { useQueryClient } from '@tanstack/react-query';
import { dataLayer } from '@/data/dataLayer';
import { useAppData, QUERY_KEY } from '@/hooks/useAppData';
import { useLang } from '@/lib/lang';
import { finalizeDocument, parseDocumentSettings } from '@/lib/logic/documents';
import { requestDocumentSync } from '@/lib/documentService';

export function useDocuments() {
  const qc = useQueryClient();
  const { data } = useAppData();
  const { t } = useLang();
  const settings = parseDocumentSettings(data?.settings);

  // Issues a document from a draft. Receipts can also record the payments they confirm.
  async function issue(draft, { recordPayments = false } = {}) {
    try {
      let payment_ids = [];
      if (draft.type === 'receipt' && recordPayments) {
        const created = await dataLayer.bulkCreate('payments', draft.payments.filter((payment) => Number(payment.amount) > 0).map((payment) => ({
          store_id: draft.store_id,
          payment_date: payment.date,
          amount: Number(payment.amount),
          method: payment.method,
          reference: payment.details || '',
          notes: draft.related_number ? `קבלה לחשבונית ${draft.related_number}` : 'קבלה',
        })));
        payment_ids = created.map((payment) => payment.id);
      }
      const doc = await dataLayer.create('documents', { ...finalizeDocument(draft, settings, data.documents), payment_ids });
      await qc.invalidateQueries({ queryKey: QUERY_KEY });
      requestDocumentSync();
      return { ok: true, record: doc };
    } catch (error) {
      await qc.invalidateQueries({ queryKey: QUERY_KEY });
      return { ok: false, message: t(`הפקת המסמך נכשלה: ${error.message}`, `Could not issue the document: ${error.message}`) };
    }
  }

  async function update(id, patch) {
    await dataLayer.update('documents', id, patch);
    await qc.invalidateQueries({ queryKey: QUERY_KEY });
    requestDocumentSync();
  }

  const retry = (doc) => update(doc.id, {
    ...(doc.email_status === 'failed' ? { email_status: 'pending' } : {}),
    last_error: '',
  });

  const requestEmail = (doc, to) => update(doc.id, { email_requested: true, email_to: to, email_status: 'pending', last_error: '' });
  const retryYpay = (doc) => update(doc.id, {
    ...(doc.ypay_status === 'failed' || doc.ypay_status === 'unknown' ? { ypay_status: 'pending' } : {}),
    ...(doc.ypay_pdf_status === 'failed' ? { ypay_pdf_status: 'pending' } : {}),
    ...(doc.ypay_link_status === 'failed' ? { ypay_link_status: 'pending' } : {}),
    last_error: '',
  });
  const cancel = (doc) => update(doc.id, { status: 'cancelled' });

  return { settings, issue, retry, requestEmail, retryYpay, cancel };
}
