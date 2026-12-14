import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Scale } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import Field from '@/components/shared/Field';
import SerialBadge from '@/components/shared/SerialBadge';
import ViolationAlert from '@/components/shared/ViolationAlert';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { useAppData } from '@/hooks/useAppData';
import { useActions } from '@/hooks/useActions';
import { useLang } from '@/lib/lang';
import { balanceTownAssignments } from '@/lib/logic/townAssignments';
import { collectionLabel, normalizeIdentifier, UNNUMBERED_NOTEBOOK_ID } from '@/lib/logic/serials';
import { updateUnsavedChange } from '@/lib/unsavedChanges';

export default function TownAssignmentMatrixDialog({ onClose }) {
  const { t, lang } = useLang();
  const { data, model } = useAppData();
  const { saveTown } = useActions();
  const towns = useMemo(() => [...(data.towns || [])].sort((a, b) => a.name.localeCompare(b.name)), [data.towns]);
  const [assignments, setAssignments] = useState(() => Object.fromEntries(towns.map((town) => [
    town.name,
    new Set((town.assigned_serials || []).map(normalizeIdentifier).filter((serial) => serial !== null && serial !== UNNUMBERED_NOTEBOOK_ID)),
  ])));
  const [collectionId, setCollectionId] = useState('all');
  const [search, setSearch] = useState('');
  const [targetPercent, setTargetPercent] = useState('60');
  const [preview, setPreview] = useState(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const dialogId = useRef(Symbol('town-assignment-matrix'));
  const dirty = useRef(false);
  useEffect(() => () => updateUnsavedChange(dialogId.current, false), []);

  const markDirty = (event) => {
    if (event.target.closest?.('[data-unsaved-ignore]') || dirty.current) return;
    dirty.current = true;
    updateUnsavedChange(dialogId.current, true, lang);
  };
  const requestClose = () => {
    if (saving) return;
    if (dirty.current) {
      setDiscardOpen(true);
      return;
    }
    onClose();
  };
  const discardChanges = () => {
    if (saving) return;
    dirty.current = false;
    updateUnsavedChange(dialogId.current, false);
    setDiscardOpen(false);
    onClose();
  };

  const saleableNotebookCatalog = model.catalog.filter((entry) => entry.serial !== UNNUMBERED_NOTEBOOK_ID);
  const serials = saleableNotebookCatalog.map((entry) => entry.serial);
  const visibleEntries = saleableNotebookCatalog.filter((entry) => {
    const matchesCollection = collectionId === 'all' || entry.collection?.id === collectionId;
    const query = search.trim().toLocaleLowerCase();
    const matchesSearch = !query || String(entry.serial).toLocaleLowerCase().includes(query) ||
      String(entry.product?.name || '').toLocaleLowerCase().includes(query) ||
      String(entry.product?.name_en || '').toLocaleLowerCase().includes(query);
    return matchesCollection && matchesSearch;
  });
  const originalAssignments = Object.fromEntries(towns.map((town) => [
    town.name,
    new Set((town.assigned_serials || []).map(String)),
  ]));
  const changedTowns = towns.filter((town) => {
    const current = assignments[town.name] || new Set();
    const original = originalAssignments[town.name] || new Set();
    return current.size !== original.size || [...current].some((serial) => !original.has(String(serial)));
  });
  const target = Number(targetPercent);
  const validTarget = Number.isFinite(target) && target >= 0 && target <= 100;
  const targetPerTown = Math.ceil(serials.length * (validTarget ? target / 100 : 0));
  const getTownCount = (townName) => serials.reduce(
    (count, serial) => count + Number(assignments[townName]?.has(serial)),
    0
  );
  const getItemCount = (serial) => towns.reduce(
    (count, town) => count + Number(assignments[town.name]?.has(serial)),
    0
  );

  const toggleAssignment = (townName, serial, checked) => {
    setAssignments((current) => {
      const next = new Set(current[townName] || []);
      if (checked) next.add(serial);
      else next.delete(serial);
      return { ...current, [townName]: next };
    });
    setPreview(null);
  };

  const makePreview = () => {
    const result = balanceTownAssignments({
      towns: towns.map((town) => ({
        ...town,
        assigned_serials: [...(assignments[town.name] || [])],
      })),
      serials,
      targetRatio: target / 100,
    });
    setPreview(result);
  };

  const applyPreview = () => {
    if (!preview) return;
    setAssignments(Object.fromEntries(Object.entries(preview.assignments).map(([name, values]) => [name, new Set(values)])));
    setPreview(null);
  };

  const saveChanges = async () => {
    setSaving(true);
    setFailure(null);
    let savedTown = '';
    try {
      for (const town of changedTowns) {
        const result = await saveTown(town.name, {
          notes: town.notes || '',
          assigned_serials: [...(assignments[town.name] || [])],
        });
        if (!result.ok) {
          setFailure({
            message: savedTown
              ? t(`העדכון נעצר אחרי שמירת ${savedTown}: ${result.message || 'שגיאה'}. אפשר לשמור שוב כדי להשלים.`, `Updates stopped after saving ${savedTown}: ${result.message || 'an error'}. Save again to finish.`)
              : result.message || t('שמירת ההקצאות נכשלה.', 'Could not save town assignments.'),
          });
          setSaving(false);
          return;
        }
        savedTown = town.name;
      }
      dirty.current = false;
      updateUnsavedChange(dialogId.current, false);
      onClose();
    } catch (error) {
      setFailure({
        message: savedTown
          ? t(`העדכון נעצר אחרי שמירת ${savedTown}: ${error.message}. אפשר לשמור שוב כדי להשלים.`, `Updates stopped after saving ${savedTown}: ${error.message}. Save again to finish.`)
          : error.message || t('שמירת ההקצאות נכשלה.', 'Could not save town assignments.'),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose(); }}>
      <DialogContent
        className="flex max-h-[94vh] w-[calc(100vw-1rem)] max-w-[96vw] flex-col gap-4 overflow-hidden rounded-2xl sm:rounded-2xl"
        onChangeCapture={markDirty}
        onInputCapture={markDirty}
        onClickCapture={(event) => {
          if (event.target.closest?.('[data-unsaved-ignore]')) return;
          if (event.target.closest?.('button,[role="checkbox"],[role="switch"],[role="radio"]')) markDirty(event);
        }}
      >
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>{t('מפת הקצאות לערים', 'Town assignment matrix')}</DialogTitle>
          <DialogDescription>
            {t('הטבלה מציגה אילו מספרי מחברות מוקצים לכל עיר. האיזון מוסיף הקצאות בלבד ושומר על הקיימות.', 'See which notebook numbers are assigned to each town. Balancing only adds assignments and preserves existing ones.')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 overflow-y-auto pe-1">
          <div className="grid gap-3 lg:grid-cols-[minmax(12rem,1fr)_minmax(12rem,1fr)_auto]">
            <Field label={t('אוסף', 'Collection')}>
              <Select value={collectionId} onValueChange={setCollectionId}>
                <SelectTrigger data-unsaved-ignore><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('כל האוספים', 'All collections')}</SelectItem>
                  {model.collections.map((collection) => (
                    <SelectItem key={collection.id} value={collection.id}>{collectionLabel(collection, lang)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t('חיפוש מספר או שם', 'Search number or name')}>
              <Input value={search} onChange={(event) => setSearch(event.target.value)} data-unsaved-ignore />
            </Field>
            <Field label={t('יעד הקצאה לכל עיר', 'Target assigned per town')}>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="5"
                  dir="ltr"
                  value={targetPercent}
                  onChange={(event) => { setTargetPercent(event.target.value); setPreview(null); }}
                  className="w-24"
                  data-unsaved-ignore
                />
                <span className="text-sm">%</span>
                <Button type="button" variant="outline" disabled={!validTarget || !towns.length || !serials.length} onClick={makePreview} data-unsaved-ignore>
                  <Scale className="h-4 w-4" />{t('הצעת איזון', 'Preview balance')}
                </Button>
              </div>
            </Field>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {towns.map((town) => {
              const count = getTownCount(town.name);
              const percent = serials.length ? Math.round((count / serials.length) * 100) : 0;
              const additions = preview?.addedByTown[town.name] || 0;
              return (
                <div key={town.id || town.name} className="rounded-lg border p-2.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{town.name}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {count}/{serials.length} · {percent}%{additions ? ` (+${additions})` : ''}
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.min(100, percent)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {preview && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/30 bg-brand/5 p-3 text-sm">
              <span>
                {t(`הצעה: לפחות ${preview.targetPerTown} מתוך ${serials.length} מספרים לכל עיר. ההקצאות הקיימות נשמרות.`, `Proposal: at least ${preview.targetPerTown} of ${serials.length} numbers per town. Existing assignments are preserved.`)}
              </span>
              <Button type="button" size="sm" onClick={applyPreview}>{t('החלת ההצעה בטבלה', 'Use proposed assignments')}</Button>
            </div>
          )}

          <div className="max-h-[52vh] overflow-auto rounded-xl border">
            <table className="min-w-full border-separate border-spacing-0 text-sm">
              <thead className="sticky top-0 z-20 bg-background">
                <tr>
                  <th className="sticky start-0 z-30 min-w-32 border-b bg-background p-2 text-start">{t('מספר מחברת', 'Notebook')}</th>
                  <th className="min-w-24 border-b p-2 text-center">{t('בערים', 'In towns')}</th>
                  {towns.map((town) => (
                    <th key={town.id || town.name} className="min-w-28 border-b p-2 text-center">
                      <span className="block truncate">{town.name}</span>
                      <span className="block text-xs font-normal text-muted-foreground">{getTownCount(town.name)}/{serials.length}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleEntries.map((entry) => (
                  <tr key={entry.serial} className="odd:bg-muted/20">
                    <th className="sticky start-0 z-10 border-b bg-background p-1.5 text-start">
                      <SerialBadge serial={entry.serial} size="sm" />
                      {entry.product?.name && <span className="ms-2 text-xs font-normal text-muted-foreground">{entry.product.name}</span>}
                    </th>
                    <td className="border-b p-1.5 text-center tabular-nums text-muted-foreground">{getItemCount(entry.serial)}/{towns.length}</td>
                    {towns.map((town) => {
                      const checked = assignments[town.name]?.has(entry.serial) || false;
                      return (
                        <td key={town.id || town.name} className="border-b p-1.5 text-center">
                          <Checkbox
                            checked={checked}
                            disabled={saving}
                            aria-label={t(`${town.name}, מספר ${entry.serial}`, `${town.name}, number ${entry.serial}`)}
                            onCheckedChange={(value) => toggleAssignment(town.name, entry.serial, value === true)}
                            className={checked ? 'border-brand bg-brand text-brand-foreground' : ''}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {!visibleEntries.length && (
                  <tr><td colSpan={towns.length + 2} className="p-6 text-center text-muted-foreground">{t('לא נמצאו מספרים.', 'No numbers found.')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {failure && <ViolationAlert result={failure} />}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <span className="text-xs text-muted-foreground">
            {t(`${changedTowns.length} ערים עם שינויים · היעד ${targetPerTown} מספרים לכל עיר`, `${changedTowns.length} towns changed · target ${targetPerTown} numbers per town`)}
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={requestClose} data-unsaved-ignore>{t('ביטול', 'Cancel')}</Button>
            <Button type="button" disabled={saving || !changedTowns.length} onClick={saveChanges} data-unsaved-ignore>
              {saving ? t('שומר...', 'Saving...') : t('שמירת ההקצאות', 'Save assignments')}
            </Button>
          </div>
        </div>
      </DialogContent>
      {discardOpen && (
        <ConfirmDialog
          title={t('לצאת בלי לשמור?', 'Discard unsaved changes?')}
          text={t('יש שינויים שלא נשמרו. האם לצאת בלי לשמור?', 'You have unsaved changes. Leave without saving?')}
          confirmLabel={t('יציאה ללא שמירה', 'Discard changes')}
          busy={saving}
          onConfirm={discardChanges}
          onClose={() => setDiscardOpen(false)}
        />
      )}
    </Dialog>
  );
}
