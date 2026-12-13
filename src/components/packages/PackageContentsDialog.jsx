import React, { useId, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import FormDialog from '@/components/shared/FormDialog';
import ItemWorksheetImport from '@/components/shared/ItemWorksheetImport';
import SerialBadge from '@/components/shared/SerialBadge';
import { useLang } from '@/lib/lang';
import { isDistributionPaused } from '@/lib/logic/productAvailability';
import { itemsToMap, mapToItems } from '@/lib/logic/items';
import { packageItemMaximum } from '@/lib/logic/packages';
import { UNNUMBERED_NOTEBOOK_ID } from '@/lib/logic/serials';

export default function PackageContentsDialog({ pkg, catalog, stock, onClose, onSave, saving }) {
  const { t } = useLang();
  const stockOverrideId = useId();
  const [search, setSearch] = useState('');
  const [allowStockOverride, setAllowStockOverride] = useState(false);
  const [quantities, setQuantities] = useState(() => Object.fromEntries(
    Object.entries(itemsToMap(pkg.items))
      .filter(([serial]) => serial !== UNNUMBERED_NOTEBOOK_ID)
      .map(([serial, quantity]) => [serial, String(quantity)])
  ));
  const current = itemsToMap(pkg.items);
  const entries = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return catalog.filter((entry) => {
      if (entry.serial === UNNUMBERED_NOTEBOOK_ID) return false;
      const currentQuantity = current[entry.serial] || 0;
      const maximum = packageItemMaximum(pkg, entry.serial, stock);
      if (entry.product?.not_for_sale && !currentQuantity) return false;
      if (!currentQuantity && !maximum && !(allowStockOverride && !entry.product?.not_for_sale)) return false;
      if (!query) return true;
      return String(entry.serial).includes(query) ||
        String(entry.product?.name || '').toLocaleLowerCase().includes(query) ||
        String(entry.product?.name_en || '').toLocaleLowerCase().includes(query);
    });
  }, [allowStockOverride, catalog, current, pkg, search, stock]);
  const totalUnits = mapToItems(quantities).reduce((sum, item) => sum + item.quantity, 0);

  return (
    <FormDialog
      title={t(`עריכת תכולת חבילה ${pkg.package_number}`, `Edit package ${pkg.package_number} contents`)}
      description={t('הוסיפו מספרים ושנו כמויות. הסרת כל העותקים ממספר תסיר אותו מהחבילה.', 'Add item numbers and adjust quantities. Set an item quantity to zero to remove it.')}
      onClose={onClose}
      onSubmit={() => onSave(mapToItems(quantities), allowStockOverride)}
      saving={saving}
      canSubmit={!saving}
      error={null}
      submitLabel={t('שמירת תכולה', 'Save contents')}
      wide
    >
      <div className="space-y-3">
        <div className="flex items-start gap-2 rounded-lg border p-3 text-sm">
          <Checkbox id={stockOverrideId} checked={allowStockOverride} onCheckedChange={(checked) => setAllowStockOverride(checked === true)} />
          <label htmlFor={stockOverrideId}>{t('אפשר חריגה מהמלאי הזמין לחבילה זו', 'Allow this package to exceed available stock')}</label>
        </div>
        {allowStockOverride && (
          <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900" role="status">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t('החריגה תישמר בחבילה, אך המלאי הזמין לא ירד מתחת לאפס. פריטים שאזלו עדיין לא ניתן להוסיף אם הוגדרו כלא למכירה.', 'The override will be recorded in the package, but available stock will not fall below zero. Items marked not for sale still cannot be added.')}</span>
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <ItemWorksheetImport
            entries={entries.map((entry) => ({ key: entry.serial, serial: entry.serial }))}
            onChange={setQuantities}
          />
          <label className="min-w-52 flex-1 space-y-1 text-sm font-medium">
            <span>{t('חיפוש מספר', 'Search item number')}</span>
            <Input value={search} onChange={(event) => setSearch(event.target.value)} data-unsaved-ignore />
          </label>
          <span className="rounded-lg bg-muted px-3 py-2 text-sm font-semibold">
            {t(`סה״כ ${totalUnits} יחידות`, `${totalUnits} units total`)}
          </span>
        </div>
        {!entries.length ? (
          <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">
            {t('אין מספרים זמינים להצגה. בדקו את המלאי או את מסנן החיפוש.', 'No items to show. Check stock availability or the search filter.')}
          </p>
        ) : (
          <div className="grid max-h-[55vh] grid-cols-1 gap-2 overflow-y-auto rounded-lg bg-muted/30 p-2 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map((entry) => {
              const serial = entry.serial;
              const currentQuantity = current[serial] || 0;
              const available = Number(stock[serial]?.available) || 0;
              const maximum = packageItemMaximum(pkg, serial, stock);
              const value = quantities[serial] ?? '';
              return (
                <div key={serial} className="flex items-center gap-3 rounded-lg border bg-card p-3">
                  <SerialBadge serial={serial} className="" tone={undefined} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-muted-foreground">
                      {t('כעת בחבילה', 'In package')}: <strong className="tabular-nums text-foreground">{currentQuantity}</strong>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {t('פנוי להוספה', 'Available to add')}: <strong className="tabular-nums text-foreground">{available}</strong>
                    </span>
                    {isDistributionPaused(entry.product) && <span className="block text-xs text-amber-700">{t('הושהה להפצה', 'Distribution paused')}</span>}
                  </span>
                  <Input
                    type="number"
                    min="0"
                    max={allowStockOverride ? undefined : maximum}
                    step="1"
                    dir="ltr"
                    value={value}
                    onChange={(event) => {
                      const next = event.target.value;
                      setQuantities((previous) => ({
                        ...previous,
                        [serial]: next === '' ? '' : String(Math.max(0, Math.floor(Number(next) || 0))),
                      }));
                    }}
                    onBlur={() => setQuantities((previous) => ({ ...previous, [serial]: String(Math.max(0, Math.floor(Number(previous[serial]) || 0))) }))}
                    aria-label={t(`כמות למספר ${serial}`, `Quantity for item ${serial}`)}
                    className="w-24 border-primary/30 bg-primary/5 text-center font-semibold text-foreground"
                  />
                </div>
              );
            })}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {t('הכמות המקסימלית כוללת את המלאי השמור בחבילה זו. מספרים שהושהו יציגו אזהרת אישור בעת שמירה.', 'The maximum includes stock reserved by this package. Paused items require confirmation when saving.')}
        </p>
      </div>
    </FormDialog>
  );
}
