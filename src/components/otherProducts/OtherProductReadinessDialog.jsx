import React, { useMemo, useState } from 'react';
import { Check, ListChecks, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import FormDialog from '@/components/shared/FormDialog';
import ViolationAlert from '@/components/shared/ViolationAlert';
import { useActions } from '@/hooks/useActions';
import { useLang } from '@/lib/lang';
import { otherProductReadyQuantity } from '@/lib/logic/otherProducts';

function boundedReadyQuantity(value, maximum) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(0, Math.floor(parsed))) : 0;
}

export default function OtherProductReadinessDialog({ order, products, onClose }) {
  const { t, num } = useLang();
  const { save } = useActions();
  const items = useMemo(
    () => (order.items || []).filter((item) => !products.find((product) => product.id === item.product_id)?.is_unassigned_notebook),
    [order.items, products]
  );
  const [selected, setSelected] = useState(() => new Set());
  const [readyQuantities, setReadyQuantities] = useState(() => Object.fromEntries(
    items.map((item) => [item.product_id, String(otherProductReadyQuantity(item))])
  ));
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(null);
  const allSelected = items.length > 0 && selected.size === items.length;
  const readyUnits = items.reduce((sum, item) => sum + boundedReadyQuantity(readyQuantities[item.product_id], Number(item.quantity || 0)), 0);
  const orderedUnits = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(items.map((item) => item.product_id)));
  const markSelectedReady = () => setReadyQuantities((current) => ({
    ...current,
    ...Object.fromEntries(items
      .filter((item) => selected.has(item.product_id))
      .map((item) => [item.product_id, String(Number(item.quantity || 0))])),
  }));

  const submit = async () => {
    setSaving(true);
    setFailure(null);
    try {
      const updatedItems = (order.items || []).map((item) => {
        if (products.find((product) => product.id === item.product_id)?.is_unassigned_notebook) return item;
        const readyQuantity = boundedReadyQuantity(readyQuantities[item.product_id], Math.max(0, Math.floor(Number(item.quantity || 0))));
        return { ...item, ready_quantity: readyQuantity, packaged: readyQuantity >= Number(item.quantity || 0) };
      });
      const result = await save('otherProductOrders', { items: updatedItems }, order.id);
      if (result.ok) onClose();
      else setFailure(result);
    } catch (error) {
      setFailure({ message: error.message || t('עדכון מוצרים ארוזים נכשל.', 'Could not update packaged products.') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      title={t(`סימון מוצרים כארוזים · ${order.reference || order.provider || ''}`, `Mark products packaged · ${order.reference || order.provider || ''}`)}
      description={t('אפשר לסמן את הכמות שנארזה בפועל; רק הכמות הזאת תתווסף למלאי.', 'Enter how many units are actually packaged; only that quantity is added to stock.')}
      onClose={onClose}
      onSubmit={submit}
      saving={saving}
      canSubmit={items.length > 0}
      submitLabel={t('שמירת מצב אריזה', 'Save packaging status')}
      error={failure && <ViolationAlert result={failure} />}
      wide
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
          <span className="text-sm font-medium">{t(`ארוזים: ${num(readyUnits)} מתוך ${num(orderedUnits)}`, `Packaged: ${num(readyUnits)} of ${num(orderedUnits)}`)}</span>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={toggleAll}>
              {allSelected ? <X className="h-4 w-4" /> : <ListChecks className="h-4 w-4" />}
              {allSelected ? t('ביטול בחירה', 'Clear selection') : t('בחירת כל המוצרים', 'Select all products')}
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={!selected.size} onClick={markSelectedReady}>
              <Check className="h-4 w-4" />{t('סימון הבחירה כארוזה', 'Mark selected fully packaged')}
            </Button>
          </div>
        </div>
        <div className="space-y-2">
          {items.map((item) => {
            const product = products.find((entry) => entry.id === item.product_id);
            const quantity = Number(item.quantity || 0);
            const ready = boundedReadyQuantity(readyQuantities[item.product_id], quantity);
            const complete = ready >= quantity;
            return (
              <div key={item.product_id} className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
                <Checkbox checked={selected.has(item.product_id)} onCheckedChange={() => setSelected((current) => {
                  const next = new Set(current);
                  if (next.has(item.product_id)) next.delete(item.product_id);
                  else next.add(item.product_id);
                  return next;
                })} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{product?.name || t('מוצר לא זמין', 'Product unavailable')}</span>
                  <span className="text-xs text-muted-foreground">{t(`מתוך ${num(quantity)} שהוזמנו`, `of ${num(quantity)} ordered`)}</span>
                </span>
                <span className={`rounded-full px-2 py-1 text-xs font-medium ${ready > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>
                  {complete ? t('הכול ארוז', 'Fully packaged') : ready > 0 ? t('ארוז חלקית', 'Partially packaged') : t('ממתין לאריזה', 'Awaiting packaging')}
                </span>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min="0"
                    max={quantity}
                    step="1"
                    value={readyQuantities[item.product_id] ?? ''}
                    onChange={(event) => setReadyQuantities((current) => ({
                      ...current,
                      [item.product_id]: event.target.value,
                    }))}
                    className="w-24 text-end"
                    aria-label={t(`כמות ארוזה עבור ${product?.name || ''}`, `Packaged quantity for ${product?.name || ''}`)}
                  />
                  <span className="text-sm text-muted-foreground">/ {num(quantity)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </FormDialog>
  );
}
