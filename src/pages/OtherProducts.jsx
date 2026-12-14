import React, { useState } from 'react';
import { AlertCircle, Box, Check, Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppData } from '@/hooks/useAppData';
import { useActions } from '@/hooks/useActions';
import { useLang } from '@/lib/lang';
import PageHeader from '@/components/shared/PageHeader';
import DataTable from '@/components/shared/DataTable';
import EmptyState from '@/components/shared/EmptyState';
import LoadingBlock from '@/components/shared/LoadingBlock';
import RowActions from '@/components/shared/RowActions';
import useDeleteFlow from '@/components/shared/useDeleteFlow';
import OtherProductForm from '@/components/otherProducts/OtherProductForm';
import OtherProductOrderForm from '@/components/otherProducts/OtherProductOrderForm';
import OtherProductReadinessDialog from '@/components/otherProducts/OtherProductReadinessDialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { isUnassignedNotebookCandidate, otherProductReadyQuantity } from '@/lib/logic/otherProducts';

export default function OtherProducts() {
  const { t, num, money, date } = useLang();
  const { data, model } = useAppData();
  const { remove, migrateUnassignedNotebookProduct } = useActions();
  const del = useDeleteFlow({
    run: (id) => remove('otherProductOrders', id),
    title: () => t('למחוק הזמנת מוצרים?', 'Delete this product order?'),
  });
  const [productForm, setProductForm] = useState(null);
  const [orderForm, setOrderForm] = useState(false);
  const [readinessOrder, setReadinessOrder] = useState(null);
  const [salesProduct, setSalesProduct] = useState(null);
  const [migrationBusy, setMigrationBusy] = useState('');
  const [migrationResult, setMigrationResult] = useState(null);
  const products = data.otherProducts || [];
  const orders = data.otherProductOrders || [];
  if (!model) return <LoadingBlock />;

  const productColumns = [
    { key: 'name', header: t('מוצר', 'Product'), sort: (product) => product.name, cell: (product) => (
      <span className="block min-w-48">
        <span className="block font-medium">{product.name}</span>
        {isUnassignedNotebookCandidate(product) && (
          <span className="mt-1 block text-xs text-primary">
            {t('נראה כמחברות ללא מספר; העבירו לרישום מחברות כדי לדווח לפי מחברת.', 'This looks like unnumbered notebooks; move it to notebook records to report it as notebooks.')}
          </span>
        )}
      </span>
    ) },
    { key: 'sku', header: t('מק״ט', 'SKU'), cell: (product) => product.sku || '—' },
    { key: 'price', header: t('מחיר ברירת מחדל', 'Default price'), align: 'end', sort: (product) => product.selling_price, cell: (product) => money(product.selling_price) },
    { key: 'sold', header: t('נמכרו', 'Sold'), align: 'end', sort: (product) => model.otherProductStock[product.id]?.sold || 0, cell: (product) => (
      <Button type="button" variant="ghost" size="sm" onClick={(event) => {
        event.stopPropagation();
        setSalesProduct(product);
      }}>
        {num(model.otherProductStock[product.id]?.sold || 0)} · {t('לפי חנות', 'By store')}
      </Button>
    ) },
    { key: 'stock', header: t('מלאי למכירה', 'Saleable stock'), align: 'end', sort: (product) => model.otherProductStock[product.id]?.available || 0, cell: (product) => num(model.otherProductStock[product.id]?.available || 0) },
    { key: 'pending', header: t('ממתינים לאריזה', 'Awaiting packaging'), align: 'end', cell: (product) => num(orders.reduce((sum, order) => sum + (order.items || []).filter((item) => item.product_id === product.id).reduce((total, item) => total + Math.max(0, Number(item.quantity || 0) - otherProductReadyQuantity(item)), 0), 0)) },
    { key: 'active', header: t('מצב', 'Status'), cell: (product) => product.is_active === false ? t('לא פעיל', 'Inactive') : t('פעיל', 'Active') },
    {
      key: 'actions',
      header: '',
      align: 'end',
      cell: (product) => product.is_unassigned_notebook
        ? <span className="text-xs text-muted-foreground">{t('מחברות ללא מספר', 'Unnumbered notebooks')}</span>
        : (
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant={isUnassignedNotebookCandidate(product) ? 'default' : 'outline'}
              disabled={Boolean(migrationBusy)}
              onClick={async (event) => {
                event.stopPropagation();
                if (!window.confirm(t(
                  `להעביר את „${product.name}” למלאי מחברות לא ממוספרות? כל האספקות, ההחזרות והמכירות הקיימות של המוצר יועברו להיסטוריית המחברות.`,
                  `Convert “${product.name}” to unnumbered notebooks? Its existing deliveries, returns, and sales will be moved into notebook history.`
                ))) return;
                setMigrationBusy(product.id);
                setMigrationResult(null);
                const result = await migrateUnassignedNotebookProduct(product.id);
                setMigrationResult(result.ok
                  ? { ok: true, message: t(`ההעברה הושלמה (${result.migratedRecords} רשומות).`, `Migration complete (${result.migratedRecords} records).`) }
                  : { ok: false, message: result.message });
                setMigrationBusy('');
              }}
            >
              {migrationBusy === product.id && <Loader2 className="h-4 w-4 animate-spin" />}
              {isUnassignedNotebookCandidate(product)
                ? t('העברה לרישום מחברות', 'Move to notebook records')
                : t('הגדרה כמחברות לא ממוספרות', 'Use for unnumbered notebooks')}
            </Button>
            <RowActions onEdit={() => setProductForm(product)} />
          </div>
        ),
    },
  ];

  const orderColumns = [
    { key: 'date', header: t('תאריך', 'Date'), sort: (order) => order.order_date, firstSort: 'desc', cell: (order) => date(order.order_date) },
    { key: 'supplier', header: t('ספק', 'Supplier'), cell: (order) => order.provider || '—' },
    { key: 'reference', header: t('אסמכתא', 'Reference'), cell: (order) => order.reference || '—' },
    {
      key: 'items',
      header: t('מוצרים', 'Products'),
      cell: (order) => (order.items || []).map((item) => {
        const product = products.find((entry) => entry.id === item.product_id);
        return `${product?.name || t('מוצר לא זמין', 'Product unavailable')} × ${num(item.quantity)}`;
      }).join(', '),
    },
    {
      key: 'packaged',
      header: t('ארוזים', 'Packaged'),
      cell: (order) => {
        const total = (order.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
        const ready = (order.items || []).reduce((sum, item) => sum + otherProductReadyQuantity(item), 0);
        const hasOtherReadiness = (order.items || []).some((item) =>
          !products.find((product) => product.id === item.product_id)?.is_unassigned_notebook
        );
        return (
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">{num(ready)} / {num(total)}</span>
            {hasOtherReadiness
              ? <Button type="button" size="sm" variant="outline" onClick={() => setReadinessOrder(order)}><Check className="h-4 w-4" />{t('עדכון אריזה', 'Update packaging')}</Button>
              : <span className="text-xs text-muted-foreground">{t('עדכון דרך הזמנות הדפסה', 'Update via Print Orders')}</span>}
          </div>
        );
      },
    },
    { key: 'cost', header: t('הוצאה', 'Expense'), align: 'end', sort: (order) => order.total_price, cell: (order) => money(order.total_price) },
    { key: 'actions', header: '', align: 'end', cell: (order) => <Button type="button" size="sm" variant="ghost" onClick={() => del.ask(order)}>{t('מחיקה', 'Delete')}</Button> },
  ];

  return (
    <>
      <PageHeader
        title={t('מוצרים נוספים', 'Other products')}
        subtitle={t('מוצרים שאינם חלק מאוספי המכתביות, עם הזמנות, אריזה ומלאי נפרדים.', 'Products separate from note collections, with their own orders, packaging, and stock.')}
        actions={(
          <>
            <Button type="button" variant="outline" onClick={() => setProductForm({})}><Plus className="h-4 w-4" />{t('מוצר חדש', 'New product')}</Button>
            <Button type="button" onClick={() => setOrderForm(true)} disabled={!products.some((product) => product.is_active !== false)}><Plus className="h-4 w-4" />{t('הזמנה חדשה', 'New order')}</Button>
          </>
        )}
      />
      <div className="space-y-6">
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t('קטלוג מוצרים', 'Product catalog')}</h2>
          {migrationResult && (
            <p role={migrationResult.ok ? 'status' : 'alert'} className={`mb-3 flex items-center gap-2 text-sm ${migrationResult.ok ? 'text-muted-foreground' : 'text-destructive'}`}>
              {!migrationResult.ok && <AlertCircle className="h-4 w-4" />}
              {migrationResult.message}
            </p>
          )}
          <DataTable columns={productColumns} rows={products} empty={<EmptyState icon={Box} title={t('אין מוצרים נוספים', 'No other products')} text={t('הוסיפו מוצר כדי לרשום הזמנות ולעקוב אחרי המלאי שלו.', 'Add a product to record orders and track its stock.')} />} />
        </section>
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t('הזמנות מוצרים', 'Product orders')}</h2>
          <DataTable columns={orderColumns} rows={orders} initialSort={{ key: 'date', dir: 'desc' }} empty={<EmptyState icon={Box} title={t('אין הזמנות מוצרים', 'No product orders')} text={t('הזמינו מוצרים וסמנו אותם כארוזים לפני שמוכרים או מספקים אותם.', 'Order products and mark them packaged before selling or supplying them.')} />} />
        </section>
      </div>
      {productForm && <OtherProductForm key={productForm.id || 'new-product'} product={productForm.id ? productForm : null} onClose={() => setProductForm(null)} />}
      {orderForm && <OtherProductOrderForm products={products} onClose={() => setOrderForm(false)} />}
      {readinessOrder && <OtherProductReadinessDialog key={readinessOrder.id} order={readinessOrder} products={products} onClose={() => setReadinessOrder(null)} />}
      <Dialog open={!!salesProduct} onOpenChange={(open) => { if (!open) setSalesProduct(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{salesProduct?.name} · {t('מכירות לפי חנות', 'Sales by store')}</DialogTitle>
            <DialogDescription>
              {t('הכמויות המצטברות שנמכרו, הוחזרו ונשארו בחנויות.', 'Cumulative quantities sold, returned, and remaining at stores.')}
            </DialogDescription>
          </DialogHeader>
          {salesProduct && (() => {
            const storeRows = (data.stores || [])
              .map((store) => ({ store, stats: model.otherProductStoreStats[store.id]?.[salesProduct.id] }))
              .filter(({ stats }) => stats && (stats.delivered || stats.returned || stats.sold || stats.inStore));
            const totals = storeRows.reduce((result, { stats }) => ({
              delivered: result.delivered + stats.delivered,
              returned: result.returned + stats.returned,
              sold: result.sold + stats.sold,
              inStore: result.inStore + stats.inStore,
            }), { delivered: 0, returned: 0, sold: 0, inStore: 0 });
            return (
              <div className="space-y-2">
                <div className="grid grid-cols-[minmax(0,1fr)_repeat(4,4rem)] gap-2 px-2 text-xs font-medium text-muted-foreground">
                  <span>{t('חנות', 'Store')}</span>
                  <span className="text-end">{t('סופקו', 'Delivered')}</span>
                  <span className="text-end">{t('הוחזרו', 'Returned')}</span>
                  <span className="text-end">{t('נמכרו', 'Sold')}</span>
                  <span className="text-end">{t('על המדף', 'On shelf')}</span>
                </div>
                <div className="max-h-72 space-y-1 overflow-y-auto">
                  {storeRows.map(({ store, stats }) => (
                    <div key={store.id} className="grid grid-cols-[minmax(0,1fr)_repeat(4,4rem)] gap-2 rounded-md border px-2 py-2 text-sm">
                      <span className="truncate font-medium">{store.name}</span>
                      <span className="text-end tabular-nums">{num(stats.delivered)}</span>
                      <span className="text-end tabular-nums">{num(stats.returned)}</span>
                      <span className="text-end font-semibold tabular-nums">{num(stats.sold)}</span>
                      <span className="text-end tabular-nums">{num(stats.inStore)}</span>
                    </div>
                  ))}
                  {!storeRows.length && <p className="p-4 text-center text-sm text-muted-foreground">{t('עדיין אין תנועות מוצר בחנויות.', 'There are no product movements at stores yet.')}</p>}
                </div>
                {!!storeRows.length && (
                  <div className="grid grid-cols-[minmax(0,1fr)_repeat(4,4rem)] gap-2 border-t px-2 pt-2 text-sm font-semibold">
                    <span>{t('סה״כ', 'Total')}</span>
                    <span className="text-end tabular-nums">{num(totals.delivered)}</span>
                    <span className="text-end tabular-nums">{num(totals.returned)}</span>
                    <span className="text-end tabular-nums">{num(totals.sold)}</span>
                    <span className="text-end tabular-nums">{num(totals.inStore)}</span>
                  </div>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
      {del.dialog}
    </>
  );
}
