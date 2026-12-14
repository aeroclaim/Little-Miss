import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import FormDialog from '@/components/shared/FormDialog';
import Field from '@/components/shared/Field';
import { useLang } from '@/lib/lang';

export default function PackageBatchForm({ towns, stores, onClose, onCreate, saving }) {
  const { t } = useLang();
  const townOptions = towns
    .map((town) => ({ name: String(town.name || town.town || '').trim() }))
    .filter((town, index, list) => town.name && list.findIndex((entry) => entry.name.toLocaleLowerCase() === town.name.toLocaleLowerCase()) === index)
    .sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const [allocations, setAllocations] = useState(() => townOptions.map((town, id) => ({
    id,
    town: town.name,
    count: '0',
    designated_store_id: '',
  })));
  const [nextId, setNextId] = useState(townOptions.length);
  const selected = allocations
    .filter((allocation) => Number(allocation.count) > 0)
    .map((allocation) => ({
      ...allocation,
      count: Math.floor(Number(allocation.count)),
      designated_store_id: allocation.designated_store_id || undefined,
    }));
  const total = selected.reduce((sum, allocation) => sum + allocation.count, 0);
  const addAllocation = (town) => {
    setAllocations((current) => [...current, {
      id: nextId,
      town,
      count: '0',
      designated_store_id: '',
    }]);
    setNextId((current) => current + 1);
  };
  const updateAllocation = (id, patch) => setAllocations((current) =>
    current.map((allocation) => allocation.id === id ? { ...allocation, ...patch } : allocation)
  );

  return (
    <FormDialog
      title={t('תכנון חבילות חדשות', 'Plan a package batch')}
      description={t('בחרו כמות לכל עיר, ואפשר להקצות כל קבוצה לחנות מסוימת. אפשר להוסיף כמה קבוצות לאותה עיר.', 'Choose a package count for each town and optionally designate a store for each group. You can add multiple groups for the same town.')}
      onClose={onClose}
      onSubmit={() => onCreate(selected.map(({ town, count, designated_store_id }) => ({ town, count, designated_store_id })))}
      saving={saving}
      canSubmit={total > 0}
    >
      <Field label={t('חבילות לפי עיר', 'Packages per town')}>
        <div className="space-y-3">
          {townOptions.map((town) => {
            const townAllocations = allocations.filter((allocation) => allocation.town === town.name);
            const townStores = (stores || []).filter((store) =>
              store.is_active !== false &&
              String(store.town || '').trim().toLocaleLowerCase() === town.name.toLocaleLowerCase()
            ).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'he'));
            return (
              <div key={town.name} className="space-y-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{town.name}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => addAllocation(town.name)}>
                    <Plus className="h-4 w-4" />{t('הוספת קבוצה לעיר', 'Add another group')}
                  </Button>
                </div>
                {townAllocations.map((allocation, index) => (
                  <div key={allocation.id} className="grid items-end gap-3 rounded-md bg-muted/30 p-2 sm:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1.2fr)_auto]">
                    <span className="pb-2 text-sm text-muted-foreground">
                      {index === 0 ? t('קבוצה', 'Group 1') : t(`קבוצה ${index + 1}`, `Group ${index + 1}`)}
                    </span>
                    <label className="space-y-1">
                      <span className="block text-xs font-medium text-muted-foreground">{t('חבילות', 'Packages')}</span>
                      <Input
                        type="number"
                        min="0"
                        step="1"
                        dir="ltr"
                        value={allocation.count}
                        onChange={(event) => {
                          const value = event.target.value;
                          const count = value === '' ? '' : String(Math.max(0, Math.floor(Number(value) || 0)));
                          updateAllocation(allocation.id, { count });
                        }}
                        onBlur={() => updateAllocation(allocation.id, { count: String(Math.max(0, Math.floor(Number(allocation.count) || 0))) })}
                        className="h-9 w-24 text-center"
                        aria-label={t(`מספר חבילות בקבוצה ${index + 1} בעיר ${town.name}`, `Packages in group ${index + 1} for ${town.name}`)}
                      />
                    </label>
                    <label className="min-w-0 space-y-1">
                      <span className="block text-xs font-medium text-muted-foreground">{t('חנות מיועדת (אופציונלי)', 'Designated store (optional)')}</span>
                      <Select
                        value={allocation.designated_store_id || 'unassigned'}
                        onValueChange={(value) => updateAllocation(allocation.id, { designated_store_id: value === 'unassigned' ? '' : value })}
                      >
                        <SelectTrigger aria-label={t(`חנות מיועדת לקבוצה ${index + 1} בעיר ${town.name}`, `Designated store for group ${index + 1} in ${town.name}`)}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unassigned">{t('ללא חנות מסוימת', 'No specific store')}</SelectItem>
                          {townStores.map((store) => (
                            <SelectItem key={store.id} value={store.id}>{store.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                    {index > 0 && (
                      <Button type="button" variant="ghost" size="icon" aria-label={t(`הסרת קבוצה ${index + 1} בעיר ${town.name}`, `Remove group ${index + 1} for ${town.name}`)} onClick={() => setAllocations((current) => current.filter((entry) => entry.id !== allocation.id))}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
          {!townOptions.length && <p className="text-sm text-muted-foreground">{t('הוסיפו עיר לפני תכנון חבילות.', 'Add a town before planning packages.')}</p>}
        </div>
      </Field>
      <p className="rounded-lg bg-muted/50 p-3 text-sm font-medium">
        {t(`סה״כ ${total} חבילות`, `${total} packages total`)}
      </p>
    </FormDialog>
  );
}
