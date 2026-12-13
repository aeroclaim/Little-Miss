import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/components/ui/use-toast';
import Section from '@/components/shared/Section';
import Field from '@/components/shared/Field';
import { useAppData } from '@/hooks/useAppData';
import { useActions } from '@/hooks/useActions';
import { useLang } from '@/lib/lang';
import { isDesktop } from '@/lib/runtime';
import { dataLayer } from '@/data/dataLayer';
import { DOCUMENT_LOGO_SETTING, loadLogoDataUrl } from '@/lib/documentService';
import { renderDocumentHtml } from '@/lib/logic/documentHtml';
import { computeTotals, DOCUMENT_SETTINGS_KEY, DOCUMENT_TYPES, parseDocumentSettings, VAT_MODES } from '@/lib/logic/documents';

const VAT_LABELS = { none: ['ללא מע"מ (עוסק פטור)', 'No VAT (exempt dealer)'], added: ['מע"מ נוסף למחירים', 'VAT added on top of prices'], included: ['מע"מ כלול במחירים', 'VAT included in prices'] };
const SAMPLE_LINES = [
  { description: "מחברת Little Miss מס' 12", quantity: 24, unit_price: 15, line_value: 360 },
  { description: "מחברת Little Miss מס' 7", quantity: 24, unit_price: 15, line_value: 360 },
];

