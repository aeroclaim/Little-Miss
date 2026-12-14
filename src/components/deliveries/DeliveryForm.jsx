import React, { useId, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import FormDialog from '@/components/shared/FormDialog';
import Field from '@/components/shared/Field';
import QtyGrid from '@/components/shared/QtyGrid';
import OtherProductQtyGrid from '@/components/shared/OtherProductQtyGrid';
import StoreCombobox from '@/components/shared/StoreCombobox';
import ModelBadge from '@/components/shared/ModelBadge';
import SerialBadge from '@/components/shared/SerialBadge';
import ViolationAlert from '@/components/shared/ViolationAlert';
import { useAppData } from '@/hooks/useAppData';
import { useActions } from '@/hooks/useActions';
import { useLang } from '@/lib/lang';
import { combineItemLists, itemsToMap, mapToItems, mapTotal } from '@/lib/logic/items';
import { itemizedValue, NOTEBOOK_PRICE_SETTING, notebookUnitPrice, otherProductPriceKey, rememberedItemPrice } from '@/lib/logic/pricing';
import { todayISO } from '@/lib/logic/format';
import { isDistributionPaused } from '@/lib/logic/productAvailability';
import { rankPackagesForStore } from '@/lib/logic/packages.js';
import { mapToProductItems, productItemsToMap, productItemsTotal } from '@/lib/logic/otherProducts.js';

export default function DeliveryForm({ delivery, defaultStoreId, onClose }) {
  const { t, money } = useLang();
  const { data, model } = useAppData();
  const { save, saveSetting, issuePackages } = useActions();
  const stockOverrideId = useId();
  const initialPackageIds = delivery?.package_ids || (delivery?.package_id ? [delivery.package_id] : []);
  const [storeId, setStoreId] = useState(delivery?.store_id || defaultStoreId || '');
  const [date, setDate] = useState(delivery?.delivery_date || todayISO());
  const [reference, setReference] = useState(delivery?.reference || '');
  const [selectedPackageIds, setSelectedPackageIds] = useState(initialPackageIds);
  const [manualQty, setManualQty] = useState(() => {
    if (delivery?.manual_items) return itemsToMap(delivery.manual_items);
    return initialPackageIds.length ? {} : itemsToMap(delivery?.items);
  });
  const [otherProductQty, setOtherProductQty] = useState(() => productItemsToMap(delivery?.other_product_items));
  const [notebookPriceInput, setNotebookPriceInput] = useState(
    delivery?.unit_price == null ? '' : String(delivery.unit_price)
  );
  const [saveNotebookGeneral, setSaveNotebookGeneral] = useState(null);
  const [saveNotebookStore, setSaveNotebookStore] = useState(null);
  const [otherProductPriceInputs, setOtherProductPriceInputs] = useState(() => Object.fromEntries(
    (delivery?.other_product_items || [])
      .map((item) => [
        item.product_id,
        item.unit_price ?? (
          Number(delivery?.other_product_units) > 0
            ? Number(delivery.other_product_value || 0) / Number(delivery.other_product_units)
            : undefined
        ),
      ])
      .filter(([, price]) => price !== undefined && price !== null && price !== '')
  ));
  const [saveGeneralPrices, setSaveGeneralPrices] = useState({});
  const [saveStorePrices, setSaveStorePrices] = useState({});
  const [allowStockOverride, setAllowStockOverride] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fail, setFail] = useState(null);

  const store = model.storeById[storeId];
  const packageOptions = useMemo(() => {
    const options = (data.packages || []).filter((pkg) =>
      pkg.status === 'ready' || selectedPackageIds.includes(pkg.id)
    );
    return storeId
      ? rankPackagesForStore(options, storeId, data.deliveries || [], data.stores || [], store?.town)
      : [...options].sort((a, b) => Number(a.package_number) - Number(b.package_number));
  }, [data.packages, data.deliveries, data.stores, selectedPackageIds, storeId, store?.town]);
  const selectedPackages = useMemo(
    () => selectedPackageIds.map((id) => (data.packages || []).find((pkg) => pkg.id === id)).filter(Boolean),
    [data.packages, selectedPackageIds]
  );
  const packageQty = useMemo(
    () => itemsToMap(selectedPackages.flatMap((pkg) => pkg.items || [])),
    [selectedPackages]
  );
  const reservedPackageQty = useMemo(
    () => itemsToMap(selectedPackages.filter((pkg) => pkg.status === 'ready').flatMap((pkg) => pkg.items || [])),
    [selectedPackages]
  );
  const deliveryItems = combineItemLists(selectedPackages.flatMap((pkg) => pkg.items || []), mapToItems(manualQty));
  const qty = itemsToMap(deliveryItems);
  const original = delivery ? itemsToMap(delivery.items) : {};
  const limits = {};
  for (const entry of model.catalog) {
    const stock = model.stock[entry.serial];
    const physicalAvailable = Number(stock?.physicalAvailable) || 0;
    const reserved = Number(stock?.reserved) || 0;
    limits[entry.serial] = Math.max(0,
      physicalAvailable - reserved +
      (reservedPackageQty[entry.serial] || 0) +
      (original[entry.serial] || 0)
    );
  }
  const units = mapTotal(qty);
  const otherProductItems = mapToProductItems(otherProductQty);
  const otherProductUnits = productItemsTotal(otherProductItems);
  const notebookItems = model.catalog.map((entry) => entry.product).filter(Boolean);
  const generalNotebookPrice = notebookUnitPrice({ settings: data.settings, products: notebookItems });
  const storeNotebookPrice = notebookUnitPrice({ settings: data.settings, store, products: notebookItems });
  const notebookPrice = notebookPriceInput === ''
    ? storeNotebookPrice
    : Math.max(0, Number(notebookPriceInput) || 0);
  const hasSavedGeneralNotebookPrice = (data.settings || []).some((setting) => setting.key === NOTEBOOK_PRICE_SETTING);
  const notebookGeneralChanged = !hasSavedGeneralNotebookPrice || notebookPrice !== generalNotebookPrice;
  const notebookStoreChanged = !!storeId && notebookPrice !== storeNotebookPrice;
  const shouldSaveNotebookGeneral = saveNotebookGeneral ?? !hasSavedGeneralNotebookPrice;
  const shouldSaveNotebookStore = saveNotebookStore ?? Boolean(notebookStoreChanged);
  const otherProductPriceRows = otherProductItems.map((item) => {
    const product = (data.otherProducts || []).find((entry) => entry.id === item.product_id);
    const key = otherProductPriceKey(item.product_id);
    const generalPrice = product?.selling_price;
    const basePrice = rememberedItemPrice(store, key, generalPrice);
    const input = otherProductPriceInputs[item.product_id];
    const unitPrice = input === undefined ? basePrice : Math.max(0, Number(input) || 0);
    const hasGeneralPrice = generalPrice !== undefined && generalPrice !== null && generalPrice !== '';
    const generalChanged = !hasGeneralPrice || unitPrice !== Number(generalPrice);
    const storeChanged = storeId && unitPrice !== basePrice;
    return {
      ...item, product, key, unitPrice, generalChanged, storeChanged,
      saveGeneral: saveGeneralPrices[key] ?? false,
      saveStore: saveStorePrices[key] ?? Boolean(storeChanged),
    };
  });
  const notebookValue = itemizedValue(deliveryItems.map((item) => ({
    serial_number: item.serial_number,
    quantity: item.quantity,
    unit_price: notebookPrice,
  })));
  const otherProductValue = itemizedValue(otherProductPriceRows.map((item) => ({
    product_id: item.product_id,
    quantity: item.quantity,
    unit_price: item.unitPrice,
  })));
  const stockPreview = model.catalog
    .map((entry) => {
      const packageUnits = packageQty[entry.serial] || 0;
      const manualUnits = Number(manualQty[entry.serial]) || 0;
      const requested = packageUnits + manualUnits;
      const current = model.stock[entry.serial];
      const available = (Number(current?.physicalAvailable) || 0) - (Number(current?.reserved) || 0) +
        (reservedPackageQty[entry.serial] || 0) + (original[entry.serial] || 0);
      return { serial: entry.serial, packageUnits, manualUnits, requested, available: Math.max(0, available), remaining: available - requested };
    })
    .filter((item) => item.requested > 0);
  const stockIssues = stockPreview.filter((item) => item.remaining < 0);
  const otherProductStockIssues = otherProductItems.filter((item) => {
    const originalQuantity = (delivery?.other_product_items || [])
      .filter((entry) => entry.product_id === item.product_id)
      .reduce((sum, entry) => sum + Number(entry.quantity || 0), 0);
    return item.quantity > (Number(model.otherProductStock[item.product_id]?.available) || 0) + originalQuantity;
  });
  const hasStockIssues = stockIssues.length > 0 || otherProductStockIssues.length > 0;
  const otherProductLimits = Object.fromEntries((data.otherProducts || []).map((product) => [
    product.id,
    Math.max(0, (model.otherProductStock[product.id]?.available || 0) +
      (delivery?.other_product_items || []).filter((item) => item.product_id === product.id)
        .reduce((sum, item) => sum + Number(item.quantity || 0), 0)),
  ]));
  const paymentModel = delivery?.payment_model || store?.payment_model || 'consignment';
  const manualEntries = model.catalog;

  const togglePackage = (packageId) => {
    setSelectedPackageIds((current) => current.includes(packageId)
      ? current.filter((id) => id !== packageId)
      : [...current, packageId]);
  };
  const changeStore = (nextStoreId) => {
    setStoreId(nextStoreId);
    setNotebookPriceInput('');
    setSaveNotebookGeneral(null);
    setSaveNotebookStore(null);
    setOtherProductPriceInputs({});
    setSaveGeneralPrices({});
    setSaveStorePrices({});
  };

  const submit = async () => {
    const crossTownPackages = selectedPackages.filter((pkg) =>
      store && String(pkg.town || '').trim().toLocaleLowerCase() !== String(store.town || '').trim().toLocaleLowerCase()
    );
    if (crossTownPackages.length && !window.confirm(t(
      `החבילות ${crossTownPackages.map((pkg) => `#${pkg.package_number} (${pkg.town})`).join(', ')} מיועדות לעיר אחרת מזו של החנות (${store.town}). להמשיך בכל זאת?`,
      `Packages ${crossTownPackages.map((pkg) => `#${pkg.package_number} (${pkg.town})`).join(', ')} are assigned to a different town than this store (${store.town}). Deliver anyway?`
    ))) return;

    const paused = mapToItems(manualQty).filter((item) => isDistributionPaused(model.entryBySerial[item.serial_number]?.product));
    if (paused.length && !window.confirm(t(
      `המספרים ${paused.map((item) => item.serial_number).join(', ')} מושהים להפצה. לעקוף את האזהרה ולהמשיך?`,
      `Numbers ${paused.map((item) => item.serial_number).join(', ')} are paused for distribution. Override and continue?`
    ))) return;

    setSaving(true);
    setFail(null);
    try {
      if (units > 0 && shouldSaveNotebookGeneral && notebookGeneralChanged) {
        const result = await saveSetting(NOTEBOOK_PRICE_SETTING, notebookPrice);
        if (!result.ok) throw new Error(result.message || t('שמירת מחיר ברירת המחדל נכשלה.', 'Could not save the general default price.'));
      }
      for (const item of otherProductPriceRows) {
        if (!item.saveGeneral || !item.generalChanged) continue;
        const result = await save('otherProducts', { selling_price: item.unitPrice }, item.product?.id);
        if (!result.ok) throw new Error(result.message || t('שמירת מחיר ברירת המחדל נכשלה.', 'Could not save the general default price.'));
      }
      const storePrices = { ...(store?.item_price_defaults || {}) };
      for (const item of otherProductPriceRows) {
        if (item.saveStore && item.storeChanged) storePrices[item.key] = item.unitPrice;
      }
      const changedOtherProductStorePrices = otherProductPriceRows.some((item) => item.saveStore && item.storeChanged);
      const changedNotebookStorePrice = units > 0 && shouldSaveNotebookStore && notebookStoreChanged;
      const changedStorePrices = changedOtherProductStorePrices || changedNotebookStorePrice;
      if (changedStorePrices) {
        const result = await save('stores', {
          name: store.name,
          town: store.town,
          item_price_defaults: storePrices,
          ...(changedNotebookStorePrice ? { notebook_unit_price: notebookPrice } : {}),
        }, storeId);
        if (!result.ok) throw new Error(result.message || t('שמירת מחירי ברירת המחדל לחנות נכשלה.', 'Could not save this store’s default prices.'));
      }

      const values = {
        store_id: storeId,
        delivery_date: date,
        payment_model: paymentModel,
        items: notebookValue.items,
        manual_items: mapToItems(manualQty),
        package_ids: selectedPackageIds,
        package_id: selectedPackageIds.length === 1 ? selectedPackageIds[0] : undefined,
        total_units: units,
        other_product_units: otherProductUnits,
        other_product_items: otherProductValue.items,
        other_product_value: otherProductValue.total_value,
        notebook_value: notebookValue.total_value,
        unit_price: notebookValue.unit_price,
        price_source: units ? 'itemized' : 'none',
        total_value: Number((notebookValue.total_value + otherProductValue.total_value).toFixed(2)),
        reference,
      };
      const options = { allowStockOverride };
      const result = selectedPackageIds.length && !delivery?.id
        ? await issuePackages(selectedPackageIds, values, options)
        : await save('deliveries', values, delivery?.id, options);
      setSaving(false);
      if (result.ok) onClose();
      else setFail(result);
    } catch (error) {
      setSaving(false);
      setFail({ message: error.message || t('שמירת האספקה נכשלה.', 'Could not save delivery.') });
    }
  };

  return (
    <FormDialog
      wide
      title={delivery ? t('עריכת אספקה', 'Edit delivery') : t('אספקה חדשה', 'New delivery')}
      onClose={onClose}
      onSubmit={submit}
      saving={saving}
      canSubmit={!!storeId && (selectedPackageIds.length > 0 || units > 0 || otherProductUnits > 0) && (!hasStockIssues || allowStockOverride)}
      error={fail && <ViolationAlert result={fail} />}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('חנות', 'Store')}><StoreCombobox stores={data.stores} value={storeId} onChange={changeStore} /></Field>
        <Field label={t('תאריך', 'Date')}><Input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
        <Field label={t('תעודת משלוח', 'Delivery note')}><Input value={reference} onChange={(event) => setReference(event.target.value)} /></Field>
      </div>
      {storeId && <ModelBadge model={paymentModel} />}
      {!delivery?.id && (
        <Field label={t('חבילות מוכנות (אפשר לבחור כמה)', 'Ready packages (select multiple)')}>
          {storeId && packageOptions.length > 1 && (
            <p className="mb-2 text-xs text-muted-foreground">
              {t('כל החבילות זמינות לבחירה. חבילות מהעיר של החנות מופיעות ראשונות; ההמלצה היא הנדירה ביותר לעיר זו, ואם אין חבילות כאלה — הנדירה ביותר בכלל.', 'All packages are selectable. Packages for the store’s town appear first; the recommendation is the rarest for that town, or the rarest overall if none are assigned there.')}
            </p>
          )}
          <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border p-3">
            {packageOptions.map((pkg, index) => (
              <label key={pkg.id} className="flex cursor-pointer items-center gap-3 rounded-lg border p-2.5">
                <Checkbox checked={selectedPackageIds.includes(pkg.id)} onCheckedChange={() => togglePackage(pkg.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t('חבילה', 'Package')} #{pkg.package_number} · {pkg.town}</span>
                  {pkg.designated_store_id && (
                    <span className="mt-1 inline-flex rounded-full bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary">
                      {t('מיועד לחנות:', 'For store:')} {model.storeById[pkg.designated_store_id]?.name || t('חנות לא זמינה', 'Store unavailable')}
                    </span>
                  )}
                  <span className="block text-xs text-muted-foreground">{pkg.total_units} {t('יחידות', 'units')} · {pkg.items?.length || 0} {t('סוגים', 'variations')}</span>
                </span>
                {storeId && index === 0 && Number.isFinite(pkg.storeHistoryAverage) && (
                  <span className="rounded-full bg-brand/10 px-2 py-1 text-[11px] font-medium text-brand">
                    {pkg.storeTownMatch
                      ? t('מומלצת לעיר זו', 'Recommended for this town')
                      : t('מומלצת (אין חבילה מעיר זו)', 'Recommended (no package for this town)')}
                  </span>
                )}
              </label>
            ))}
            {!packageOptions.length && <p className="text-sm text-muted-foreground">
              {storeId && !String(store?.town || '').trim()
                ? t('לעיר של החנות לא הוגדרה עיר. עדכנו את פרטי החנות כדי להציג חבילות מתאימות.', 'This store has no town assigned. Update the store details to see matching packages.')
                : storeId
                  ? t('אין חבילות מוכנות לעיר של החנות. אפשר לבחור פריטים ידנית למטה.', 'No ready packages for this store’s town. You can choose items manually below.')
                  : t('אין חבילות מוכנות. אפשר לבחור פריטים ידנית למטה.', 'No ready packages. You can choose items manually below.')}
            </p>}
          </div>
        </Field>
      )}
      {!!selectedPackages.length && (
        <Field label={t('תכולת החבילות שנבחרו', 'Selected package contents')}>
          <div className="flex flex-wrap gap-2 rounded-xl border p-3">
            {selectedPackages.map((pkg) => (
              <span key={pkg.id} className="flex items-center gap-1 rounded-full border pe-2">
                #{pkg.package_number} · {pkg.town}:
                {(pkg.items || []).map((item) => <span key={item.serial_number} className="ms-1 flex items-center gap-1"><SerialBadge serial={item.serial_number} size="sm" />×{item.quantity}</span>)}
              </span>
            ))}
          </div>
        </Field>
      )}
      <Field label={t('פריטים נוספים בכמויות ידניות', 'Additional items and quantities')}>
        <QtyGrid
          entries={manualEntries}
          value={manualQty}
          onChange={setManualQty}
          limits={limits}
          limitLabel={t('מקס׳ תוספת ידנית', 'Max manual add')}
          quantityLabel={t('תוספת ידנית', 'Manual add')}
        />
      </Field>
      <Field label={t('מוצרים נוספים', 'Other products')}>
        <OtherProductQtyGrid
          products={data.otherProducts || []}
          value={otherProductQty}
          onChange={setOtherProductQty}
          limits={otherProductLimits}
          limitLabel={t('זמין במחסן', 'Available in warehouse')}
          quantityLabel={t('לאספקה', 'To deliver')}
          emptyText={t('אין מוצרים פעילים למשלוח.', 'No active products available to deliver.')}
        />
      </Field>
      <Field label={t('בדיקת מלאי לפני אספקה', 'Stock preview before delivery')}>
        <div className="mb-3 flex items-start gap-2 rounded-lg border p-3 text-sm">
          <Checkbox id={stockOverrideId} checked={allowStockOverride} onCheckedChange={(checked) => setAllowStockOverride(checked === true)} />
          <label htmlFor={stockOverrideId}>{t('אפשר אספקה גם כשאין מספיק מלאי במחסן', 'Allow delivery when warehouse stock is insufficient')}</label>
        </div>
        {stockPreview.length ? (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-start text-xs text-muted-foreground">
                <tr>
                  <th className="p-2 text-start">{t('מספר', 'Item')}</th>
                  <th className="p-2 text-end">{t('מחבילות', 'Packages')}</th>
                  <th className="p-2 text-end">{t('ידני', 'Manual')}</th>
                  <th className="p-2 text-end">{t('זמין לאספקה', 'Available')}</th>
                  <th className="p-2 text-end">{t('יישאר', 'Remaining')}</th>
                </tr>
              </thead>
              <tbody>
                {stockPreview.map((item) => (
                  <tr key={item.serial} className={item.remaining < 0 ? 'text-destructive' : ''}>
                    <td className="p-2"><SerialBadge serial={item.serial} size="sm" /></td>
                    <td className="p-2 text-end">{item.packageUnits}</td>
                    <td className="p-2 text-end">{item.manualUnits}</td>
                    <td className="p-2 text-end">{item.available}</td>
                    <td className="p-2 text-end">{allowStockOverride ? Math.max(0, item.remaining) : item.remaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted-foreground">{t('בחרי חבילות או כמויות כדי לראות את המלאי הצפוי.', 'Select packages or quantities to preview stock.')}</p>}
        {hasStockIssues && (
          <p className={`mt-2 flex items-start gap-2 rounded-lg border p-2 text-sm ${allowStockOverride ? 'border-amber-500/40 bg-amber-500/10 text-amber-800' : 'border-destructive/30 bg-destructive/5 text-destructive'}`} role="status">
            {allowStockOverride && <AlertTriangle className="h-4 w-4 shrink-0" />}
            <span>{allowStockOverride
              ? t('החריגה תאושר; המלאי הזמין במחסן לא ירד מתחת לאפס.', 'The shortage will be overridden; available warehouse stock will not fall below zero.')
              : <>{t('אין מספיק מלאי במחסן עבור', 'Insufficient warehouse stock for')} {[
                ...stockIssues.map((item) => item.serial),
                ...otherProductStockIssues.map((item) => (data.otherProducts || []).find((product) => product.id === item.product_id)?.name || item.product_id),
              ].join(', ')}.</>}</span>
          </p>
        )}
      </Field>
      {units > 0 && (
        <Field
          label={t('מחיר אחיד לכל המחברות באספקה', 'One price for all notebooks in this supply')}
          hint={t('מספרי המחברות נבדלים להפצה בלבד; המחיר זהה לכל המחברות.', 'Notebook numbers are only used for distribution; the price is the same for every notebook.')}
        >
          <div className="flex flex-wrap items-center gap-3">
            <Input
              type="number"
              min="0"
              step="0.01"
              dir="ltr"
              aria-label={t('מחיר לכל המחברות באספקה', 'Price for all notebooks in this supply')}
              value={notebookPriceInput === '' ? notebookPrice : notebookPriceInput}
              onChange={(event) => setNotebookPriceInput(event.target.value)}
              className="w-36"
            />
            {notebookGeneralChanged && (
              <label className="flex items-center gap-2 text-xs">
                <Checkbox checked={shouldSaveNotebookGeneral} onCheckedChange={(checked) => setSaveNotebookGeneral(checked === true)} />
                {t('שמירה כברירת מחדל כללית לכל המחברות', 'Save as the general default for all notebooks')}
              </label>
            )}
            {notebookStoreChanged && (
              <label className="flex items-center gap-2 text-xs">
                <Checkbox checked={shouldSaveNotebookStore} onCheckedChange={(checked) => setSaveNotebookStore(checked === true)} />
                {t('שמירה כברירת מחדל לחנות זו', 'Save as this store’s default')}
              </label>
            )}
          </div>
        </Field>
      )}
      {!!otherProductPriceRows.length && (
        <Field label={t('מחיר לכל מוצר נוסף', 'Price per other product')}>
          <div className="space-y-2">
            {otherProductPriceRows.map((item) => (
              <div key={item.product_id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
                <span className="min-w-32 text-sm font-medium">{item.product?.name || item.product_id}</span>
                <span className="text-sm text-muted-foreground">{t('כמות', 'Qty')}: {item.quantity}</span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  dir="ltr"
                  aria-label={t(`מחיר ל${item.product?.name || item.product_id}`, `Price for ${item.product?.name || item.product_id}`)}
                  value={otherProductPriceInputs[item.product_id] ?? item.unitPrice}
                  onChange={(event) => setOtherProductPriceInputs((current) => ({ ...current, [item.product_id]: event.target.value }))}
                  className="ms-auto w-32"
                />
                {item.generalChanged && (
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={item.saveGeneral}
                      onCheckedChange={(checked) => setSaveGeneralPrices((current) => ({ ...current, [item.key]: checked === true }))}
                    />
                    {t('שמירה כברירת מחדל כללית', 'Save as general default')}
                  </label>
                )}
                {item.storeChanged && (
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={item.saveStore}
                      onCheckedChange={(checked) => setSaveStorePrices((current) => ({ ...current, [item.key]: checked === true }))}
                    />
                    {t('שמירה כברירת מחדל לחנות', 'Save as this store’s default')}
                  </label>
                )}
              </div>
            ))}
          </div>
        </Field>
      )}
      <Field label={t('סיכום האספקה', 'Supply summary')}>
        <p className="pt-2 text-sm">{units} {t('מחברות', 'notebooks')} · {otherProductUnits} {t('מוצרים נוספים', 'other products')} · {money(notebookValue.total_value)} + {money(otherProductValue.total_value)} · <b>{money(notebookValue.total_value + otherProductValue.total_value)}</b></p>
      </Field>
    </FormDialog>
  );
}
