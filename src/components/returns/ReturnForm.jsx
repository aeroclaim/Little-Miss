import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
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
import { itemsToMap, returnItems } from '@/lib/logic/items';
import { round2, sumQty, todayISO } from '@/lib/logic/format';
import { notebookUnitPrice, otherProductPriceKey, priceSaleItemsByDelivery, rememberedItemPrice } from '@/lib/logic/pricing';
import { mapToProductItems, productItemsToMap, productItemsTotal } from '@/lib/logic/otherProducts.js';

export default function ReturnForm({ ret, defaultStoreId, onClose }) {
  const { t, money } = useLang();
  const { data, model } = useAppData();
  const { save } = useActions();
  const [storeId, setStoreId] = useState(ret?.store_id || defaultStoreId || '');
  const [date, setDate] = useState(ret?.return_date || todayISO());
  const [qty, setQty] = useState(ret ? itemsToMap(ret.items) : {});
  const [otherProductQty, setOtherProductQty] = useState(() => productItemsToMap(ret?.other_product_items));
  const [otherProductFaultyQty, setOtherProductFaultyQty] = useState(() => productItemsToMap(ret?.other_product_items, 'faulty_quantity'));
  const [faulty, setFaulty] = useState(ret ? itemsToMap(ret.items, 'faulty_quantity') : {});
  const [reason, setReason] = useState(ret?.reason || '');
  const [credit, setCredit] = useState(ret ? (ret.credit_value ?? '') : '');
  const [saving, setSaving] = useState(false);
  const [fail, setFail] = useState(null);

  const store = model.storeById[storeId];
  const original = ret && storeId === ret.store_id ? itemsToMap(ret.items) : {};
  const limits = shelfLimits(model.storeStats[storeId], original);
  const productOriginal = ret && storeId === ret.store_id ? productItemsToMap(ret.other_product_items) : {};
  const productLimits = Object.fromEntries((data.otherProducts || []).map((product) => [
    product.id,
    Math.max(0, Number(model.otherProductStoreStats[storeId]?.[product.id]?.inStore || 0) + (productOriginal[product.id] || 0)),
  ]));
  const entries = model.catalog.filter((e) => (limits[e.serial] || 0) > 0);
  const items = returnItems(qty, faulty);
  const units = sumQty(items);
  const faultyUnits = sumQty(items, 'faulty_quantity');
  const returned = Object.fromEntries(items.map((it) => [it.serial_number, it.quantity]));
  const invoice = store?.payment_model === 'invoice';
  const otherProductItems = mapToProductItems(otherProductQty, { faulty_quantity: 0 });
  const otherProductUnits = productItemsTotal(otherProductItems);
  const otherProductFaulty = mapToProductItems(otherProductFaultyQty);
  const faultyByProduct = Object.fromEntries(otherProductFaulty.map((item) => [item.product_id, item.quantity]));
  const returnedOtherProductItems = otherProductItems.map((item) => ({ ...item, faulty_quantity: faultyByProduct[item.product_id] || 0 }));
  const storeDeliveries = (data.deliveries || [])
    .filter((delivery) => delivery.store_id === storeId)
    .slice()
    .sort((a, b) =>
      String(a.delivery_date || '').localeCompare(String(b.delivery_date || '')) ||
      String(a.id).localeCompare(String(b.id))
    );
  const deliveryRemainders = storeId && !ret ? computeDeliverySaleRemainders({
    deliveries: data.deliveries,
    returns: data.returns,
    sales: data.sales,
    otherProducts: data.otherProducts,
    storeId,
  }) : {};
  const savedNotebookUnitPrice = notebookUnitPrice({
    settings: data.settings,
    store,
    products: model.catalog.map((entry) => entry.product).filter(Boolean),
  });
  const notebookFallbackPrices = Object.fromEntries(items.map((item) => {
    const saved = ret?.items?.find((entry) => String(entry.serial_number) === String(item.serial_number));
    return [String(item.serial_number), saved?.unit_price ?? ret?.unit_price ?? savedNotebookUnitPrice];
  }));
  const productFallbackPrices = Object.fromEntries(returnedOtherProductItems.map((item) => {
    const saved = ret?.other_product_items?.find((entry) => entry.product_id === item.product_id);
    const product = (data.otherProducts || []).find((entry) => entry.id === item.product_id);
    return [item.product_id, saved?.unit_price ??
      rememberedItemPrice(store, otherProductPriceKey(item.product_id), product?.selling_price)];
  }));
  const pricedItems = priceSaleItemsByDelivery({
    items,
    deliveries: ret ? [] : storeDeliveries,
    remainders: deliveryRemainders,
    field: 'items',
    keyField: 'serial_number',
    fallbackPrices: notebookFallbackPrices,
  });
  const pricedOtherProductItems = priceSaleItemsByDelivery({
    items: returnedOtherProductItems,
    deliveries: ret ? [] : storeDeliveries,
    remainders: deliveryRemainders,
    field: 'other_product_items',
    keyField: 'product_id',
    fallbackPrices: productFallbackPrices,
  });
  const autoCredit = invoice ? round2(pricedItems.total_value + pricedOtherProductItems.total_value) : 0;
  const creditValue = credit !== '' && Number(credit) >= 0 ? round2(Number(credit)) : autoCredit;

  const changeStore = (id) => {
    setStoreId(id);
    setQty({});
    setOtherProductQty({});
    setOtherProductFaultyQty({});
    setFaulty({});
    setCredit('');
  };

  const submit = async () => {
    setSaving(true);
    const res = await save('returns', {
      store_id: storeId, return_date: date, items: pricedItems.items, total_units: units, faulty_units: faultyUnits,
      other_product_items: pricedOtherProductItems.items,
      other_product_units: otherProductUnits,
      credit_value: creditValue, reason,
    }, ret?.id);
    setSaving(false);
    if (res.ok) onClose();
    else setFail(res);
  };

  return (
    <FormDialog
      wide
      title={ret ? t('עריכת החזרה', 'Edit return') : t('החזרה חדשה', 'New return')}
      onClose={onClose} onSubmit={submit} saving={saving} canSubmit={!!storeId && (units > 0 || otherProductUnits > 0)}
      error={fail && <ViolationAlert result={fail} />}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('חנות', 'Store')}><StoreCombobox stores={data.stores} value={storeId} onChange={changeStore} /></Field>
        <Field label={t('תאריך', 'Date')}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={t('סיבה', 'Reason')}><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
      {store && <ModelBadge model={store.payment_model} />}
      <Field label={t('כמויות שהוחזרו', 'Returned quantities')}>
        <QtyGrid
          entries={entries} value={qty} onChange={setQty} limits={limits}
          limitLabel={t('על המדף', 'On shelf')}
          quantityLabel={t('הוחזר', 'Returned')}
          emptyText={storeId ? t('אין מלאי על המדף של החנות.', 'This store has nothing on its shelf.') : t('בחרו חנות קודם.', 'Select a store first.')}
        />
      </Field>
      <Field label={t('מוצרים נוספים שהוחזרו', 'Other products returned')}>
        <OtherProductQtyGrid
          products={data.otherProducts || []}
          value={otherProductQty}
          onChange={setOtherProductQty}
          limits={productLimits}
          limitLabel={t('על המדף', 'On shelf')}
          quantityLabel={t('הוחזרו', 'Returned')}
          emptyText={storeId ? t('אין מוצרי מלאי על מדפי החנות.', 'This store has no other products on its shelf.') : t('בחרו חנות קודם.', 'Select a store first.')}
        />
      </Field>
      {units > 0 && (
        <Field label={t('מתוכן תקולים (לא חוזרים למלאי)', 'Of which faulty (not returned to stock)')}>
          <QtyGrid
            entries={entries.filter((e) => returned[e.serial])}
            value={faulty}
            onChange={setFaulty}
            limits={returned}
            limitLabel={t('הוחזרו', 'Returned')}
            quantityLabel={t('תקולים', 'Faulty')}
          />
        </Field>
      )}
      {otherProductUnits > 0 && (
        <Field label={t('מתוך המוצרים הנוספים, כמה תקולים?', 'How many of the returned other products are faulty?')}>
          <OtherProductQtyGrid
            products={(data.otherProducts || []).filter((product) => otherProductQty[product.id])}
            value={otherProductFaultyQty}
            onChange={setOtherProductFaultyQty}
            limits={Object.fromEntries(Object.entries(otherProductQty).filter(([, quantity]) => Number(quantity) > 0))}
            limitLabel={t('הוחזרו', 'Returned')}
            quantityLabel={t('תקולים', 'Faulty')}
          />
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('זיכוי לחנות (₪, ריק = אוטומטי)', 'Credit to the store (ILS, empty = automatic)')}
          hint={invoice ? t('חנות בחשבונית: הזיכוי מחושב לפי המחיר שנרשם לכל פריט באספקה.', 'Invoice store: credit uses the per-item prices recorded on delivery.') : t('חנות בתשלום לפי מכירה: אין זיכוי כברירת מחדל.', 'Consignment store: no credit by default.')}
        >
          <Input type="number" step="0.01" dir="ltr" value={credit} placeholder={String(autoCredit)} onChange={(e) => setCredit(e.target.value)} />
        </Field>
        <Field label={t('סיכום', 'Summary')}>
          <p className="pt-2 text-sm">{units} {t('מחברות', 'notebooks')} + {otherProductUnits} {t('מוצרים נוספים', 'other products')} · {faultyUnits + productItemsTotal(otherProductFaulty)} {t('תקולים', 'faulty')} · {t('זיכוי', 'credit')} <b>{money(creditValue)}</b></p>
        </Field>
      </div>
    </FormDialog>
  );
}