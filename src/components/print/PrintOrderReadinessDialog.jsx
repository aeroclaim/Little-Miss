import { useMemo, useState } from 'react';
import { AlertCircle, Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useActions } from '@/hooks/useActions';
import { useAppData } from '@/hooks/useAppData';
import { useLang } from '@/lib/lang';
import ItemWorksheetImport from '@/components/shared/ItemWorksheetImport';
import { allocateReadinessAdditions } from '@/lib/logic/readiness';
import { getExtraReadyStock, printOrderReadyQuantity } from '@/lib/logic/inventory';
import { otherProductReadyQuantity } from '@/lib/logic/otherProducts';
import { compareIdentifiers, UNNUMBERED_NOTEBOOK_ID, normalizeIdentifier } from '@/lib/logic/serials';

function wholeQuantity(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
}

export default function PrintOrderReadinessDialog({ open, onClose, printOrders = [], otherProductOrders = [], unassignedNotebookProduct }) {
  const { t, dir } = useLang();
  const { saveReadinessUpdates } = useActions();
  const { data } = useAppData();
  const [additions, setAdditions] = useState({});
  const [quickSerial, setQuickSerial] = useState('');
  const [quickQuantity, setQuickQuantity] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => {
    const bySerial = new Map();
    const extraReadyStock = getExtraReadyStock(data.settings);
    const addLine = (serial, quantity, ready, product) => {
      const key = normalizeIdentifier(serial);
      if (key === null) return;
      const row = bySerial.get(key) || { serial: key, quantity: 0, ready: 0, product };
      row.quantity += wholeQuantity(quantity);
      row.ready += wholeQuantity(ready);
      if (!row.product && product) row.product = product;
      bySerial.set(key, row);
    };

    for (const order of printOrders) {
      for (const item of order.items || []) {
        addLine(item.serial_number, item.quantity, printOrderReadyQuantity(item), data.products?.find((entry) => normalizeIdentifier(entry.serial_number) === normalizeIdentifier(item.serial_number)));
      }
    }
    if (unassignedNotebookProduct) {
      for (const order of otherProductOrders) {
        for (const item of order.items || []) {
          if (item.product_id === unassignedNotebookProduct.id) {
            addLine(UNNUMBERED_NOTEBOOK_ID, item.quantity, otherProductReadyQuantity(item), unassignedNotebookProduct);
          }
        }
      }
    }
    for (const [serial, quantity] of Object.entries(extraReadyStock)) {
      if (bySerial.has(serial)) bySerial.get(serial).ready += quantity;
    }
    return [...bySerial.values()].sort((a, b) => compareIdentifiers(a.serial, b.serial));
  }, [data.products, data.settings, otherProductOrders, printOrders, unassignedNotebookProduct]);

  const addQuickQuantity = () => {
    const serial = normalizeIdentifier(quickSerial);
    const quantity = wholeQuantity(quickQuantity);
    if (!serial || !rows.some((row) => row.serial === serial)) {
      setError(t('לא נמצאה הזמנת הדפסה פתוחה או הזמנת מחברות ללא מספר עבור הפריט הזה.', 'No open print order or unnumbered notebook order matches that item number.'));
      return;
    }
    if (quantity <= 0) {
      setError(t('יש להזין כמות גדולה מאפס.', 'Enter a quantity greater than zero.'));
      return;
    }
    setAdditions((current) => ({ ...current, [serial]: wholeQuantity(current[serial]) + quantity }));
    setQuickSerial('');
    setQuickQuantity('');
    setError('');
  };

  const handleApply = async () => {
    const requested = Object.fromEntries(
      Object.entries(additions).filter(([, amount]) => wholeQuantity(amount) > 0).map(([serial, amount]) => [serial, wholeQuantity(amount)])
    );
    if (Object.keys(requested).length === 0) return;
    setSaving(true);
    setError('');
    try {
      const allocation = allocateReadinessAdditions({
        additions: requested,
        printOrders,
        otherProductOrders,
        unassignedNotebookProductId: unassignedNotebookProduct?.id,
      });
      const overflow = Object.entries(allocation.overflowBySerial);
      const keepExcess = overflow.length > 0 && window.confirm(
        `${t('חלק מהכמויות חורגות מכל ההזמנות הפתוחות. לשמור את העודף כמלאי? בחירה בביטול תגביל את המוכנות לכמות שהוזמנה.', 'Some quantities exceed all outstanding orders. Keep the excess as extra stock? Select Cancel to cap readiness at ordered quantities.')}\n\n` +
        overflow.map(([serial, quantity]) => `${serial}: +${quantity}`).join('\n')
      );
      const extraReadyStock = { ...getExtraReadyStock(data.settings) };
      if (keepExcess) {
        for (const [serial, quantity] of overflow) {
          extraReadyStock[serial] = wholeQuantity(extraReadyStock[serial]) + quantity;
        }
      }
      const result = await saveReadinessUpdates({
        printOrderUpdates: allocation.printOrderUpdates,
        otherProductOrderUpdates: allocation.otherProductOrderUpdates,
        extraReadyStock: keepExcess ? extraReadyStock : null,
      });
      if (!result?.ok) {
        setError(result?.message || t('לא ניתן לשמור את עדכוני המוכנות.', 'Could not save readiness updates.'));
        return;
      }
      setAdditions({});
      onClose();
    } catch (saveError) {
      setError(saveError?.message || t('לא ניתן לשמור את עדכוני המוכנות.', 'Could not save readiness updates.'));
    } finally {
      setSaving(false);
    }
  };

  const hasPending = Object.values(additions).some((amount) => wholeQuantity(amount) > 0);
  const requestClose = () => {
    if (saving) return;
    if (hasPending && !window.confirm(t('למחוק את כמויות המוכנות שהוזנו?', 'Discard the readiness amounts you have entered?'))) return;
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) requestClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('עדכון מוכנות להדפסה', 'Update print readiness')}</DialogTitle>
          <DialogDescription>
            {t('מזינים כאן פעם אחת את הכמויות החדשות שמוכנות. הן ישויכו תחילה להזמנות ההדפסה הוותיקות ביותר; ניתן לשמור כמויות מעבר להזמנות כמלאי עודף.', 'Enter newly ready quantities once. They are assigned to the oldest print jobs first; quantities beyond all orders can be kept as extra stock.')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 text-sm sm:grid-cols-3">
            <p><span className="font-semibold">{t('הוזמן:', 'Ordered:')}</span> {t('סך כל הכמות בהזמנות הפתוחות.', 'Total quantity across open orders.')}</p>
            <p><span className="font-semibold">{t('מוכן:', 'Already ready:')}</span> {t('כמות שכבר סומנה כמוכנה ונכללת במלאי.', 'Quantity already marked ready and included in stock.')}</p>
            <p><span className="font-semibold">{t('תוספת:', 'Add now:')}</span> {t('כמות חדשה שתתווסף למוכן, לא תחליף אותו.', 'New quantity added to ready; it does not replace it.')}</p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="mb-3 text-sm font-medium">{t('הוספה מהירה לפי מספר פריט', 'Quick-add by item number')}</p>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="readiness-item-number">{t('מספר פריט', 'Item number')}</Label>
                <Input
                  id="readiness-item-number"
                  value={quickSerial}
                  onChange={(event) => setQuickSerial(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') document.getElementById('readiness-add-quantity')?.focus(); }}
                  placeholder={t('הזינו מספר פריט', 'Enter item number')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="readiness-add-quantity">{t('כמות נוספת מוכנה', 'Additional ready quantity')}</Label>
                <Input
                  id="readiness-add-quantity"
                  inputMode="numeric"
                  value={quickQuantity}
                  onChange={(event) => setQuickQuantity(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') addQuickQuantity(); }}
                  placeholder="0"
                />
              </div>
              <Button type="button" onClick={addQuickQuantity}>{t('הוספה', 'Add')}</Button>
            </div>
          </div>

          <ItemWorksheetImport
            entries={rows.map((row) => ({
              key: row.serial,
              serial: row.serial,
              name: row.product?.name || row.serial,
              name_en: row.product?.name_en,
            }))}
            onChange={setAdditions}
          />

          <div dir={dir} className="hidden grid-cols-[minmax(0,1fr)_5rem_5rem_6rem] gap-3 px-3 text-xs font-medium text-muted-foreground sm:grid">
            <span>{t('מספר פריט', 'Item number')}</span>
            <span className="text-right">{t('הוזמן', 'Ordered')}</span>
            <span className="text-right">{t('מוכן', 'Ready')}</span>
            <span className="text-right">{t('להוסיף', 'Add now')}</span>
          </div>
          <ScrollArea dir={dir} className="h-[min(42vh,360px)] rounded-md border">
            <div className="divide-y">
              {rows.map((row) => (
                <div key={row.serial} dir={dir} className="grid grid-cols-2 items-center gap-x-3 gap-y-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_5rem_5rem_6rem]">
                  <div className="col-span-2 min-w-0 sm:col-span-1">
                    <div className="truncate font-medium">{row.serial === UNNUMBERED_NOTEBOOK_ID ? (row.product?.name || t('מחברות ללא מספר', 'Unnumbered notebooks')) : row.serial}</div>
                    {row.serial !== UNNUMBERED_NOTEBOOK_ID && row.product?.name && <div className="truncate text-xs text-muted-foreground">{row.product.name}</div>}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-sm sm:justify-end">
                    <span className="text-muted-foreground sm:hidden">{t('הוזמן', 'Ordered')}</span>
                    <span className="tabular-nums">{row.quantity}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-sm sm:justify-end">
                    <span className="text-muted-foreground sm:hidden">{t('מוכן', 'Already ready')}</span>
                    <span className="tabular-nums">{row.ready}</span>
                  </div>
                  <label className="flex items-center justify-between gap-2 sm:block">
                    <span className="text-sm text-muted-foreground sm:hidden">{t('להוסיף עכשיו', 'Add now')}</span>
                    <Input
                      className="h-8 text-right"
                      inputMode="numeric"
                      aria-label={`${t('כמות נוספת מוכנה', 'Additional ready quantity')} ${row.serial}`}
                      value={additions[row.serial] ?? ''}
                      onChange={(event) => setAdditions((current) => ({ ...current, [row.serial]: event.target.value }))}
                    />
                  </label>
                </div>
              ))}
              {rows.length === 0 && <div className="p-6 text-center text-sm text-muted-foreground">{t('אין הזמנות הדפסה הממתינות לעדכון מוכנות.', 'No print orders are waiting for readiness.')}</div>}
            </div>
          </ScrollArea>
          {error && <div className="flex items-start gap-2 text-sm text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={requestClose} disabled={saving}>{t('ביטול', 'Cancel')}</Button>
          <Button type="button" onClick={handleApply} disabled={saving || !hasPending}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
            {t('עדכון מוכנות', 'Apply readiness')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
