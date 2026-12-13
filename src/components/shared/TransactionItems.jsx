import React from 'react';
import { useLang } from '@/lib/lang';
import SerialBadge from '@/components/shared/SerialBadge';

export default function TransactionItems({ record, products = [] }) {
  const { t, num } = useLang();
  const notebooks = record?.items || [];
  const otherProducts = record?.other_product_items || [];
  if (!notebooks.length && !otherProducts.length) return <span>—</span>;

  return (
    <div className="flex flex-wrap gap-2">
      {notebooks.map((item, index) => (
        <span key={`${item.serial_number}-${index}`} className="inline-flex items-center gap-1 rounded-full border pe-2 text-sm">
          <SerialBadge serial={item.serial_number} size="sm" />×{num(item.quantity)}
        </span>
      ))}
      {otherProducts.map((item, index) => {
        const product = products.find((entry) => entry.id === item.product_id);
        return (
          <span key={`${item.product_id}-${index}`} className="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-sm">
            {product?.name || t('מוצר לא זמין', 'Product unavailable')} × {num(item.quantity)}
          </span>
        );
      })}
    </div>
  );
}