export default function DocumentSettings() {
  const { t } = useLang();
  const { data } = useAppData();
  const { saveSetting } = useActions();
  const [form, setForm] = useState(() => parseDocumentSettings(data.settings));
  const [saving, setSaving] = useState(false);
  const [logo, setLogo] = useState('');
  const [secretState, setSecretState] = useState({});
  const [apiKey, setApiKey] = useState('');
  const [gmailPassword, setGmailPassword] = useState('');
  const logoRef = (data.settings || []).find((setting) => setting.key === DOCUMENT_LOGO_SETTING)?.value || '';

  useEffect(() => { loadLogoDataUrl(data.settings).then(setLogo); }, [data.settings]);
  useEffect(() => { if (isDesktop) window.littlemissDesktop.secretsStatus().then(setSecretState); }, []);

  const set = (values) => setForm((current) => ({ ...current, ...values }));
  const text = (key) => ({ value: form[key] ?? '', onChange: (event) => set({ [key]: event.target.value }) });

  const save = async () => {
    setSaving(true);
    const result = await saveSetting(DOCUMENT_SETTINGS_KEY, JSON.stringify(form));
    setSaving(false);
    toast(result.ok ? { title: t('הגדרות המסמכים נשמרו', 'Document settings saved') } : { title: result.message, variant: 'destructive' });
  };

  const uploadLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const ref = await dataLayer.uploadPrivateFile(file);
    await saveSetting(DOCUMENT_LOGO_SETTING, ref);
  };

  const saveSecret = async (name, value, clear) => {
    await window.littlemissDesktop.setSecret(name, value);
    setSecretState(await window.littlemissDesktop.secretsStatus());
    clear('');
    toast({ title: t('נשמר בצורה מאובטחת', 'Saved securely') });
  };

  const sample = {
    type: 'invoice', number: form.numbering_start.invoice, issue_date: new Date().toISOString().slice(0, 10), vat_mode: form.vat_mode, vat_rate: form.vat_rate,
    customer: { name: 'דביר צעצועים בע"מ', business_id: '515351310', address: 'הירדן 37, בני ברק', phone: '036185348' },
    lines: SAMPLE_LINES, ...computeTotals(SAMPLE_LINES, form.vat_mode, form.vat_rate), notes: form.notes.invoice, sign_requested: form.auto_sign,
    snapshot: form,
  };

  return (
    <Section
      className="mb-6" title={t('הגדרות מסמכים', 'Document settings')}
      description={t('פרטי העסק, מע"מ, עיצוב, מספור, חתימה דיגיטלית ושליחה ב-Gmail. שינויים חלים על מסמכים חדשים בלבד.', 'Business details, VAT, layout, numbering, digital signature and Gmail. Changes apply to new documents only.')}
      actions={<Button onClick={save} disabled={saving}>{saving ? t('שומרת...', 'Saving...') : t('שמירת הגדרות מסמכים', 'Save document settings')}</Button>}
    >
      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('שם העסק (מוצג במסמך)', 'Business name (shown on documents)')}><Input {...text('business_name')} /></Field>
            <Field label={t('שם בעל העסק', 'Owner name')}><Input {...text('owner_name')} /></Field>
            <Field label={t('ע.פ / ח.פ', 'Tax ID')}><Input dir="ltr" {...text('tax_id')} /></Field>
            <Field label={t('טלפון', 'Phone')}><Input dir="ltr" {...text('phone')} /></Field>
            <Field label={t('אימייל', 'E-mail')}><Input dir="ltr" {...text('email')} /></Field>
            <Field label={t('כתובת', 'Address')}><Input {...text('address')} /></Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('מע"מ', 'VAT')} className="sm:col-span-2">
              <Select value={form.vat_mode} onValueChange={(vat_mode) => set({ vat_mode })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{VAT_MODES.map((mode) => <SelectItem key={mode} value={mode}>{t(...VAT_LABELS[mode])}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label={t('אחוז מע"מ', 'VAT rate %')}><Input type="number" min="0" step="0.5" dir="ltr" disabled={form.vat_mode === 'none'} value={form.vat_rate} onChange={(e) => set({ vat_rate: e.target.value })} /></Field>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">{t('לוגו ועיצוב', 'Logo and layout')}</h3>
            <div className="flex flex-wrap items-center gap-3">
              {logo && <img src={logo} alt="" className="h-14 rounded border bg-white object-contain p-1" />}
              <Button asChild variant="outline"><label className="cursor-pointer">{t('העלאת לוגו', 'Upload logo')}<input type="file" accept="image/*" className="hidden" onChange={uploadLogo} /></label></Button>
              {logoRef && <Button variant="ghost" onClick={() => saveSetting(DOCUMENT_LOGO_SETTING, '')}>{t('חזרה ללוגו ברירת מחדל', 'Use default logo')}</Button>}
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.show_logo} onCheckedChange={(v) => set({ show_logo: v === true })} />{t('הצגת לוגו', 'Show logo')}</label>
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label={t('מיקום הלוגו', 'Logo position')}>
                <Select value={form.logo_position} onValueChange={(logo_position) => set({ logo_position })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="end">{t('ימין', 'Right')}</SelectItem>
                    <SelectItem value="center">{t('מרכז', 'Center')}</SelectItem>
                    <SelectItem value="start">{t('שמאל', 'Left')}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t('גובה לוגו (px)', 'Logo height (px)')}><Input type="number" min="30" max="180" dir="ltr" value={form.logo_height} onChange={(e) => set({ logo_height: e.target.value })} /></Field>
              <Field label={t('צבע ראשי', 'Accent color')}><Input type="color" value={form.accent_color} onChange={(e) => set({ accent_color: e.target.value })} className="h-10 p-1" /></Field>
              <Field label={t('גודל גופן', 'Font size')}>
                <Select value={form.font_size} onValueChange={(font_size) => set({ font_size })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="small">{t('קטן', 'Small')}</SelectItem>
                    <SelectItem value="normal">{t('רגיל', 'Normal')}</SelectItem>
                    <SelectItem value="large">{t('גדול', 'Large')}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t('סגנון טבלה', 'Table style')}>
                <Select value={form.table_style} onValueChange={(table_style) => set({ table_style })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="striped">{t('שורות מפוספסות', 'Striped rows')}</SelectItem>
                    <SelectItem value="lines">{t('קווים', 'Lines')}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <label className="flex items-center gap-2"><Checkbox checked={form.show_computerized_stamp} onCheckedChange={(v) => set({ show_computerized_stamp: v === true })} />{t('חותמת "מסמך ממוחשב"', '"Computerized document" stamp')}</label>
              <label className="flex items-center gap-2"><Checkbox checked={form.show_original_label} onCheckedChange={(v) => set({ show_original_label: v === true })} />{t('סימון "מקור"', '"Original" label')}</label>
              <label className="flex items-center gap-2"><Checkbox checked={form.show_signature_line} onCheckedChange={(v) => set({ show_signature_line: v === true })} />{t('שורת חתימה', 'Signature line')}</label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('טקסט בכותרת', 'Header text')}><Textarea rows={2} {...text('header_text')} /></Field>
              <Field label={t('טקסט בתחתית', 'Footer text')}><Textarea rows={2} {...text('footer_text')} /></Field>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">{t('הערות ומספור', 'Notes and numbering')}</h3>
            <div className="grid gap-4 sm:grid-cols-3">
              {Object.keys(DOCUMENT_TYPES).map((type) => (
                <div key={type} className="space-y-2">
                  <Field label={t(`הערות ל${DOCUMENT_TYPES[type].he}`, `${DOCUMENT_TYPES[type].en} notes`)}>
                    <Textarea rows={3} value={form.notes[type]} onChange={(e) => set({ notes: { ...form.notes, [type]: e.target.value } })} />
                  </Field>
                  <Field label={t('מספר התחלה', 'Starting number')}>
                    <Input type="number" min="1" dir="ltr" value={form.numbering_start[type]} onChange={(e) => set({ numbering_start: { ...form.numbering_start, [type]: e.target.value } })} />
                  </Field>
                </div>
              ))}
            </div>
          </div>

          {isDesktop ? (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t('חתימה דיגיטלית ושליחה', 'Digital signature and e-mail')}</h3>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <label className="flex items-center gap-2"><Checkbox checked={form.auto_sign} onCheckedChange={(v) => set({ auto_sign: v === true })} />{t('חתימה דיגיטלית כברירת מחדל', 'Sign digitally by default')}</label>
                <label className="flex items-center gap-2"><Checkbox checked={form.auto_email} onCheckedChange={(v) => set({ auto_email: v === true })} />{t('שליחה במייל כברירת מחדל', 'Send by e-mail by default')}</label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('DocuSign - Integration Key', 'DocuSign Integration Key')}><Input dir="ltr" {...text('docusign_integration_key')} /></Field>
                <Field label={t('DocuSign - API User ID', 'DocuSign API User ID')}><Input dir="ltr" {...text('docusign_user_id')} /></Field>
                <Field label={t('DocuSign - API Account ID', 'DocuSign API Account ID')}><Input dir="ltr" {...text('docusign_account_id')} /></Field>
                <Field label={t('סביבת DocuSign', 'DocuSign environment')}>
                  <select className="h-9 w-full rounded-md border bg-transparent px-2 text-sm" value={form.docusign_environment} onChange={(e) => set({ docusign_environment: e.target.value })}>
                    <option value="demo">Demo</option>
                    <option value="production">Production</option>
                  </select>
                </Field>
                <Field label={t('מפתח פרטי RSA של DocuSign (PEM)', 'DocuSign RSA private key (PEM)')} hint={secretState.docusign_private_key ? t('מפתח שמור. הדבקת מפתח חדש תחליף אותו.', 'A key is saved. Pasting a new one replaces it.') : undefined}>
                  <div className="flex gap-2">
                    <Textarea rows={3} dir="ltr" placeholder="-----BEGIN RSA PRIVATE KEY-----" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
                    <Button type="button" variant="outline" disabled={!apiKey} onClick={() => saveSecret('docusign_private_key', apiKey.replace(/\r/g, ''), setApiKey)}>{t('שמירה', 'Save')}</Button>
                  </div>
                </Field>
                <Field label={t('כתובת Gmail לשליחה', 'Sending Gmail address')}><Input type="email" dir="ltr" {...text('gmail_address')} /></Field>
                <Field label={t('סיסמת אפליקציה של Gmail', 'Gmail app password')} hint={secretState.gmail_app_password ? t('סיסמה שמורה. הזנת ערך חדש תחליף אותה.', 'A password is saved. Entering a new one replaces it.') : t('נוצרת בהגדרות חשבון Google > אבטחה > סיסמאות אפליקציה.', 'Created in Google Account > Security > App passwords.')}>
                  <div className="flex gap-2">
                    <Input type="password" dir="ltr" value={gmailPassword} onChange={(e) => setGmailPassword(e.target.value)} />
                    <Button type="button" variant="outline" disabled={!gmailPassword} onClick={() => saveSecret('gmail_app_password', gmailPassword, setGmailPassword)}>{t('שמירה', 'Save')}</Button>
                  </div>
                </Field>
                <Field label={t('נושא המייל', 'E-mail subject')} hint="{type} {number} {business} {customer} {total}"><Input {...text('email_subject')} /></Field>
                <Field label={t('גוף המייל', 'E-mail body')}><Textarea rows={3} {...text('email_body')} /></Field>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('חתימה דיגיטלית ושליחת מייל זמינות באפליקציית שולחן העבודה.', 'Digital signature and e-mail are available in the desktop app.')}</p>
          )}
        </div>

        <div className="xl:sticky xl:top-4 xl:self-start">
          <p className="mb-2 text-sm font-medium">{t('תצוגה מקדימה', 'Preview')}</p>
          <iframe title="preview" sandbox="" srcDoc={renderDocumentHtml(sample, { logoDataUrl: logo })} className="h-[560px] w-full rounded-lg border bg-white" />
        </div>
      </div>
    </Section>
  );
}
