import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLang } from '@/lib/lang';
import { useAppData } from '@/hooks/useAppData';
import { useActions } from '@/hooks/useActions';
import PageHeader from '@/components/shared/PageHeader';
import Section from '@/components/shared/Section';
import Field from '@/components/shared/Field';
import ViolationAlert from '@/components/shared/ViolationAlert';
import welcomeVideoUrl from '@/assets/welcome-video.mp4';
import { NOTEBOOK_PRICE_SETTING, notebookUnitPrice } from '@/lib/logic/pricing';
import DocumentSettings from '@/components/documents/DocumentSettings';

export default function Settings() {
  const { t } = useLang();
  const { data } = useAppData();
  const { saveSetting } = useActions();
  const [notebookPrice, setNotebookPrice] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);
  const [priceFailure, setPriceFailure] = useState(null);

  useEffect(() => {
    if (!data) return;
    setNotebookPrice(String(notebookUnitPrice({
      settings: data.settings,
      products: data.products || [],
    })));
  }, [data]);

  const saveNotebookPrice = async () => {
    setSavingPrice(true);
    setPriceFailure(null);
    const result = await saveSetting(NOTEBOOK_PRICE_SETTING, Number(notebookPrice));
    setSavingPrice(false);
    if (!result.ok) setPriceFailure(result);
  };

  return (
    <>
      <PageHeader title={t('הגדרות', 'Settings')} />
      <Section
        title={t('מחיר מחברת כללי', 'General notebook price')}
        description={t('מחיר אחיד לכל מספרי המחברות. ניתן לשנות מחיר לחנות מסוימת בעת רישום אספקה.', 'One shared price for all notebook numbers. A store-specific price can be set when recording a delivery.')}
        className="mb-6"
      >
        <div className="max-w-sm space-y-3">
          <Field label={t('מחיר ליחידת מחברת', 'Price per notebook')}>
            <Input
              type="number"
              min="0"
              step="0.01"
              dir="ltr"
              value={notebookPrice}
              onChange={(event) => setNotebookPrice(event.target.value)}
            />
          </Field>
          <Button
            type="button"
            disabled={savingPrice || notebookPrice === '' || !Number.isFinite(Number(notebookPrice)) || Number(notebookPrice) < 0}
            onClick={saveNotebookPrice}
          >
            {savingPrice ? t('שומרת...', 'Saving...') : t('שמירת המחיר הכללי', 'Save general price')}
          </Button>
          {priceFailure && <ViolationAlert result={priceFailure} />}
        </div>
      </Section>
      {data && <DocumentSettings />}
      <Section
        title={t('סרטון פתיחה', 'Welcome video')}
        description={t('סרטון הפתיחה כלול באפליקציה ומתנגן בכל הפעלה.', 'The welcome video is bundled with the app and plays on every launch.')}
      >
        <video src={welcomeVideoUrl} controls muted playsInline className="aspect-video w-full max-w-xl rounded-xl bg-sidebar" />
      </Section>
    </>
  );
}