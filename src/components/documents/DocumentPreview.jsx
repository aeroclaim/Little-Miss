import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAppData } from '@/hooks/useAppData';
import { useLang } from '@/lib/lang';
import { isDesktop } from '@/lib/runtime';
import { buildDocumentHtml, printDocument, savePdf } from '@/lib/documentService';
import { documentTitle } from '@/lib/logic/documentHtml';
import { dataLayer } from '@/data/dataLayer';

export default function DocumentPreview({ doc, onClose }) {
  const { t } = useLang();
  const { data } = useAppData();
  const [html, setHtml] = useState('');
  const [officialPdf, setOfficialPdf] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    let pdfUrl = '';
    setOfficialPdf('');
    Promise.all([
      buildDocumentHtml(doc, data.settings),
      doc.signed_file ? dataLayer.resolveFileUrl(doc.signed_file) : Promise.resolve(''),
    ]).then(([value, url]) => {
      if (!active) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      setHtml(value);
      pdfUrl = url;
      setOfficialPdf(url);
    }).catch((error) => {
      if (active) setMessage(error.message || t('טעינת המסמך נכשלה', 'Could not load document'));
    });
    return () => {
      active = false;
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [doc, data.settings, t]);

  const run = async (action) => {
    const result = await action(doc, data.settings);
    setMessage(result?.ok === false && !result.canceled ? result.error || t('הפעולה נכשלה', 'The action failed') : '');
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex h-[92vh] max-w-4xl flex-col gap-3">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>{documentTitle(doc)}</DialogTitle>
          <DialogDescription className="sr-only">{documentTitle(doc)}</DialogDescription>
        </DialogHeader>
        <iframe title={documentTitle(doc)} {...(officialPdf ? { src: officialPdf } : { sandbox: '', srcDoc: html })} className="w-full flex-1 rounded-lg border bg-white" />
        {message && <p className="text-sm text-destructive">{message}</p>}
        {isDesktop && (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => run(printDocument)}><Printer className="h-4 w-4" />{t('הדפסה', 'Print')}</Button>
            <Button onClick={() => run(savePdf)}><Download className="h-4 w-4" />{t('שמירה כ-PDF', 'Save as PDF')}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
