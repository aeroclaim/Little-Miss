// Impure side of documents: logo loading, PDF/HTML, and the offline-tolerant signature / e-mail queue.
import { dataLayer } from '@/data/dataLayer';
import { LOGO_URL } from '@/lib/brand';
import { QUERY_KEY } from '@/hooks/useAppData';
import { isDesktop } from '@/lib/runtime';
import { renderDocumentHtml } from '@/lib/logic/documentHtml';
import { applyTemplate, DOCUMENT_TYPES, nextPendingStep, parseDocumentSettings } from '@/lib/logic/documents';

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

// Runs every outstanding signature / e-mail step. Network failures leave the step pending so
// it is retried automatically when the connection returns; other failures wait for a manual retry.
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
        const html = await buildDocumentHtml(doc, appSettings);
        const result = step === 'sign'
          ? await window.littlemissDesktop.signDocument({
              html,
              filename: documentFilename(doc),
              documentNumber: doc.number,
              documentLabel: label,
              docusign: {
                integrationKey: settings.docusign_integration_key,
                userId: settings.docusign_user_id,
                accountId: settings.docusign_account_id,
                environment: settings.docusign_environment,
                signerEmail: settings.gmail_address,
                signerName: settings.owner_name || settings.business_name,
              },
            })
          : await window.littlemissDesktop.emailDocument({
              html,
              signedFileRef: doc.signed_file,
              from: settings.gmail_address,
              to: doc.email_to,
              filename: documentFilename(doc),
              subject: applyTemplate(settings.email_subject, { type: label, number: doc.number, business: settings.business_name || settings.owner_name, customer: doc.customer?.name, total: `${doc.total.toFixed(2)} ₪` }),
              body: applyTemplate(settings.email_body, { type: label, number: doc.number, business: settings.business_name || settings.owner_name, customer: doc.customer?.name, total: `${doc.total.toFixed(2)} ₪` }),
            });
        let patch;
        if (result.ok && step === 'sign') {
          const signed_file = await dataLayer.uploadPrivateFile(new File([result.bytes], documentFilename(doc), { type: 'application/pdf' }));
          patch = { signature_status: 'signed', signed_file, last_error: '' };
        } else if (result.ok) {
          patch = { email_status: 'sent', sent_at: new Date().toISOString(), last_error: '' };
        } else if (result.network) {
          patch = { last_error: OFFLINE_NOTE };
        } else {
          patch = step === 'sign' ? { signature_status: 'failed', last_error: result.error } : { email_status: 'failed', last_error: result.error };
        }
        if (patch.last_error !== doc.last_error || result.ok || !result.network) {
          doc = await dataLayer.update('documents', doc.id, patch);
          changed = true;
        }
        if (!result.ok && result.network) return;
      }
    }
  } finally {
    syncRunning = false;
    if (changed) await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  }
}

export const requestDocumentSync = () => window.dispatchEvent(new Event(DOCUMENT_SYNC_EVENT));
