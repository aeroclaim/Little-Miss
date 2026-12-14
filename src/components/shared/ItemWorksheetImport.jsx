import React, { useRef, useState } from 'react';
import { FileSpreadsheet, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLang } from '@/lib/lang';
import { readItemWorksheet } from '@/lib/logic/worksheetImport';

export default function ItemWorksheetImport({ entries, onChange }) {
  const { t, num } = useLang();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const importFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await readItemWorksheet(file, entries);
      onChange((current) => {
        const next = { ...current };
        for (const [key, quantity] of Object.entries(result.quantities)) {
          next[key] = String((Number(current[key]) || 0) + quantity);
        }
        return next;
      });
      setMessage(t(
        `נוספו ${num(result.importedRows)} שורות. זוהו העמודות „${result.identifierTitle}” ו„${result.quantityTitle}”.${result.unknownIdentifiers.length ? ` ${result.unknownIdentifiers.length} מספרים לא נמצאו ונשארו ללא שינוי.` : ''}`,
        `Added ${num(result.importedRows)} rows. Detected “${result.identifierTitle}” and “${result.quantityTitle}”.${result.unknownIdentifiers.length ? ` ${result.unknownIdentifiers.length} item numbers were not found and were skipped.` : ''}`
      ));
    } catch (importError) {
      setError(importError.message || t('ייבוא הגיליון נכשל.', 'Could not import the worksheet.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        onChange={importFile}
        className="hidden"
      />
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
        {t('ייבוא גיליון', 'Import worksheet')}
      </Button>
      {(message || error) && (
        <p role={error ? 'alert' : 'status'} className={`text-xs ${error ? 'text-destructive' : 'text-muted-foreground'}`}>
          {error || message}
        </p>
      )}
    </div>
  );
}
