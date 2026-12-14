import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Check, ListChecks, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ItemWorksheetImport from '@/components/shared/ItemWorksheetImport';
import SerialBadge from '@/components/shared/SerialBadge';
import { useLang } from '@/lib/lang';
import { collectionLabel } from '@/lib/logic/serials';
import { cn } from '@/lib/utils';

const QuantityEntry = React.memo(function QuantityEntry({
  entry,
  quantity,
  limit,
  limitLabel,
  quantityLabel,
  over,
  selected,
  onToggle,
  onQuantityChange,
  t,
}) {
  return (
    <div className={cn('flex items-center gap-2 rounded-lg border bg-card p-1.5', over && 'border-destructive', selected && 'border-ring')}>
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggle(entry.serial)}
        aria-label={t(`בחירת מספר ${entry.serial}`, `Select number ${entry.serial}`)}
        className="h-4 w-4 shrink-0 accent-brand"
      />
      <SerialBadge serial={entry.serial} />
      <div className="min-w-0 flex-1 space-y-1">
        {limit !== null && (
          <div className="flex items-center justify-between gap-1 px-1 text-[10px] leading-none">
            <span className="truncate text-muted-foreground">{limitLabel || t('מגבלה', 'Limit')}</span>
            <span className="rounded bg-muted px-1.5 py-0.5 font-semibold tabular-nums text-foreground">{limit}</span>
          </div>
        )}
        <span className="block truncate px-1 text-[10px] leading-none text-primary">
          {quantityLabel || t('כמות נבחרת', 'Selected quantity')}
        </span>
        <Input
          type="text"
          inputMode="numeric"
          dir="ltr"
          value={quantity}
          placeholder={limit === null ? '0' : ''}
          aria-label={t(`כמות למספר ${entry.serial}`, `Quantity for number ${entry.serial}`)}
          onChange={(event) => onQuantityChange(entry.serial, event.target.value.replace(/\D/g, ''))}
          className="h-8 border-primary/30 bg-primary/5 px-2 text-center font-semibold text-foreground focus-visible:border-primary"
        />
      </div>
    </div>
  );
});

// Whole-number quantity per serial number. limits (optional) = the maximum allowed per serial.
export default function QtyGrid({ entries, value, onChange, limits, limitLabel, quantityLabel, emptyText, markSelectedAtLimitLabel }) {
  const { t, lang } = useLang();
  const bulkInputId = useId();
  const [selected, setSelected] = useState(() => new Set());
  const [bulkQuantity, setBulkQuantity] = useState('');
  const entrySerials = entries.map((entry) => entry.serial).join(',');
  const groups = useMemo(() => {
    const byCollection = new Map();
    for (const entry of entries) {
      const key = entry.collection?.id || '__uncategorized';
      if (!byCollection.has(key)) {
        byCollection.set(key, {
          key,
          label: collectionLabel(entry.collection, lang),
          serials: [],
        });
      }
      byCollection.get(key).serials.push(entry.serial);
    }
    return [...byCollection.values()];
  }, [entries, lang]);

  useEffect(() => {
    const available = new Set(entries.map((entry) => entry.serial));
    setSelected((current) => new Set([...current].filter((serial) => available.has(serial))));
  }, [entrySerials]);

  const allSelected = selected.size === entries.length;
  const toggleSingle = useCallback((serial) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(serial)) next.delete(serial);
      else next.add(serial);
      return next;
    });
  }, []);
  const changeQuantity = useCallback((serial, quantity) => {
    onChange((current) => ({ ...current, [serial]: quantity }));
  }, [onChange]);

  if (!entries.length) {
    return (
      <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
        {emptyText || t('אין מספרים בקטלוג. הוסיפו אוסף קודם.', 'No numbers in the catalog. Add a collection first.')}
      </p>
    );
  }
  const toggleSelection = (serials) => {
    setSelected((current) => {
      const next = new Set(current);
      const shouldSelect = !serials.every((serial) => next.has(serial));
      for (const serial of serials) {
        if (shouldSelect) next.add(serial);
        else next.delete(serial);
      }
      return next;
    });
  };
  const applyBulkQuantity = () => {
    if (bulkQuantity === '' || !selected.size) return;
    const next = { ...value };
    for (const serial of selected) next[serial] = bulkQuantity;
    onChange(next);
  };
  const markSelectedAtLimit = () => {
    const next = { ...value };
    for (const serial of selected) {
      const limit = Number(limits?.[serial]);
      if (Number.isFinite(limit) && limit > 0) next[serial] = String(Math.floor(limit));
    }
    onChange(next);
  };

  return (
    <div className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => toggleSelection(entries.map((entry) => entry.serial))}>
          {allSelected ? <X className="h-4 w-4" /> : <ListChecks className="h-4 w-4" />}
          {allSelected ? t('ביטול בחירה', 'Clear selection') : t('בחירת הכל', 'Select all')}
        </Button>
        {groups.map((group) => {
          const groupSelected = group.serials.every((serial) => selected.has(serial));
          return (
            <Button
              key={group.key}
              type="button"
              size="sm"
              variant={groupSelected ? 'secondary' : 'outline'}
              aria-pressed={groupSelected}
              onClick={() => toggleSelection(group.serials)}
            >
              {groupSelected && <Check className="h-3.5 w-3.5" />}
              {group.label}
              <span className="text-muted-foreground">({group.serials.length})</span>
            </Button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-28">
          <label htmlFor={bulkInputId} className="mb-1 block text-xs text-muted-foreground">
            {t('כמות אחידה', 'Same quantity')}
          </label>
          <Input
            id={bulkInputId}
            type="text"
            inputMode="numeric"
            dir="ltr"
            value={bulkQuantity}
            onChange={(event) => setBulkQuantity(event.target.value.replace(/\D/g, ''))}
            className="h-9 text-center"
          />
        </div>
        <Button type="button" size="sm" disabled={!selected.size || bulkQuantity === ''} onClick={applyBulkQuantity}>
          {t('החלה על הבחירה', 'Apply to selected')}
        </Button>
        <ItemWorksheetImport entries={entries.map((entry) => ({ key: entry.serial, serial: entry.serial }))} onChange={onChange} />
        {markSelectedAtLimitLabel && (
          <Button type="button" size="sm" variant="secondary" disabled={!selected.size} onClick={markSelectedAtLimit}>
            {markSelectedAtLimitLabel}
          </Button>
        )}
        <span className="pb-2 text-xs text-muted-foreground" aria-live="polite">
          {t(`נבחרו ${selected.size} מספרים`, `${selected.size} numbers selected`)}
        </span>
      </div>
      <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto rounded-lg bg-muted/30 p-2 sm:grid-cols-3 md:grid-cols-4">
        {entries.map((e) => {
          const q = Number(value[e.serial]) || 0;
          const limit = limits ? Number(limits[e.serial]) || 0 : null;
          const quantity = value[e.serial] ?? '';
          return (
            <QuantityEntry
              key={e.serial}
              entry={e}
              quantity={quantity}
              limit={limit}
              limitLabel={limitLabel}
              quantityLabel={quantityLabel}
              over={limit !== null && q > limit}
              selected={selected.has(e.serial)}
              onToggle={toggleSingle}
              onQuantityChange={changeQuantity}
              t={t}
            />
          );
        })}
      </div>
    </div>
  );
}