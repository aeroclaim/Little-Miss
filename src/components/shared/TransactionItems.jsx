import React from 'react';
import { useLang } from '@/lib/lang';
import SerialBadge from '@/components/shared/SerialBadge';

export default function TransactionItems({ record, products = [], deliveries = [], showDeliveryAllocations = false }) {
  const { t, num, date } = useLang();
  const notebooks = record?.items || [];
  const otherProducts = record?.other_product_items || [];
  if (!notebooks.length && !otherProducts.length) return <span>—</span>;

  const deliveryDetails = (item) => {
    if (!showDeliveryAllocations) return null;
    const allocations = item.delivery_allocations?.length
      ? item.delivery_allocations
      : record.source_delivery_id ? [{
          delivery_id: record.source_delivery_id,
          quantity: item.quantity,
          delivery_date: deliveries.find((delivery) => delivery.id === record.source_delivery_id)?.delivery_date,
          reference: deliveries.find((delivery) => delivery.id === record.source_delivery_id)?.reference,
        }] : [];
    if (!allocations.length) {
      const quantity = Number(item.unallocated_quantity || 0);
      return (
        <span className="block text-xs text-muted-foreground">
          {quantity > 0
            ? t(`${num(quantity)} יח׳ לא שויכו לאספקה`, `${num(quantity)} not matched to a delivery`)
            : t('אספקת המקור לא תועדה בדיווח זה', 'Source delivery not recorded in this report')}
        </span>
      );
    }
    return (
      <span className="block text-xs text-muted-foreground">
        {allocations.map((allocation, index) => {
          const delivery = deliveries.find((entry) => entry.id === allocation.delivery_id);
          const reference = allocation.reference || delivery?.reference;
          const deliveryDate = allocation.delivery_date || delivery?.delivery_date;
          return (
            <span key={`${allocation.delivery_id || index}-${index}`} className="block">
              {num(allocation.quantity)} · {reference ? `${reference} · ` : ''}{deliveryDate ? date(deliveryDate) : t('תאריך אספקה לא ידוע', 'Delivery date unavailable')}
            </span>
          );
        })}
        {Number(item.unallocated_quantity || 0) > 0 && (
          <span className="block">{num(item.unallocated_quantity)} · {t('לא שויכו לאספקה', 'not matched to a delivery')}</span>
        )}
      </span>
    );
  };

  return (
    <div className={showDeliveryAllocations ? 'space-y-1' : 'flex flex-wrap gap-2'}>
      {notebooks.map((item, index) => (
        <div key={`${item.serial_number}-${index}`}>
          <span className="inline-flex items-center gap-1 rounded-full border pe-2 text-sm">
            <SerialBadge serial={item.serial_number} size="sm" />×{num(item.quantity)}
          </span>
          {deliveryDetails(item)}
        </div>
      ))}
      {otherProducts.map((item, index) => {
        const product = products.find((entry) => entry.id === item.product_id);
        return (
          <div key={`${item.product_id}-${index}`}>
            <span className="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-sm">
              {product?.name || t('מוצר לא זמין', 'Product unavailable')} × {num(item.quantity)}
            </span>
            {deliveryDetails(item)}
          </div>
        );
      })}
    </div>
  );
}
