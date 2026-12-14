import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useLang } from '@/lib/lang';
import { cn } from '@/lib/utils';
import { updateUnsavedChange } from '@/lib/unsavedChanges';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

// Shared shell for every create / edit form. Mount it only while it should be open.
export default function FormDialog({ title, description, onClose, onSubmit, saving, error, submitLabel, wide, canSubmit = true, children }) {
  const { t, lang } = useLang();
  const dialogId = useRef(Symbol('form-dialog'));
  const dirty = useRef(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  useEffect(() => () => updateUnsavedChange(dialogId.current, false), []);

  const markDirty = (event) => {
    if (event.target.closest?.('[data-unsaved-ignore]')) return;
    if (dirty.current) return;
    dirty.current = true;
    updateUnsavedChange(dialogId.current, true, lang);
  };
  const requestClose = () => {
    if (saving) return;
    if (dirty.current) {
      setDiscardOpen(true);
      return;
    }
    onClose();
  };
  const discardChanges = () => {
    if (saving) return;
    if (dirty.current) {
      dirty.current = false;
      updateUnsavedChange(dialogId.current, false);
    }
    setDiscardOpen(false);
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent
        className={cn(
          'flex max-h-[92vh] w-[calc(100vw-1.5rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:rounded-2xl',
          wide ? 'max-w-5xl' : 'max-w-xl'
        )}
        onChangeCapture={markDirty}
        onInputCapture={markDirty}
        onClickCapture={(event) => {
          if (event.target.closest?.('[data-unsaved-ignore]')) return;
          if (event.target.closest?.('button,[role="checkbox"],[role="switch"],[role="radio"]')) markDirty(event);
        }}
      >
        <DialogHeader className="border-b px-6 py-5 pe-12 text-start sm:text-start">
          <DialogTitle className="font-display text-2xl font-bold">{title}</DialogTitle>
          <DialogDescription className={description ? '' : 'sr-only'}>{description || title}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {children}
          {error}
        </div>
        <div className="flex items-center justify-end gap-2 border-t bg-muted/40 px-6 py-4">
          <Button type="button" variant="ghost" onClick={requestClose} disabled={saving} data-unsaved-ignore>
            {t('ביטול', 'Cancel')}
          </Button>
          <Button type="button" onClick={onSubmit} disabled={saving || !canSubmit} className="min-w-28" data-unsaved-ignore>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitLabel || t('שמירה', 'Save')}
          </Button>
        </div>
      </DialogContent>
      {discardOpen && (
        <ConfirmDialog
          title={t('לצאת בלי לשמור?', 'Discard unsaved changes?')}
          text={t('יש שינויים שלא נשמרו. האם לצאת בלי לשמור?', 'You have unsaved changes. Leave without saving?')}
          confirmLabel={t('יציאה ללא שמירה', 'Discard changes')}
          busy={saving}
          onConfirm={discardChanges}
          onClose={() => setDiscardOpen(false)}
        />
      )}
    </Dialog>
  );
}