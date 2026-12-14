// Impure side of documents: logo loading, PDF/HTML, and the offline-tolerant signature / e-mail queue.
import { dataLayer } from '@/data/dataLayer';
import { LOGO_URL } from '@/lib/brand';
import { QUERY_KEY } from '@/hooks/useAppData';
import { isDesktop } from '@/lib/runtime';
import { renderDocumentHtml } from '@/lib/logic/documentHtml';
import { applyTemplate, DOCUMENT_TYPES, nextPendingStep, parseDocumentSettings } from '@/lib/logic/documents';
import { buildYpayDocumentRequest } from '@/lib/logic/ypay';

export const DOCUMENT_LOGO_SETTING = 'document_logo';
export const DOCUMENT_SYNC_EVENT = 'littlemiss:documents-sync';

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

function bundledLogoDataUrl() {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d').drawImage(image, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => resolve('');
    image.src = LOGO_URL;
  });
}

let logoCache = { ref: null, value: '' };
export async function loadLogoDataUrl(settings) {
  const ref = (settings || []).find((setting) => setting.key === DOCUMENT_LOGO_SETTING)?.value || '';
  if (logoCache.ref === ref && logoCache.value) return logoCache.value;
  let value = '';
  if (ref) {
    try {
      const asset = await dataLayer.resolveFileAsset(ref);
      value = await blobToDataUrl(await (await fetch(asset.url)).blob());
    } catch {
      value = '';
    }
  }
  if (!value) value = await bundledLogoDataUrl();
  logoCache = { ref, value };
  return value;
}

export async function buildDocumentHtml(doc, appSettings) {
  return renderDocumentHtml(doc, { logoDataUrl: await loadLogoDataUrl(appSettings) });
}

export const documentFilename = (doc) => `${doc.type}-${doc.number}.pdf`;

export async function savePdf(doc, appSettings) {
  if (!isDesktop) return { ok: false, error: 'PDF export is available in the desktop app.' };
  return window.littlemissDesktop.savePdf({
    html: await buildDocumentHtml(doc, appSettings), signedFileRef: doc.signed_file, filename: documentFilename(doc),
  });
}

export async function printDocument(doc, appSettings) {
  return window.littlemissDesktop.printDocument(await buildDocumentHtml(doc, appSettings));
}

const OFFLINE_NOTE = 'ממתין לחיבור לרשת';
let syncRunning = false;

