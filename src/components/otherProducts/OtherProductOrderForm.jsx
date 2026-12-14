import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import FormDialog from '@/components/shared/FormDialog';
import Field from '@/components/shared/Field';
import ViolationAlert from '@/components/shared/ViolationAlert';
import { useActions } from '@/hooks/useActions';
import { useLang } from '@/lib/lang';
import { todayISO } from '@/lib/logic/format';
import { validateProductOrder } from '@/lib/logic/otherProducts';

export default function OtherProductOrderForm({ products, onClose }) {
  const { t, money } = useLang();
  const { save } = useActions();
  const [orderDate, setOrderDate] = useState(todayISO());
  const [provider, setProvider] = useState('');
  const [reference, setReference] = useState('');
  const [totalPrice, setTotalPrice] = useState('');
  const [items, setItems] = useState([{ product_id: '', quantity: '1' }]);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(null);
  const updateItem = (index, patch) => setItems((current) => current.map((item, i) => i === index ? { ...item, ...patch } : item));
  const selectedIds = new Set(items.map((item) => item.product_id).filter(Boolean));
  const canSubmit = items.length > 0 && items.every((item) =>
    item.product_id && Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0
  ) && Number.isFinite(Number(totalPrice)) && Number(totalPrice) >= 0;

  const submit = async () => {
    setSaving(true);
    setFailure(null);
    try {
      const order = {
        order_date: orderDate,
        provider: provider.trim(),
        reference: reference.trim(),
        total_price: Number(totalPrice),
        items: items.map((item) => ({
          product_id: item.product_id,
          quantity: Math.floor(Number(item.quantity)),
          packaged: false,
          ready_quantity: 0,
        })),
      };
      validateProductOrder(order);
      const result = await save('otherProductOrders', order);
      if (result.ok) onClose();
      else setFailure(result);
    } catch (error) {
      setFailure({ message: error.message || t('שמירת הזמנת המוצרים נכשלה.', 'Could not save product order.') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      title={t('הזמנת מוצרים נוספים', 'Order other products')}
      description={t('ההוצאה נרשמת בעת ההזמנה. אפשר לעדכן את הכמות שנארזה בפועל, והיא תתווסף למלאי למכירה.', 'The expense is recorded when ordered. Update how many units are packaged, and that quantity becomes available for sale.')}
      onClose={onClose}
      onSubmit={submit}
      saving={saving}
      canSubmit={canSubmit && !!orderDate}
      error={failure && <ViolationAlert result={failure} />}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('תאריך הזמנה', 'Order date')}><Input type="date" value={orderDate} onChange={(event) => setOrderDate(event.target.value)} /></Field>
        <Field label={t('ספק', 'Supplier')}><Input value={provider} onChange={(event) => setProvider(event.target.value)} /></Field>
        <Field label={t('אסמכתא', 'Reference')}><Input value={reference} onChange={(event) => setReference(event.target.value)} /></Field>
        <Field label={t('סכום הוצאה להזמנה', 'Order expense amount')}><Input type="number" min="0" step="0.01" dir="ltr" value={totalPrice} onChange={(event) => setTotalPrice(event.target.value)} /></Field>
      </div>
      <Field label={t('מוצרים וכמויות', 'Products and quantities')}>
        <div className="space-y-2">
          {items.map((item, index) => (
            <div key={index} className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto]">
              <label className="space-y-1 text-sm">
                <span className="block text-xs text-muted-foreground">{t('מוצר', 'Product')}</span>
                <Select value={item.product_id || 'choose'} onValueChange={(value) => updateItem(index, { product_id: value === 'choose' ? '' : value })}>
                  <SelectTrigger><SelectValue placeholder={t('בחירת מוצר', 'Select a product')} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="choose">{t('בחירת מוצר', 'Select a product')}</SelectItem>
                    {products.filter((product) => product.is_active !== false && !product.is_unassigned_notebook && (!selectedIds.has(product.id) || product.id === item.product_id))
                      .slice()
                      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'he'))
                      .map((product) => <SelectItem key={product.id} value={product.id}>{product.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1 text-sm">
                <span className="block text-xs text-muted-foreground">{t('כמות להזמנה', 'Quantity ordered')}</span>
                <Input type="number" min="1" step="1" dir="ltr" value={item.quantity} onChange={(event) => updateItem(index, { quantity: event.target.value })} />
              </label>
              <Button type="button" variant="ghost" size="icon" aria-label={t('הסרת מוצר מההזמנה', 'Remove product from order')} disabled={items.length === 1} onClick={() => setItems((current) => current.filter((_, i) => i !== index))}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" onClick={() => setItems((current) => [...current, { product_id: '', quantity: '1' }])}>
            <Plus className="h-4 w-4" />{t('הוספת מוצר', 'Add product')}
          </Button>
        </div>
      </Field>
      <p className="rounded-lg bg-muted/50 p-3 text-sm">
        {t(`הוצאה שתירשם: ${money(Number(totalPrice) || 0)}`, `Expense to record: ${money(Number(totalPrice) || 0)}`)}
      </p>
    </FormDialog>
  );
}
