import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppData } from '@/hooks/useAppData';
import { DOCUMENT_SYNC_EVENT, syncDocuments } from '@/lib/documentService';

// Retries pending signatures and e-mails whenever the data loads, the network returns, or on a timer.
export default function DocumentSync() {
  const qc = useQueryClient();
  const { data } = useAppData();
  const loaded = !!data;

  useEffect(() => {
    if (!loaded) return undefined;
    const run = () => { syncDocuments(qc).catch((error) => console.error('Document sync failed:', error)); };
    run();
    window.addEventListener('online', run);
    window.addEventListener(DOCUMENT_SYNC_EVENT, run);
    const timer = setInterval(run, 60000);
    return () => {
      window.removeEventListener('online', run);
      window.removeEventListener(DOCUMENT_SYNC_EVENT, run);
      clearInterval(timer);
    };
  }, [loaded, qc]);

  return null;
}