// YPAY creation is queued while offline. An interrupted create request is marked ambiguous to
// prevent an automatic duplicate official document; PDF downloads and e-mail can be retried safely.
export async function syncDocuments(queryClient) {
  if (!isDesktop || syncRunning || !navigator.onLine) return;
  const data = queryClient.getQueryData(QUERY_KEY);
  if (!data) return;
  const appSettings = data.settings || [];
  const settings = parseDocumentSettings(appSettings);
  syncRunning = true;
  let changed = false;
  try {
    for (const original of data.documents || []) {
      let doc = original;
      for (let step = nextPendingStep(doc); step; step = nextPendingStep(doc)) {
        const label = DOCUMENT_TYPES[doc.type].he;
        if (step === 'ypay') {
          let result;
          let request;
          try {
            request = buildYpayDocumentRequest(doc, { invoiceType: settings.ypay_invoice_type });
            result = await window.littlemissDesktop.createYpayDocument(request);
          } catch (error) {
            result = { ok: false, error: error.message || String(error), network: false };
          }
          if (result.ok) {
            doc = await dataLayer.update('documents', doc.id, {
              number: Number(result.serialNumber) || result.serialNumber,
              ypay_doc_type: request.docType,
              ypay_serial: String(result.serialNumber),
              ypay_url: result.url,
              ypay_status: 'issued',
              ypay_pdf_status: 'pending',
              last_error: result.downloadError || result.financialsError || '',
              ...(result.financials || {}),
            });
            changed = true;
            if (!result.downloadPending) {
              const signed_file = await dataLayer.uploadPrivateFile(new File([result.bytes], documentFilename(doc), { type: 'application/pdf' }));
              doc = await dataLayer.update('documents', doc.id, { signed_file, ypay_pdf_status: 'saved', last_error: result.financialsError || '' });
            }
          } else if (result.ambiguous) {
            doc = await dataLayer.update('documents', doc.id, { ypay_status: 'unknown', last_error: result.error });
            changed = true;
            break;
          } else if (result.network) {
            if (doc.last_error !== result.error) {
              doc = await dataLayer.update('documents', doc.id, { last_error: result.error || OFFLINE_NOTE });
              changed = true;
            }
            return;
          } else {
            doc = await dataLayer.update('documents', doc.id, { ypay_status: 'failed', last_error: result.error });
            changed = true;
            break;
          }
        } else if (step === 'ypay_pdf') {
          const result = await window.littlemissDesktop.downloadYpayDocument(doc.ypay_url);
          if (result.ok) {
            const signed_file = await dataLayer.uploadPrivateFile(new File([result.bytes], documentFilename(doc), { type: 'application/pdf' }));
            doc = await dataLayer.update('documents', doc.id, { signed_file, ypay_pdf_status: 'saved', last_error: '' });
            changed = true;
          } else if (result.network) {
            return;
          } else {
            doc = await dataLayer.update('documents', doc.id, { ypay_pdf_status: 'failed', last_error: result.error });
            changed = true;
            break;
          }
        } else if (step === 'ypay_link') {
          const invoice = (data.documents || []).find((item) => item.id === doc.related_document_id);
          if (!invoice?.ypay_doc_type || !invoice?.ypay_serial) {
            if (invoice?.ypay_status === 'pending' || invoice?.ypay_status === 'unknown') break;
            doc = await dataLayer.update('documents', doc.id, {
              ypay_link_status: 'failed',
              last_error: 'The related invoice has not been issued in YPAY yet.',
            });
            changed = true;
            break;
          }
          const result = await window.littlemissDesktop.linkYpayDocuments({
            docType: Number(invoice.ypay_doc_type),
            serialNumber: Number(invoice.ypay_serial),
            linkDocType: Number(doc.ypay_doc_type),
            linkSerialNumber: Number(doc.ypay_serial),
          });
          if (result.ok) {
            doc = await dataLayer.update('documents', doc.id, { ypay_link_status: 'linked', last_error: '' });
            changed = true;
          } else if (result.network) {
            return;
          } else {
            doc = await dataLayer.update('documents', doc.id, { ypay_link_status: 'failed', last_error: result.error });
            changed = true;
            break;
          }
        } else {
          const html = await buildDocumentHtml(doc, appSettings);
          const result = await window.littlemissDesktop.emailDocument({
              html,
              signedFileRef: doc.signed_file,
              from: settings.gmail_address,
              to: doc.email_to,
              filename: documentFilename(doc),
              subject: applyTemplate(settings.email_subject, { type: label, number: doc.number, business: settings.business_name || settings.owner_name, customer: doc.customer?.name, total: `${doc.total.toFixed(2)} ₪` }),
              body: applyTemplate(settings.email_body, { type: label, number: doc.number, business: settings.business_name || settings.owner_name, customer: doc.customer?.name, total: `${doc.total.toFixed(2)} ₪` }),
            });
          if (result.ok) {
            doc = await dataLayer.update('documents', doc.id, { email_status: 'sent', sent_at: new Date().toISOString(), last_error: '' });
            changed = true;
          } else if (result.network) {
            if (doc.last_error !== result.error) {
              doc = await dataLayer.update('documents', doc.id, { last_error: result.error || OFFLINE_NOTE });
              changed = true;
            }
            return;
          } else {
            doc = await dataLayer.update('documents', doc.id, { email_status: 'failed', last_error: result.error });
            changed = true;
            break;
          }
        }
      }
    }
  } finally {
    syncRunning = false;
    if (changed) {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      requestDocumentSync();
    }
  }
}

export const requestDocumentSync = () => window.dispatchEvent(new Event(DOCUMENT_SYNC_EVENT));
