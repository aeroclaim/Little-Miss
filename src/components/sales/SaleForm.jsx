import React, { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import FormDialog from '@/components/shared/FormDialog';
import Field from '@/components/shared/Field';
import QtyGrid from '@/components/shared/QtyGrid';
import OtherProductQtyGrid from '@/components/shared/OtherProductQtyGrid';
import StoreCombobox from '@/components/shared/StoreCombobox';
import ModelBadge from '@/components/shared/ModelBadge';
import ViolationAlert from '@/components/shared/ViolationAlert';
import { useAppData } from '@/hooks/useAppData';
import { useActions } from '@/hooks/useActions';
import { useLang } from '@/lib/lang';
import { computeDeliverySaleRemainders, shelfLimits } from '@/lib/logic/inventory';
import { itemsToMap, mapToItems } from '@/lib/logic/items';
import { notebookUnitPrice, otherProductPriceKey, priceSaleItemsByDelivery, rememberedItemPrice } from '@/lib/logic/pricing';
import { sumQty, todayISO } from '@/lib/logic/format';
import { mapToProductItems, productItemsToMap, productItemsTotal } from '@/lib/logic/otherProducts.js';

export default function SaleForm({ sale, defaultStoreId, onClose }) {
  const { t, money } = useLang();
  const { data, model } = useAppData();
  const { save } = useActions();
  const [storeId, setStoreId] = useState(sale?.store_id || defaultStoreId || '');
  const [date, setDate] = useState(sale?.sale_date || todayISO());
  const [qty, setQty] = useState(sale ? itemsToMap(sale.items) : {});
  const [otherProductQty, setOtherProductQty] = useState(() => productItemsToMap(sale?.other_product_items));
  const [selectedDeliveryId, setSelectedDeliveryId] = useState('');
  const [notes, setNotes] = useState(sale?.notes || '');
  const [saving, setSaving] = useState(false);
  const [fail, setFail] = useState(null);

  const store = model.storeById[storeId];
  const storeDeliveries = (data.deliveries || [])
    .filter((delivery) => delivery.store_id === storeId)
    .slice()
    .sort((a, b) =>
      String(a.delivery_date || '').localeCompare(String(b.delivery_date || '')) ||
      String(a.id).localeCompare(String(b.id))
    );
  const deliveryRemainders = storeId ? computeDeliverySaleRemainders({
    deliveries: data.deliveries,
    returns: data.returns,
    sales: sale ? data.sales.filter((record) => record.id !== sale.id) : data.sales,
    otherProducts: data.otherProducts,
    storeId,
  }) : {};
  const selectedDeliveryRemainder = selectedDeliveryId ? deliveryRemainders[selectedDeliveryId] : null;
  const selectedNotebookLimits = selectedDeliveryRemainder ? itemsToMap(selectedDeliveryRemainder.items) : null;
  const selectedProductLimits = selectedDeliveryRemainder ? productItemsToMap(selectedDeliveryRemainder.other_product_items) : null;
  const original = sale && storeId === sale.store_id ? itemsToMap(sale.items) : {};
  const limits = selectedNotebookLimits || shelfLimits(model.storeStats[storeId], original);
  const productOriginal = sale && storeId === sale.store_id ? productItemsToMap(sale.other_product_items) : {};
  const productLimits = selectedProductLimits || Object.fromEntries((data.otherProducts || []).map((product) => [
    product.id,
    Math.max(0, Number(model.otherProductStoreStats[storeId]?.[product.id]?.inStore || 0) + (productOriginal[product.id] || 0)),
  ]));
  const entries = selectedNotebookLimits
    ? model.catalog.filter((entry) => selectedNotebookLimits[entry.serial] > 0)
    : model.catalog;
  const otherProducts = selectedProductLimits
    ? (data.otherProducts || []).filter((product) => selectedProductLimits[product.id] > 0)
    : data.otherProducts || [];
  const invoice = store?.payment_model === 'invoice';
  const items = mapToItems(qty);
  const units = sumQty(items);
  const otherProductItems = mapToProductItems(otherProductQty);
  const otherProductUnits = productItemsTotal(otherProductItems);
  const savedNotebookUnitPrice = notebookUnitPrice({
    settings: data.settings,
    store,
    products: model.catalog.map((entry) => entry.product).filter(Boolean),
  });
  const notebookFallbackPrices = Object.fromEntries(items.map((item) => {
    const saved = sale?.items?.find((entry) => String(entry.serial_number) === String(item.serial_number));
    return [String(item.serial_number), saved?.unit_price ?? sale?.unit_price ?? savedNotebookUnitPrice];
  }));
  const productFallbackPrices = Object.fromEntries(otherProductItems.map((item) => {
    const saved = sale?.other_product_items?.find((entry) => entry.product_id === item.product_id);
    const product = (data.otherProducts || []).find((entry) => entry.id === item.product_id);
    const savedAverage = sale?.other_product_units > 0
      ? Number(sale.other_product_value || 0) / Number(sale.other_product_units)
      : undefined;
    return [item.product_id, saved?.unit_price ?? savedAverage ??
      rememberedItemPrice(store, otherProductPriceKey(item.product_id), product?.selling_price)];
  }));
  const pricedItems = priceSaleItemsByDelivery({
    items,
    deliveries: storeDeliveries,
    remainders: deliveryRemainders,
    field: 'items',
    keyField: 'serial_number',
    fallbackPrices: notebookFallbackPrices,
    preferredDeliveryId: sale ? '' : selectedDeliveryId,
  });
  const pricedOtherProductItems = priceSaleItemsByDelivery({
    items: otherProductItems,
    deliveries: storeDeliveries,
    remainders: deliveryRemainders,
    field: 'other_product_items',
    keyField: 'product_id',
    fallbackPrices: productFallbackPrices,
    preferredDeliveryId: sale ? '' : selectedDeliveryId,
  });
  const notebookValue = invoice ? 0 : pricedItems.total_value;
  const otherProductValue = invoice ? 0 : pricedOtherProductItems.total_value;

  const changeStore = (id) => {
    setStoreId(id);
    setQty({});
    setOtherProductQty({});
    setSelectedDeliveryId('');
  };

  const submit = async () => {
    const overLimitSerials = Object.entries(qty)
      .filter(([serial, quantity]) => Number(quantity) > (Number(limits[serial]) || 0))
      .map(([serial]) => serial);
    if (overLimitSerials.length && !window.confirm(t(
      `הכמות עבור ${overLimitSerials.join(', ')} גדולה מהמלאי המדווח בחנות. לאשר דיווח מכירה מחוץ למלאי?`,
      `The quantity for ${overLimitSerials.join(', ')} exceeds the reported store stock. Approve this out-of-stock sale?`
    ))) return;
    setSaving(true);
    const sourceDeliveryId = sale?.source_delivery_id && storeId === sale.store_id
      ? sale.source_delivery_id
      : selectedDeliveryId;
    const source = sourceDeliveryId ? { source_delivery_id: sourceDeliveryId } : {};
    const res = await save('sales', {
      store_id: storeId, sale_date: date, items: pricedItems.items, total_units: units,
      other_product_units: otherProductUnits,
      other_product_items: pricedOtherProductItems.items,
      other_product_value: otherProductValue,
      notebook_value: notebookValue,
      unit_price: pricedItems.unit_price,
      total_value: Number((notebookValue + otherProductValue).toFixed(2)), notes,
      ...source,
    }, sale?.id, { allowStoreStockOverride: overLimitSerials });
    setSaving(false);
    if (res.ok) onClose();
    else setFail(res);
  };

  const selectDeliveryRemainder = (delivery) => {
    const remaining = deliveryRemainders[delivery.id];
    const deliveryItems = remaining?.items || [];
    const deliveryProductItems = remaining?.other_product_items || [];
    setSelectedDeliveryId(delivery.id);
    setQty(itemsToMap(deliveryItems));
    setOtherProductQty(productItemsToMap(deliveryProductItems));
  };

  const clearDeliverySelection = () => {
    setSelectedDeliveryId('');
    setQty({});
    setOtherProductQty({});
  };

  return (
    <FormDialog
      wide
      title={sale ? t('עריכת דיווח מכירה', 'Edit sales report') : t('דיווח מכירה חדש', 'New sales report')}
      onClose={onClose} onSubmit={submit} saving={saving} canSubmit={!!storeId && (units > 0 || otherProductUnits > 0)}
      error={fail && <ViolationAlert result={fail} />}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('חנות', 'Store')}><StoreCombobox stores={data.stores} value={storeId} onChange={changeStore} /></Field>
        <Field label={t('תאריך', 'Date')}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {store && <ModelBadge model={store.payment_model} />}
      {!sale && storeId && (
        <Field
          label={t('בחירת פריטים מאספקה', 'Select items from a delivery')}
          hint={t(
            'בחרו אספקה כדי למלא את הכמויות שנותרו, שנו אותן לפי מה שנמכר בפועל ואז שמרו. פעולות קודמות משויכות תחילה לאספקות הוותיקות ביותר.',
            'Select a delivery to fill its remaining quantities, adjust them to what actually sold, then save. Earlier sales and returns are attributed to the oldest deliveries first.'
          )}
        >
          <div className="space-y-2">
            {selectedDeliveryId && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary/5 p-3 text-sm">
                <span>{t('הכמויות מאספקה זו נטענו וניתנות לעריכה לפני השמירה.', 'This delivery’s quantities are loaded and can be edited before saving.')}</span>
                <Button type="button" size="sm" variant="ghost" onClick={clearDeliverySelection}>
                  {t('ניקוי בחירת האספקה', 'Clear delivery selection')}
                </Button>
              </div>
            )}
            {storeDeliveries.map((delivery) => {
              const remaining = deliveryRemainders[delivery.id] || { items: [], other_product_items: [] };
              const remainingUnits = sumQty(remaining.items);
              const remainingProductUnits = productItemsTotal(remaining.other_product_items);
              const isSelected = selectedDeliveryId === delivery.id;
              const disabled = saving || isSelected || units > 0 || otherProductUnits > 0 || remainingUnits + remainingProductUnits === 0;
              return (
                <div key={delivery.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {delivery.reference ? `${delivery.reference} · ` : ''}{delivery.delivery_date || t('תאריך לא ידוע', 'Date unknown')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {remainingUnits} {t('מחברות', 'notebooks')} + {remainingProductUnits} {t('מוצרים נוספים', 'other products')} {t('שנותרו', 'remaining')}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant={isSelected ? 'secondary' : 'outline'} disabled={disabled} onClick={() => selectDeliveryRemainder(delivery)}>
                    <BadgeCheck className="h-4 w-4" />
                    {isSelected ? t('נבחרה לעריכה', 'Selected for editing') : t('בחירת הכמויות שנותרו', 'Select remaining quantities')}
                  </Button>
                </div>
              );
            })}
            {!storeDeliveries.length && (
              <p className="text-sm text-muted-foreground">{t('אין אספקות קודמות לחנות זו.', 'This store has no previous deliveries.')}</p>
            )}
            {(units > 0 || otherProductUnits > 0) && (
              <p className="text-xs text-muted-foreground">{t('יש לנקות את הכמויות שנבחרו כדי להשתמש בפעולה זו.', 'Clear the selected quantities to use this action.')}</p>
            )}
          </div>
        </Field>
      )}
      <Field label={t('מה נמכר', 'What was sold')}>
        <QtyGrid
          key={`${storeId}-${selectedDeliveryId}`}
          entries={entries} value={qty} onChange={setQty} limits={limits}
          limitLabel={selectedDeliveryId ? t('באספקה', 'In delivery') : t('על המדף', 'On shelf')}
          quantityLabel={t('נמכר', 'Sold')}
          markSelectedAtLimitLabel={t('סימון כנמכר עד גמר המלאי', 'Mark selected sold out')}
          emptyText={selectedDeliveryId
            ? t('אין מחברות באספקה שנבחרה.', 'The selected delivery has no notebooks.')
            : storeId ? t('אין מלאי על המדף של החנות.', 'This store has nothing on its shelf.') : t('בחרו חנות קודם.', 'Select a store first.')}
        />
      </Field>
      <Field label={t('מוצרים נוספים שנמכרו', 'Other products sold')}>
        <OtherProductQtyGrid
          key={`${storeId}-${selectedDeliveryId}`}
          products={otherProducts}
          value={otherProductQty}
          onChange={setOtherProductQty}
          limits={productLimits}
          limitLabel={selectedDeliveryId ? t('באספקה', 'In delivery') : t('על המדף', 'On shelf')}
          quantityLabel={t('נמכרו', 'Sold')}
          markSelectedAtLimitLabel={t('סימון כנמכר עד גמר המלאי', 'Mark selected sold out')}
          emptyText={selectedDeliveryId
            ? t('אין מוצרים נוספים באספקה שנבחרה.', 'The selected delivery has no other products.')
            : storeId ? t('אין מוצרי מלאי על מדפי החנות.', 'This store has no other products on its shelf.') : t('בחרו חנות קודם.', 'Select a store first.')}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('סיכום', 'Summary')}
          hint={t('המחיר לכל פריט נלקח מהאספקות הישנות ביותר שעדיין על המדף.', 'Each item is priced from its oldest supply still on the shelf.')}
        >
          <p className="pt-2 text-sm">
            {units} {t('מחברות', 'notebooks')} + {otherProductUnits} {t('מוצרים נוספים', 'other products')} · <b>{money(notebookValue + otherProductValue)}</b>
            {invoice && <span className="ms-2 text-muted-foreground">{t('האספקה כבר חויבה; המכירה לא יוצרת חיוב נוסף.', 'The delivery was already invoiced; this sale adds no further charge.')}</span>}
          </p>
        </Field>
      </div>
      <Field label={t('הערות', 'Notes')}><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </FormDialog>
  );
}