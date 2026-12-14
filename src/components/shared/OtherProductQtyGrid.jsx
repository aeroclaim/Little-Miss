import React, { useState } from 'react';
import { ListChecks, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ItemWorksheetImport from '@/components/shared/ItemWorksheetImport';
import { useLang } from '@/lib/lang';

export default function OtherProductQtyGrid({
  products = [],
  value = {},
  onChange,
  limits = {},
  limitLabel,
  quantityLabel,
  emptyText,
  markSelectedAtLimitLabel,
}) {
  const { t } = useLang();
  const [selected, setSelected] = useState(() => new Set());
  const availableProducts = products.filter((product) =>
    product.is_active !== false || Number(value[product.id]) > 0
  );
  const inStockProducts = availableProducts.filter((product) => Number(limits[product.id]) > 0);
  const allSelected = inStockProducts.length > 0 && inStockProducts.every((product) => selected.has(product.id));
  const toggleSelection = (productIds) => {
    setSelected((current) => {
      const next = new Set(current);
      const shouldSelect = !productIds.every((id) => next.has(id));
      for (const id of productIds) {
        if (shouldSelect) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const markSelectedAtLimit = () => {
    const next = { ...value };
    for (const product of availableProducts) {
      const limit = Number(limits[product.id]);
      if (selected.has(product.id) && Number.isFinite(limit) && limit > 0) next[product.id] = String(Math.floor(limit));
    }
    onChange(next);
  };
  if (!availableProducts.length) {
    return <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
      {emptyText || t('אין מוצרים זמינים.', 'No products available.')}
    </p>;
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <ItemWorksheetImport
          entries={availableProducts.map((product) => ({
            key: product.id,
            sku: product.sku,
            name: product.name,
            name_en: product.name_en,
          }))}
          onChange={onChange}
        />
        {markSelectedAtLimitLabel && (
          <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!inStockProducts.length}
            onClick={() => toggleSelection(inStockProducts.map((product) => product.id))}
          >
            {allSelected ? <X className="h-4 w-4" /> : <ListChecks className="h-4 w-4" />}
            {allSelected ? t('ביטול בחירה', 'Clear selection') : t('בחירת כל המלאי', 'Select all in stock')}
          </Button>
          <Button type="button" size="sm" variant="secondary" disabled={!selected.size} onClick={markSelectedAtLimit}>
            {markSelectedAtLimitLabel}
          </Button>
          </>
        )}
        {markSelectedAtLimitLabel && (
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {t(`נבחרו ${selected.size} מוצרים`, `${selected.size} products selected`)}
          </span>
        )}
      </div>
      <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto rounded-lg bg-muted/30 p-2 sm:grid-cols-2">
      {availableProducts.map((product) => {
        const limit = limits[product.id] == null ? null : Math.max(0, Number(limits[product.id]) || 0);
        return (
          <div key={product.id} className={`flex items-center gap-3 rounded-lg border bg-card p-3 ${selected.has(product.id) ? 'border-ring' : ''}`}>
            {markSelectedAtLimitLabel && (
              <input
                type="checkbox"
                checked={selected.has(product.id)}
                disabled={limit === null || limit <= 0}
                onChange={() => toggleSelection([product.id])}
                aria-label={t(`בחירת ${product.name}`, `Select ${product.name}`)}
                className="h-4 w-4 shrink-0 accent-brand"
              />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{product.name}</span>
              {product.sku && <span className="block truncate text-xs text-muted-foreground">{product.sku}</span>}
              {limit !== null && (
                <span className="mt-1 flex items-center justify-between gap-2 text-[10px]">
                  <span className="text-muted-foreground">{limitLabel || t('זמין', 'Available')}</span>
                  <strong className="rounded bg-muted px-1.5 py-0.5 tabular-nums text-foreground">{limit}</strong>
                </span>
              )}
              {quantityLabel && <span className="mt-1 block text-[10px] leading-none text-primary">{quantityLabel}</span>}
            </span>
            <Input
              type="number"
              min="0"
              max={limit ?? undefined}
              step="1"
              dir="ltr"
              value={value[product.id] ?? ''}
              aria-label={t(`כמות ${product.name}`, `Quantity of ${product.name}`)}
              onChange={(event) => {
                const raw = event.target.value;
                const next = raw === '' ? '' : String(Math.max(0, Math.floor(Number(raw) || 0)));
                onChange((current) => ({ ...current, [product.id]: next }));
              }}
              className="w-24 border-primary/30 bg-primary/5 text-center font-semibold text-foreground"
            />
          </div>
        );
      })}
      </div>
    </div>
  );
}
