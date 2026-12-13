import React, { useMemo, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import FormDialog from '@/components/shared/FormDialog';
import Field from '@/components/shared/Field';
import SerialBadge from '@/components/shared/SerialBadge';
import ViolationAlert from '@/components/shared/ViolationAlert';
import { useLang } from '@/lib/lang';
import { compareIdentifiers } from '@/lib/logic/serials';

export default function CatalogBulkEditDialog({ entries, towns, onClose, onApply, saving }) {
  const { t } = useLang();
  const [distributionStatus, setDistributionStatus] = useState('unchanged');
  const [townAction, setTownAction] = useState('none');
  const [selectedTowns, setSelectedTowns] = useState(new Set());
  const [fail, setFail] = useState(null);
  const serials = useMemo(() => entries.map((entry) => entry.serial).sort(compareIdentifiers), [entries]);

  const toggleTown = (name) => {
    setSelectedTowns((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const canApply = distributionStatus !== 'unchanged' ||
    (townAction !== 'none' && selectedTowns.size > 0);

  const submit = async () => {
    setFail(null);
    const changes = {
      ...(distributionStatus !== 'unchanged' ? { distribution_paused: distributionStatus === 'paused' } : {}),
      ...(townAction !== 'none' ? { townAction, townNames: [...selectedTowns] } : {}),
    };
    const result = await onApply(serials, changes);
    if (result.ok) onClose();
    else setFail(result);
  };

  return (
    <FormDialog
      wide
      title={t(`הגדרה מרובה של ${serials.length} פריטים`, `Configure ${serials.length} selected items`)}
      description={t('בדקו את הפריטים ואת השינויים לפני השמירה. שדות שלא תשנו יישארו ללא שינוי.', 'Review the selected items and changes before saving. Fields you leave unchanged will not be modified.')}
      onClose={onClose}
      onSubmit={submit}
      saving={saving}
      canSubmit={canApply}
      submitLabel={t('החלת השינויים', 'Apply changes')}
      error={fail && <ViolationAlert result={fail} />}
    >
      <div className="max-h-32 overflow-y-auto rounded-xl border bg-muted/30 p-3">
        <p className="mb-2 text-sm font-medium">{t('הפריטים שנבחרו', 'Selected items')}</p>
        <div className="flex flex-wrap gap-1.5">{serials.map((serial) => <SerialBadge key={serial} serial={serial} size="sm" />)}</div>
      </div>
      <Field
        label={t('הפצה', 'Distribution')}
        hint={t('פריטים מושהים לא ייכללו אוטומטית בחבילות. אפשר עדיין לספק אותם ידנית לאחר אישור אזהרה.', 'Paused items are excluded from automatic packages. Manual delivery is still allowed after confirming a warning.')}
      >
          <Select value={distributionStatus} onValueChange={setDistributionStatus}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="unchanged">{t('ללא שינוי', 'No change')}</SelectItem>
              <SelectItem value="paused">{t('לא להפצה כרגע', 'Not currently distributed')}</SelectItem>
              <SelectItem value="active">{t('זמין להפצה', 'Available for distribution')}</SelectItem>
            </SelectContent>
          </Select>
      </Field>
      <Field label={t('שיוך מספרים לערים', 'Assign numbers to towns')}>
        <Select value={townAction} onValueChange={setTownAction}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t('ללא שינוי', 'No change')}</SelectItem>
            <SelectItem value="assign">{t('הוספת המספרים הנבחרים לערים', 'Add selected numbers to towns')}</SelectItem>
            <SelectItem value="remove">{t('הסרת המספרים הנבחרים מערים', 'Remove selected numbers from towns')}</SelectItem>
          </SelectContent>
        </Select>
        {townAction !== 'none' && (
          <div className="mt-3 grid max-h-40 gap-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
            {[...towns].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'he')).map((town) => (
              <label key={town.id || town.name} className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={selectedTowns.has(town.name)} onCheckedChange={() => toggleTown(town.name)} />
                <span>{town.name}</span>
              </label>
            ))}
            {!towns.length && <span className="text-sm text-muted-foreground">{t('אין ערים שמורות.', 'No saved towns.')}</span>}
          </div>
        )}
      </Field>
      <p className="text-xs text-muted-foreground">
        {t('השהיית הפצה משפיעה על בחירה אוטומטית בלבד. אספקה ידנית תבקש אישור, ומכירות והחזרות על מלאי קיים יישארו ללא שינוי.', 'Pausing affects automatic package selection only. Manual deliveries ask for confirmation, and sales or returns for existing stock remain unchanged.')}
      </p>
    </FormDialog>
  );
}
