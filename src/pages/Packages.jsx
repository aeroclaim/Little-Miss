import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CircleX, FileSpreadsheet, Package, Pencil, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { dataLayer } from '@/data/dataLayer';
import { useAppData, QUERY_KEY } from '@/hooks/useAppData';
import { useLang } from '@/lib/lang';
import { buildDistributionHistory, generatePackageContents, packageBreakdown, packageBreakdownGroups, packageHasDeliveryHistory, townAssignments, validatePackageContents } from '@/lib/logic/packages';
import { createPackageWorkbook } from '@/lib/logic/packageSpreadsheet';
import { itemsToMap } from '@/lib/logic/items';
import { isDistributionPaused } from '@/lib/logic/productAvailability';
import { todayISO } from '@/lib/logic/format';
import PageHeader from '@/components/shared/PageHeader';
import Section from '@/components/shared/Section';
import LoadingBlock from '@/components/shared/LoadingBlock';
import EmptyState from '@/components/shared/EmptyState';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import PackageBatchForm from '@/components/packages/PackageBatchForm';
import PackageContentsDialog from '@/components/packages/PackageContentsDialog';

const DEFAULT_RECIPES = [
  { group: 'assigned', number_count: '10', copies_each: '10' },
  { group: 'outside', number_count: '30', copies_each: '1' },
];

