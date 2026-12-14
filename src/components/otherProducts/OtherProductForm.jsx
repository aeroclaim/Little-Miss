import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import FormDialog from '@/components/shared/FormDialog';
import Field from '@/components/shared/Field';
import ViolationAlert from '@/components/shared/ViolationAlert';
import { useActions } from '@/hooks/useActions';
import { useLang } from '@/lib/lang';

export default function OtherProductForm({ product, onClose }) {
  const { t } = useLang();
  const { save } = useActions();
  const [values, setValues] = useState({
    name: product?.name || '',
    sku: product?.sku || '',
    description: product?.description || '',
    selling_price: String(product?.selling_price ?? ''),
    is_active: product?.is_active !== false,
  });
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(null);
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const submit = async () => {
    setSaving(true);
    setFailure(null);
    try {
      const result = await save('otherProducts', {
        ...values,
        name: values.name.trim(),
        selling_price: Number(values.selling_price),
      }, product?.id);
      if (result.ok) onClose();
      else setFailure(result);
    } catch (error) {
      setFailure({ message: error.message || t('שמירת המוצר נכשלה.', 'Could not save product.') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      title={product ? t('עריכת מוצר נוסף', 'Edit other product') : t('מוצר נוסף חדש', 'New other product')}
      onClose={onClose}
      onSubmit={submit}
      saving={saving}
      canSubmit={!!values.name.trim() && values.selling_price !== '' && Number(values.selling_price) >= 0}
      error={failure && <ViolationAlert result={failure} />}
    >
      <Field label={t('שם המוצר', 'Product name')}><Input value={values.name} onChange={set('name')} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('מק״ט (אופציונלי)', 'SKU (optional)')}><Input value={values.sku} onChange={set('sku')} /></Field>
        <Field label={t('מחיר ברירת מחדל כללי ליחידה', 'General default price per unit')}><Input type="number" min="0" step="0.01" dir="ltr" value={values.selling_price} onChange={set('selling_price')} /></Field>
      </div>
      <Field label={t('תיאור', 'Description')}><Textarea rows={2} value={values.description} onChange={set('description')} /></Field>
      {product && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={values.is_active} onChange={(event) => setValues((current) => ({ ...current, is_active: event.target.checked }))} />
          {t('מוצר פעיל', 'Product active')}
        </label>
      )}
    </FormDialog>
  );
}