function downloadPackageSpreadsheet(packages, t) {
  const workbook = createPackageWorkbook(packages, {
    packageNumber: t('מספר חבילה', 'Package number'),
    town: t('עיר', 'Town'),
    serialNumbers: t('מספרי פריטים', 'Item numbers'),
    copiesEach: t('כמות לכל מספר', 'Copies each'),
    totalUnits: t('סה״כ פריטים', 'Total items'),
  });
  const url = URL.createObjectURL(new Blob([workbook], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `littlemiss-packages-${todayISO()}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}

function PackageQuantityGroups({ items, compact = false, showSerials = true, showCopies = true }) {
  const groups = packageBreakdownGroups(items);
  if (!groups.length || (!showSerials && !showCopies)) return <span>—</span>;
  return (
    <div className={compact ? 'package-quantity-groups package-quantity-groups-compact' : 'package-quantity-groups'}>
      {groups.map(({ quantity, serials }) => (
        <div key={quantity} className="package-quantity-group" dir="ltr">
          {showSerials && <span className="package-quantity-serials">{serials.join(', ')}</span>}
          {showCopies && <strong className="package-quantity-copies">*{quantity}</strong>}
        </div>
      ))}
    </div>
  );
}

const DEFAULT_STICKER_FIELDS = {
  packageNumber: true,
  town: true,
  storeName: false,
  totalUnits: true,
  itemNumbers: true,
  copiesEach: true,
};

function printablePackages(packages, mode, batch, t, printOutput = false, stickerFields = DEFAULT_STICKER_FIELDS, storesById = new Map()) {
  const rows = Math.max(1, Number(batch?.label_rows) || 8);
  const columns = Math.max(1, Number(batch?.label_columns) || 3);
  const perSheet = rows * columns;
  const pages = [];
  for (let index = 0; index < packages.length; index += perSheet) pages.push(packages.slice(index, index + perSheet));

  return (
    <div
      {...(printOutput ? { 'data-package-print-output': '' } : {})}
      className={`package-print-root ${printOutput ? 'package-print-output' : 'package-print-preview'}`}
    >
      {mode === 'list' ? (
        <div className="package-list-print">
          <h1 className="mb-5 text-2xl font-bold">{t('רשימת חבילות', 'Package list')}</h1>
          <div className="package-list-cards">
            {packages.map((pkg) => (
              <article key={pkg.id} className="package-list-card">
                <header className="package-list-card-header">
                  <h2>{t('חבילה', 'Package')} #{pkg.package_number}</h2>
                  <span>{pkg.town}</span>
                  <b>{t('סה״כ יחידות', 'Total units')}: {pkg.total_units}</b>
                </header>
                <PackageQuantityGroups items={pkg.items} t={t} />
              </article>
            ))}
          </div>
        </div>
      ) : (
        <div>
          {pages.map((page, pageIndex) => (
            <div
              key={pageIndex}
              data-package-sheet
              className="package-label-sheet"
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
            >
              {page.map((pkg) => (
                <article key={pkg.id} className="package-label">
                  {stickerFields.packageNumber && <p className="package-label-number">{t('חבילה', 'Package')} #{pkg.package_number}</p>}
                  {stickerFields.town && <p className="package-label-town">{pkg.town}</p>}
                  {stickerFields.storeName && storesById.get(pkg.designated_store_id)?.name && <p className="package-label-store">{t('לחנות:', 'For store:')} {storesById.get(pkg.designated_store_id).name}</p>}
                  {stickerFields.totalUnits && <p><b>{t('סה״כ', 'Total')}:</b> {pkg.total_units}</p>}
                  {(stickerFields.itemNumbers || stickerFields.copiesEach) && (
                    <PackageQuantityGroups
                      items={pkg.items}
                      compact
                      showSerials={stickerFields.itemNumbers}
                      showCopies={stickerFields.copiesEach}
                    />
                  )}
                </article>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Packages() {
  const { t } = useLang();
  const { data, model } = useAppData();
  const queryClient = useQueryClient();
  const [activeBatchId, setActiveBatchId] = useState('');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [generationMode, setGenerationMode] = useState('recipe');
  const [recipes, setRecipes] = useState(DEFAULT_RECIPES);
  const [autoTargetUnits, setAutoTargetUnits] = useState('100');
  const [autoMaxPerItem, setAutoMaxPerItem] = useState('');
  const [localPercent, setLocalPercent] = useState(50);
  const [selectedIds, setSelectedIds] = useState([]);
  const [labelRows, setLabelRows] = useState('8');
  const [labelColumns, setLabelColumns] = useState('3');
  const [stickerFields, setStickerFields] = useState(DEFAULT_STICKER_FIELDS);
  const [printMode, setPrintMode] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBatchTarget, setDeleteBatchTarget] = useState(null);
  const [deleteSelectionOpen, setDeleteSelectionOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingPackage, setEditingPackage] = useState(null);

  const batches = [...(data.packageBatches || [])].sort((a, b) =>
    String(b.batch_date || '').localeCompare(String(a.batch_date || '')) ||
    String(b.created_date || '').localeCompare(String(a.created_date || ''))
  );
  const packages = data.packages || [];
  const storesById = new Map((data.stores || []).map((store) => [store.id, store]));
  const activeBatch = useMemo(
    () => activeBatchId ? batches.find((batch) => batch.id === activeBatchId) || null : batches[0] || null,
    [batches, activeBatchId]
  );
  const batchPackages = useMemo(
    () => packages.filter((pkg) => pkg.batch_id === activeBatch?.id).sort((a, b) => a.package_number - b.package_number),
    [packages, activeBatch?.id]
  );
  const selectablePackages = useMemo(() => batchPackages.filter((pkg) => pkg.status !== 'cancelled'), [batchPackages]);
  const selectedBuildPackages = useMemo(
    () => selectablePackages.filter((pkg) => selectedIds.includes(pkg.id) && ['draft', 'ready'].includes(pkg.status)),
    [selectablePackages, selectedIds]
  );
  const selectedExportPackages = useMemo(
    () => selectablePackages.filter((pkg) => selectedIds.includes(pkg.id) && ['ready', 'delivered'].includes(pkg.status)),
    [selectablePackages, selectedIds]
  );

  useEffect(() => {
    if (!activeBatchId && activeBatch) setActiveBatchId(activeBatch.id);
    if (activeBatch) {
      setLabelRows(String(activeBatch.label_rows || 8));
      setLabelColumns(String(activeBatch.label_columns || 3));
    }
  }, [activeBatch, activeBatchId]);

  useEffect(() => {
    setSelectedIds((current) => current.filter((id) => selectablePackages.some((pkg) => pkg.id === id)));
  }, [selectablePackages]);

  if (!model) return <LoadingBlock />;

  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  const togglePackage = (id) => setSelectedIds((current) => current.includes(id) ? current.filter((selected) => selected !== id) : [...current, id]);
  const toggleStickerField = (field) => setStickerFields((current) => ({ ...current, [field]: !current[field] }));

  const createBatch = async (townCounts) => {
    setSaving(true);
    setError('');
    try {
      const savedTownNames = new Set((data.towns || []).map((town) => String(town.name || '').trim().toLocaleLowerCase()));
      for (const { town } of townCounts) {
        const townName = String(town || '').trim();
        const townKey = townName.toLocaleLowerCase();
        if (townName && !savedTownNames.has(townKey)) {
          await dataLayer.create('towns', { name: townName, assigned_serials: [], notes: '' });
          savedTownNames.add(townKey);
        }
      }
      const batch = await dataLayer.create('packageBatches', {
        batch_date: todayISO(),
        town_counts: townCounts,
        label_rows: 8,
        label_columns: 3,
      });
      const firstNumber = packages.reduce((maximum, pkg) => Math.max(maximum, Number(pkg.package_number) || 0), 0) + 1;
      const newPackages = townCounts.flatMap(({ town, count, designated_store_id }, townIndex) =>
        Array.from({ length: count }, (_, packageIndex) => ({
          batch_id: batch.id,
          package_number: firstNumber + townCounts.slice(0, townIndex).reduce((sum, item) => sum + item.count, 0) + packageIndex,
          town,
          designated_store_id: designated_store_id || undefined,
          items: [],
          total_units: 0,
          status: 'draft',
        }))
      );
      await dataLayer.bulkCreate('packages', newPackages);
      setActiveBatchId(batch.id);
      setCreating(false);
      await refresh();
    } catch (createError) {
      setError(createError.message || t('יצירת החבילות נכשלה.', 'Could not create the package batch.'));
    } finally {
      setSaving(false);
    }
  };

  const generate = async () => {
    const targets = selectedBuildPackages;
    if (!targets.length) return;
    setSaving(true);
    setError('');
    try {
      const validRecipes = generationMode === 'recipe'
        ? recipes
          .map((recipe) => ({ ...recipe, number_count: Math.floor(Number(recipe.number_count)), copies_each: Math.floor(Number(recipe.copies_each)) }))
          .filter((recipe) => recipe.number_count > 0 && recipe.copies_each > 0)
        : [];
      if (generationMode === 'recipe' && !validRecipes.length) throw new Error(t('הוסיפו לפחות שורת הרכב אחת עם מספרים וכמויות.', 'Add at least one recipe line with a number count and copies.'));
      const withAssignments = targets.map((pkg) => {
        return {
          ...pkg,
          assigned_serials: townAssignments(pkg.town, Object.values(model.townByName)),
        };
      });
      const generated = generatePackageContents({
        packages: withAssignments,
        recipes: validRecipes,
        catalog: model.catalog,
        stock: model.stock,
        existingPackages: packages,
        history: buildDistributionHistory(data.deliveries || [], data.stores || []),
        mode: generationMode,
        targetUnits: Number(autoTargetUnits),
        localPercent,
        maxPerItem: autoMaxPerItem === '' ? null : Number(autoMaxPerItem),
      });
      for (const pkg of generated) {
        await dataLayer.update('packages', pkg.id, {
          items: pkg.items,
          total_units: pkg.total_units,
          status: pkg.status,
        });
      }
      await refresh();
    } catch (generationError) {
      setError(generationError.message || t('יצירת תכולת החבילות נכשלה.', 'Could not generate package contents.'));
    } finally {
      setSaving(false);
    }
  };

  const savePackageContents = async (pkg, items, allowStockOverride) => {
    setSaving(true);
    setError('');
    try {
      if (!['draft', 'ready'].includes(pkg.status)) throw new Error('Only draft and ready packages can be edited');
      validatePackageContents({ pkg, items, stock: model.stock, catalog: model.catalog, allowStockOverride });
      const previousQuantities = itemsToMap(pkg.items);
      const pausedAdditions = items.filter((item) =>
        item.quantity > (previousQuantities[item.serial_number] || 0) &&
        isDistributionPaused(model.entryBySerial[item.serial_number]?.product)
      );
      if (pausedAdditions.length && !window.confirm(t(
        `המספרים ${pausedAdditions.map((item) => item.serial_number).join(', ')} הושהו להפצה. להוסיף אותם לחבילה בכל זאת?`,
        `Items ${pausedAdditions.map((item) => item.serial_number).join(', ')} are paused for distribution. Add them to this package anyway?`
      ))) return;
      const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
      await dataLayer.update('packages', pkg.id, {
        items,
        total_units: totalUnits,
        status: totalUnits ? 'ready' : 'draft',
      });
      setEditingPackage(null);
      await refresh();
    } catch (editError) {
      setError(editError.message || t('שמירת תכולת החבילה נכשלה.', 'Could not save package contents.'));
    } finally {
      setSaving(false);
    }
  };

  const cancelPackage = async (pkg) => {
    if (!window.confirm(t(`לבטל את חבילה ${pkg.package_number}? המלאי השמור ישתחרר.`, `Cancel package ${pkg.package_number}? Its reserved stock will be released.`))) return;
    try {
      await dataLayer.update('packages', pkg.id, { status: 'cancelled' });
      await refresh();
    } catch (cancelError) {
      setError(cancelError.message || t('ביטול החבילה נכשל.', 'Could not cancel the package.'));
    }
  };

  const deletePackage = async () => {
    if (!deleteTarget) return;
    await deletePackages([deleteTarget]);
  };

  const deletePackages = async (targetPackages, batch = null) => {
    const protectedPackages = targetPackages.filter((pkg) => packageHasDeliveryHistory(pkg, data.deliveries || []));
    if (protectedPackages.length) {
      setError(t(
        `יש למחוק קודם את רשומות האספקה של החבילות ${protectedPackages.map((pkg) => `#${pkg.package_number}`).join(', ')}.`,
        `Remove the current delivery records for packages ${protectedPackages.map((pkg) => `#${pkg.package_number}`).join(', ')} before deleting them.`
      ));
      return false;
    }
    setDeleting(true);
    setError('');
    try {
      for (const pkg of targetPackages) await dataLayer.remove('packages', pkg.id);
      if (batch) await dataLayer.remove('packageBatches', batch.id);
      const removedIds = new Set(targetPackages.map((pkg) => pkg.id));
      setSelectedIds((current) => current.filter((id) => !removedIds.has(id)));
      setDeleteTarget(null);
      setDeleteBatchTarget(null);
      setDeleteSelectionOpen(false);
      await refresh();
      return true;
    } catch (deleteError) {
      setError(deleteError.message || t('מחיקת החבילות נכשלה.', 'Could not delete the packages.'));
      await refresh();
      return false;
    } finally {
      setDeleting(false);
    }
  };

  const deletableSelectedPackages = batchPackages.filter((pkg) =>
    selectedIds.includes(pkg.id) && !packageHasDeliveryHistory(pkg, data.deliveries || [])
  );
  const deleteSelectedPackages = () => deletePackages(deletableSelectedPackages);

  const deleteBatch = () => {
    if (!deleteBatchTarget) return;
    deletePackages(
      packages.filter((pkg) => pkg.batch_id === deleteBatchTarget.id),
      deleteBatchTarget
    );
  };

  const updateLabels = async (key, value) => {
    const normalized = String(Math.max(1, Math.min(20, Math.floor(Number(value) || 1))));
    if (key === 'label_rows') setLabelRows(normalized);
    else setLabelColumns(normalized);
    try {
      await dataLayer.update('packageBatches', activeBatch.id, { [key]: Number(normalized) });
      await refresh();
    } catch (updateError) {
      setError(updateError.message || t('שמירת פריסת המדבקות נכשלה.', 'Could not save the label layout.'));
    }
  };

  const changeRecipe = (index, key, value) => setRecipes((current) => current.map((recipe, i) => i === index ? { ...recipe, [key]: value } : recipe));

  return (
    <>
      <PageHeader
        title={t('אריזת חבילות', 'Package builder')}
        subtitle={t('תכנון חבילות לפי עיר, שמירת מלאי והכנת רשימות ומדבקות.', 'Plan packages by town, reserve stock, and prepare lists and labels.')}
        actions={<Button onClick={() => setCreating(true)} disabled={!model.towns.length}><Plus className="h-4 w-4" />{t('תכנון הפצה חדשה', 'Plan new batch')}</Button>}
      />
      {error && <div role="alert" className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
      {!batches.length ? (
        <EmptyState icon={Package} title={t('אין חבילות עדיין', 'No package batches yet')} text={t('תכננו כמות חבילות לכל עיר כדי להתחיל.', 'Plan how many packages to prepare for each town to get started.')} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
          <Section title={t('הפצות מתוכננות', 'Planned batches')} bodyClassName="space-y-2">
            {batches.map((batch) => {
              const count = packages.filter((pkg) => pkg.batch_id === batch.id).length;
              return (
                <div key={batch.id} className={`flex items-center gap-2 rounded-lg border p-2 ${activeBatch?.id === batch.id ? 'border-brand ring-1 ring-brand' : ''}`}>
                  <button type="button" onClick={() => setActiveBatchId(batch.id)} className="min-w-0 flex-1 p-1 text-start hover:bg-muted/50">
                    <span className="block font-medium">{batch.batch_date}</span>
                    <span className="text-xs text-muted-foreground">{count} {t('חבילות', 'packages')}</span>
                  </button>
                  <Button type="button" variant="ghost" size="icon" title={t('מחיקת כל האצווה', 'Delete entire batch')} aria-label={t('מחיקת כל האצווה', 'Delete entire batch')} onClick={() => setDeleteBatchTarget(batch)}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              );
            })}
          </Section>
          {activeBatch && (
            <div className="space-y-5">
              <Section title={t('הגדרת תכולה', 'Package recipe')} description={t('מספרים שונים לכל חבילה; הכמות היא מספר עותקים מכל מספר.', 'Distinct numbers per package; copies is the amount of each number.')} bodyClassName="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant={generationMode === 'recipe' ? 'default' : 'outline'} onClick={() => setGenerationMode('recipe')}>
                    {t('הרכב ידני', 'Recipe')}
                  </Button>
                  <Button type="button" variant={generationMode === 'auto' ? 'default' : 'outline'} onClick={() => setGenerationMode('auto')}>
                    {t('מילוי אוטומטי לפי מלאי', 'Auto-fill by stock')}
                  </Button>
                </div>
                {generationMode === 'auto' ? (
                  <div className="space-y-5 rounded-lg border p-4">
                    <label className="block max-w-xs space-y-1.5 text-sm font-medium">
                      <span>{t('יעד יחידות לכל חבילה', 'Target units per package')}</span>
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        dir="ltr"
                        value={autoTargetUnits}
                        onChange={(event) => setAutoTargetUnits(event.target.value === '' ? '' : String(Math.max(0, Math.floor(Number(event.target.value) || 0))))}
                        onBlur={() => setAutoTargetUnits(String(Math.max(1, Math.floor(Number(autoTargetUnits) || 1))))}
                      />
                    </label>
                    <label className="block max-w-xs space-y-1.5 text-sm font-medium">
                      <span>{t('מקסימום עותקים מאותו מספר (ריק = ללא הגבלה)', 'Max copies of one item (blank = no limit)')}</span>
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        dir="ltr"
                        value={autoMaxPerItem}
                        onChange={(event) => setAutoMaxPerItem(event.target.value === '' ? '' : String(Math.max(1, Math.floor(Number(event.target.value) || 1))))}
                      />
                    </label>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3 text-sm font-medium">
                        <span>{t(`מקומיים ${localPercent}%`, `Local ${localPercent}%`)}</span>
                        <span>{t(`זרים ${100 - localPercent}%`, `Foreign ${100 - localPercent}%`)}</span>
                      </div>
                      <Slider
                        min={0}
                        max={100}
                        step={5}
                        value={[localPercent]}
                        onValueChange={([value]) => setLocalPercent(value)}
                        aria-label={t('אחוז פריטים מקומיים', 'Local item percentage')}
                      />
                      <p className="text-xs text-muted-foreground">
                        {t('היחס מחושב לפי יחידות לכל האצווה. המערכת מתכננת את כל החבילות יחד, מפזרת מלאי חסר ביניהן ומעדיפה מספרים שהגיעו פחות לעיר או לחנות המיועדת; פריטים שהושהו אינם נכללים.', 'The ratio is by units across the whole batch. All packages are planned together, scarce stock is shared evenly, and items delivered less to the town or designated store are preferred; paused items are excluded.')}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                  {recipes.map((recipe, index) => (
                    <div key={index} className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(145px,0.8fr)_minmax(145px,0.8fr)_auto]">
                      <label className="space-y-1.5 text-sm font-medium">
                        <span>{t('סוג המספרים', 'Number group')}</span>
                        <Select value={recipe.group} onValueChange={(value) => changeRecipe(index, 'group', value)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="assigned">{t('מספרים של העיר', 'Town-assigned numbers')}</SelectItem>
                            <SelectItem value="outside">{t('מספרים מחוץ לעיר', 'Out-of-town numbers')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </label>
                      <label className="space-y-1.5 text-sm font-medium">
                        <span>{t('מספר וריאציות שונות', 'Different variations')}</span>
                        <Input
                          type="number"
                          min="1"
                          step="1"
                          dir="ltr"
                          value={recipe.number_count}
                          onChange={(event) => changeRecipe(index, 'number_count', event.target.value === '' ? '' : String(Math.max(0, Math.floor(Number(event.target.value) || 0))))}
                          onBlur={(event) => changeRecipe(index, 'number_count', String(Math.max(1, Math.floor(Number(event.target.value) || 1))))}
                          aria-label={t('מספר וריאציות שונות', 'Number of distinct variations')}
                        />
                      </label>
                      <label className="space-y-1.5 text-sm font-medium">
                        <span>{t('עותקים לכל וריאציה', 'Copies per variation')}</span>
                        <Input
                          type="number"
                          min="1"
                          step="1"
                          dir="ltr"
                          value={recipe.copies_each}
                          onChange={(event) => changeRecipe(index, 'copies_each', event.target.value === '' ? '' : String(Math.max(0, Math.floor(Number(event.target.value) || 0))))}
                          onBlur={(event) => changeRecipe(index, 'copies_each', String(Math.max(1, Math.floor(Number(event.target.value) || 1))))}
                          aria-label={t('עותקים לכל וריאציה', 'Copies per variation')}
                        />
                      </label>
                      <Button type="button" variant="outline" onClick={() => setRecipes((current) => current.filter((_, i) => i !== index))}>{t('הסרה', 'Remove')}</Button>
                    </div>
                  ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {generationMode === 'recipe' && (
                    <Button type="button" variant="outline" onClick={() => setRecipes((current) => [...current, { group: 'assigned', number_count: '1', copies_each: '1' }])}>
                      <Plus className="h-4 w-4" />{t('שורת הרכב', 'Add recipe line')}
                    </Button>
                  )}
                  <Button type="button" disabled={saving || !selectedBuildPackages.length} onClick={generate}>
                    <RefreshCw className="h-4 w-4" />{saving ? t('מכין...', 'Preparing...') : t(`יצירת תכולה ל-${selectedBuildPackages.length} חבילות`, `Generate ${selectedBuildPackages.length} packages`)}
                  </Button>
                </div>
                {generationMode === 'recipe' && <p className="text-xs text-muted-foreground">{t('כל החבילות מחושבות יחד ובסבבים, כך שמספרים ומלאי מתחלקים ביניהן לפני שחבילה אחת מתמלאת. מספרים שהגיעו פחות לעיר או לחנות המיועדת מקבלים עדיפות, ומלאי גבוה עוזר כשנתוני ההיסטוריה דומים. פריטים שהושהו אינם נכללים.', 'All selected packages are calculated together in rounds, so stock and item numbers are shared before any one package is filled. Items delivered less to the town or designated store are prioritized, with higher stock breaking ties. Paused items are excluded.')}</p>}
              </Section>

              <Section title={t('חבילות', 'Packages')} bodyClassName="space-y-4">
                <div className="flex flex-wrap items-end gap-3">
                  <Button type="button" variant="outline" onClick={() => setSelectedIds(selectablePackages.length > 0 && selectablePackages.every((pkg) => selectedIds.includes(pkg.id)) ? [] : selectablePackages.map((pkg) => pkg.id))}>
                    {selectablePackages.length > 0 && selectablePackages.every((pkg) => selectedIds.includes(pkg.id)) ? t('ביטול בחירה', 'Clear selection') : t('בחירת כל החבילות', 'Select all packages')}
                  </Button>
                  <Button type="button" variant="destructive" disabled={!deletableSelectedPackages.length} onClick={() => setDeleteSelectionOpen(true)}>
                    <Trash2 className="h-4 w-4" />{t(`מחיקת ${deletableSelectedPackages.length} חבילות נבחרות`, `Delete ${deletableSelectedPackages.length} selected packages`)}
                  </Button>
                </div>
                {!batchPackages.length ? (
                  <EmptyState icon={Package} title={t('אין חבילות באצווה זו', 'No packages in this batch')} />
                ) : (
                  <div className="space-y-2">
                    {batchPackages.map((pkg) => (
                      <div key={pkg.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
                        {selectablePackages.some((item) => item.id === pkg.id) && <Checkbox checked={selectedIds.includes(pkg.id)} onCheckedChange={() => togglePackage(pkg.id)} aria-label={t(`בחירת חבילה ${pkg.package_number}`, `Select package ${pkg.package_number}`)} />}
                        <div className="min-w-32 font-semibold">
                          <span className="block">{t('חבילה', 'Package')} #{pkg.package_number}</span>
                          <span className="block text-sm text-brand">{t('עיר', 'Town')}: {pkg.town || t('לא צוינה עיר', 'Town not set')}</span>
                          {pkg.designated_store_id && pkg.status !== 'delivered' && (
                            <span className="mt-1 inline-flex rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                              {t('מיועד לחנות:', 'For store:')} {storesById.get(pkg.designated_store_id)?.name || t('חנות לא זמינה', 'Store unavailable')}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 text-sm text-muted-foreground">{pkg.items?.length ? packageBreakdown(pkg.items) : t('טרם הוגדרה תכולה', 'Contents not generated')}</div>
                        <span className="text-sm tabular-nums">{pkg.total_units || 0} {t('יח׳', 'units')}</span>
                        <span className="rounded-full bg-muted px-2 py-1 text-xs">{t(pkg.status, pkg.status)}</span>
                        {['draft', 'ready'].includes(pkg.status) && (
                          <>
                            <Button type="button" variant="outline" size="sm" onClick={() => setEditingPackage(pkg)}><Pencil className="h-4 w-4" />{t('עריכת תכולה', 'Edit contents')}</Button>
                            <Button type="button" variant="ghost" size="icon" title={t('ביטול ושחרור מלאי', 'Cancel and release stock')} onClick={() => cancelPackage(pkg)}><CircleX className="h-4 w-4 text-muted-foreground" /></Button>
                          </>
                        )}
                        <Button type="button" variant="ghost" size="icon" title={t('מחיקת חבילה', 'Delete package')} aria-label={t(`מחיקת חבילה ${pkg.package_number}`, `Delete package ${pkg.package_number}`)} onClick={() => setDeleteTarget(pkg)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                      </div>
                    ))}
                  </div>
                )}
              </Section>
              {!!selectedExportPackages.length && (
                <Section title={t(`ייצוא והדפסה (${selectedExportPackages.length})`, `Export and print (${selectedExportPackages.length})`)} description={t('הייצוא כולל רק חבילות מוכנות או שכבר סופקו מתוך הבחירה.', 'Exports include only built or delivered packages from your selection.')} bodyClassName="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={() => downloadPackageSpreadsheet(selectedExportPackages, t)}><FileSpreadsheet className="h-4 w-4" />{t('הורדת Excel', 'Download Excel')}</Button>
                    <Button type="button" variant="outline" onClick={() => setPrintMode('list')}><Printer className="h-4 w-4" />{t('הדפסת רשימה', 'Print list')}</Button>
                    <Button type="button" variant="outline" onClick={() => setPrintMode('labels')}><Printer className="h-4 w-4" />{t('הדפסת מדבקות A4', 'Print A4 labels')}</Button>
                  </div>
                  <div className="flex flex-wrap items-end gap-3 rounded-lg bg-muted/40 p-3">
                    <label className="flex items-center gap-2 text-sm">{t('שורות', 'Rows')}<Input type="number" min="1" max="20" step="1" value={labelRows} onChange={(event) => setLabelRows(event.target.value === '' ? '' : String(Math.max(1, Math.floor(Number(event.target.value) || 1))))} onBlur={() => updateLabels('label_rows', labelRows)} className="w-20" /></label>
                    <label className="flex items-center gap-2 text-sm">{t('עמודות', 'Columns')}<Input type="number" min="1" max="20" step="1" value={labelColumns} onChange={(event) => setLabelColumns(event.target.value === '' ? '' : String(Math.max(1, Math.floor(Number(event.target.value) || 1))))} onBlur={() => updateLabels('label_columns', labelColumns)} className="w-20" /></label>
                    <span className="text-xs text-muted-foreground">{t('הפריסה מחושבת אוטומטית על דף A4.', 'The label cells are calculated to fit an A4 sheet.')}</span>
                  </div>
                </Section>
              )}
            </div>
          )}
        </div>
      )}
      {creating && <PackageBatchForm towns={model.towns} stores={data.stores || []} onClose={() => setCreating(false)} onCreate={createBatch} saving={saving} />}
      {editingPackage && (
        <PackageContentsDialog
          pkg={editingPackage}
          catalog={model.catalog}
          stock={model.stock}
          onClose={() => setEditingPackage(null)}
          onSave={(items) => savePackageContents(editingPackage, items)}
          saving={saving}
        />
      )}
      <Dialog open={!!printMode} onOpenChange={(open) => { if (!open) setPrintMode(null); }}>
        <DialogContent className="max-h-[94vh] max-w-5xl overflow-y-auto">
          <DialogTitle>{printMode === 'labels' ? t('מדבקות חבילות', 'Package stickers') : t('רשימת חבילות', 'Package list')}</DialogTitle>
          {printMode === 'labels' && (
            <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
              {[
                ['packageNumber', t('מספר חבילה', 'Package number')],
                ['town', t('עיר', 'Town')],
                ['storeName', t('שם החנות המומלצת', 'Recommended shop name')],
                ['totalUnits', t('סה״כ יחידות', 'Total units')],
                ['itemNumbers', t('מספרי הפריטים המדויקים', 'Exact item numbers')],
                ['copiesEach', t('כמות לכל מספר (*N)', 'Copies per number (*N)')],
              ].map(([field, label]) => (
                <label key={field} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={stickerFields[field]} onCheckedChange={() => toggleStickerField(field)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}
          <div className="flex justify-end"><Button type="button" onClick={() => window.print()}><Printer className="h-4 w-4" />{t('הדפסה', 'Print')}</Button></div>
          {activeBatch && printablePackages(selectedExportPackages, printMode, { ...activeBatch, label_rows: labelRows, label_columns: labelColumns }, t, false, stickerFields, storesById)}
        </DialogContent>
      </Dialog>
      {printMode && activeBatch && createPortal(
        printablePackages(selectedExportPackages, printMode, { ...activeBatch, label_rows: labelRows, label_columns: labelColumns }, t, true, stickerFields, storesById),
        document.body
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={t(`למחוק את חבילה ${deleteTarget.package_number}?`, `Delete package ${deleteTarget.package_number}?`)}
          text={t(
            'החבילה תפורק ותוסר מהתכנון. אם רשומת האספקה כבר נמחקה, המלאי יישאר זמין במחסן. חבילות שמקושרות כרגע לאספקה יש למחוק מהאספקה תחילה.',
            'This dismantles and removes the package from the plan. If its delivery record was already deleted, its contents remain available in warehouse stock. Remove any currently linked delivery first.'
          )}
          confirmLabel={t('מחיקת חבילה', 'Delete package')}
          busy={deleting}
          onConfirm={deletePackage}
          onClose={() => setDeleteTarget(null)}
        />
      )}
      {deleteSelectionOpen && (
        <ConfirmDialog
          title={t(`למחוק ${deletableSelectedPackages.length} חבילות נבחרות?`, `Delete ${deletableSelectedPackages.length} selected packages?`)}
          text={t(
            'החבילות שנבחרו יפורקו והמלאי שלהן יהיה זמין במחסן, כל עוד רשומות האספקה שלהן כבר נמחקו. חבילות עם אספקה קיימת לא יימחקו.',
            'Selected packages will be dismantled and their contents available in warehouse stock if their delivery records have already been removed. Packages with current deliveries will be kept.'
          )}
          confirmLabel={t('מחיקת החבילות', 'Delete packages')}
          busy={deleting}
          onConfirm={deleteSelectedPackages}
          onClose={() => setDeleteSelectionOpen(false)}
        />
      )}
      {deleteBatchTarget && (
        <ConfirmDialog
          title={t(`למחוק את אצוות ${deleteBatchTarget.batch_date}?`, `Delete the batch from ${deleteBatchTarget.batch_date}?`)}
          text={t(
            `כל החבילות באצווה יוסרו והמלאי ששמור בהן ישתחרר. יש למחוק תחילה רשומות אספקה שעדיין מקושרות לחבילות.`,
            'All packages in the batch will be removed and reserved stock released. Remove any current delivery records linked to its packages first.'
          )}
          confirmLabel={t('מחיקת אצווה', 'Delete batch')}
          busy={deleting}
          onConfirm={deleteBatch}
          onClose={() => setDeleteBatchTarget(null)}
        />
      )}
      <style>{`
        .package-print-root { background: white; color: black; }
        .package-print-preview { width: 210mm; min-height: 297mm; margin: auto; box-shadow: 0 1px 8px #0002; }
        .package-list-print { box-sizing: border-box; width: 210mm; min-height: 297mm; padding: 12mm; }
        .package-list-cards { display: grid; gap: 5mm; }
        .package-list-card { break-inside: avoid; page-break-inside: avoid; border: 1px solid #999; border-radius: 2mm; padding: 4mm; }
        .package-list-card-header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2mm 7mm; border-bottom: 1px solid #bbb; padding-bottom: 2mm; }
        .package-list-card-header h2 { margin: 0; font-size: 14pt; }
        .package-list-card-header span { font-weight: 700; }
        .package-list-card-header b { margin-inline-start: auto; }
        .package-quantity-groups { display: grid; gap: 2mm; padding-top: 3mm; }
        .package-quantity-group { display: grid; grid-template-columns: minmax(30mm, auto) 1fr; gap: 2mm 4mm; align-items: start; border: 1px solid #ddd; border-radius: 1mm; padding: 2mm; }
        .package-quantity-serials { overflow-wrap: anywhere; }
        .package-label-sheet { box-sizing: border-box; display: grid; width: 210mm; height: 297mm; padding: 8mm; page-break-after: always; break-after: page; }
        .package-label-sheet:last-child { page-break-after: auto; break-after: auto; }
        .package-label { box-sizing: border-box; overflow: hidden; border: 1px dashed #777; padding: 3mm; font-size: 9pt; }
        .package-label-number { margin: 0 0 1mm; font-weight: 700; font-size: 12pt; }
        .package-label-town { margin: 0 0 1mm; font-weight: 700; font-size: 11pt; }
        .package-quantity-groups-compact { gap: 1mm; padding-top: 1mm; font-size: 7pt; }
        .package-quantity-groups-compact .package-quantity-group { display: block; border: 0; border-top: 1px solid #ddd; border-radius: 0; padding: 1mm 0 0; }
        .package-quantity-groups-compact .package-quantity-serials { display: block; line-height: 1.2; }
        @media print {
          @page { size: A4; margin: 0; }
          body * { visibility: hidden !important; }
          #root { display: none !important; }
          body > [data-package-print-output],
          body > [data-package-print-output] * { visibility: visible !important; }
          body > [data-package-print-output] { display: block !important; position: static !important; width: 210mm !important; margin: 0 !important; overflow: visible !important; background: white !important; color: black !important; box-shadow: none !important; }
          .package-list-print { width: 210mm; min-height: 297mm; }
          .package-label-sheet { width: 210mm; height: 297mm; }
          .package-print-preview { display: none !important; }
        }
      `}</style>
    </>
  );
}
