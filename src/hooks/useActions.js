import { useQueryClient } from '@tanstack/react-query';
import { dataLayer } from '@/data/dataLayer';
import { useAppData, QUERY_KEY } from '@/hooks/useAppData';
import { useLang } from '@/lib/lang';
import { simulate, findViolations, newViolations, filterApprovedSaleStockViolations } from '@/lib/logic/integrity';
import { compareIdentifiers, missingProductSerials, normalizeIdentifier, rangeIdentifiers, UNNUMBERED_NOTEBOOK_ID, validateCollectionDefinition } from '@/lib/logic/serials';
import { computeStock, EXTRA_READY_STOCK_SETTING } from '@/lib/logic/inventory';
import { packagesReopenedByDelivery } from '@/lib/logic/packages.js';
import { notebookUnitPrice } from '@/lib/logic/pricing';
import { migrateUnassignedNotebookHistory } from '@/lib/logic/unassignedNotebookMigration';

// Tables whose records move stock around. Every change is simulated first and rejected if it would
// leave a negative quantity somewhere (warehouse or a store's shelf).
const GUARDED = ['printOrders', 'deliveries', 'returns', 'sales', 'otherProductOrders'];
const STORE_TABLES = ['deliveries', 'sales', 'returns', 'payments', 'preorders'];

export function useActions() {
  const qc = useQueryClient();
  const { data } = useAppData();
  const { t } = useLang();

  const patchCache = (table, op, record) =>
    qc.setQueryData(QUERY_KEY, (d) => (d ? simulate(d, table, op, record) : d));
  const refetchAll = () => qc.invalidateQueries({ queryKey: QUERY_KEY });

  const blocked = (table, op, record, { allowStockOverride = false, allowStoreStockOverride = [] } = {}) => {
    if (!GUARDED.includes(table)) return null;
    let before = data;
    const packageIds = record.package_ids || (record.package_id ? [record.package_id] : []);
    if (table === 'deliveries' && packageIds.length) {
      before = {
        ...data,
        packages: (data.packages || []).map((pkg) => packageIds.includes(pkg.id) ? { ...pkg, status: 'delivered' } : pkg),
      };
    }
    if (table === 'deliveries' && op === 'delete') {
      const delivery = (data.deliveries || []).find((item) => item.id === record.id);
      if (delivery) {
        const reopened = new Map(packagesReopenedByDelivery(delivery, data.packages || []).map((pkg) => [pkg.id, pkg]));
        before = {
          ...data,
          packages: (data.packages || []).map((pkg) => reopened.has(pkg.id) ? reopened.get(pkg.id) : pkg),
        };
      }
    }
    const next = simulate(before, table, op, record);
    let bad = newViolations(findViolations(data), findViolations(next))
      .filter((violation) => {
        if (allowStockOverride && table === 'deliveries' && ['stock', 'other_product_stock'].includes(violation.type)) return false;
        return true;
      });
    if (table === 'sales' && allowStoreStockOverride.length) {
      bad = filterApprovedSaleStockViolations(bad, record.store_id, allowStoreStockOverride);
    }
    return bad.length ? { ok: false, violations: bad } : null;
  };

  async function save(table, values, id, options) {
    const recordValues = table === 'stores' ? { ...values, town: await ensureTown(values.town) } : values;
    const op = id ? 'update' : 'create';
    const problem = blocked(table, op, id ? { ...recordValues, id } : recordValues, options);
    if (problem) return problem;
    const saved = id ? await dataLayer.update(table, id, recordValues) : await dataLayer.create(table, recordValues);
    patchCache(table, op, { ...recordValues, ...saved, id: saved?.id || id });
    return { ok: true, record: saved };
  }

  async function saveSetting(key, value) {
    const existing = (data.settings || []).find((setting) => setting.key === key);
    const values = { key, value: String(value) };
    try {
      const saved = existing?.id
        ? await dataLayer.update('settings', existing.id, values)
        : await dataLayer.create('settings', values);
      await refetchAll();
      return { ok: true, record: saved };
    } catch (error) {
      return { ok: false, message: error.message || t('שמירת ההגדרה נכשלה.', 'Could not save setting.') };
    }
  }

  async function saveReadinessUpdates({ printOrderUpdates = [], otherProductOrderUpdates = [], extraReadyStock = null }) {
    let savedCount = 0;
    try {
      for (const order of printOrderUpdates) {
        await dataLayer.update('printOrders', order.id, { items: order.items });
        savedCount += 1;
      }
      for (const order of otherProductOrderUpdates) {
        await dataLayer.update('otherProductOrders', order.id, { items: order.items });
        savedCount += 1;
      }
      if (extraReadyStock !== null) {
        const existing = (data.settings || []).find((setting) => setting.key === EXTRA_READY_STOCK_SETTING);
        const values = { key: EXTRA_READY_STOCK_SETTING, value: JSON.stringify(extraReadyStock) };
        if (existing?.id) await dataLayer.update('settings', existing.id, values);
        else await dataLayer.create('settings', values);
        savedCount += 1;
      }
      await refetchAll();
      return { ok: true };
    } catch (error) {
      let reloadError = '';
      try {
        await refetchAll();
      } catch (refreshError) {
        reloadError = ` ${t(`טעינה מחדש נכשלה: ${refreshError.message}`, `Reload also failed: ${refreshError.message}`)}`;
      }
      return {
        ok: false,
        message: savedCount
          ? t(
              `חלק מהעדכונים נשמרו לפני השגיאה (${savedCount} רשומות). הנתונים נטענו מחדש. ${error.message}${reloadError}`,
              `Some updates were saved before the error (${savedCount} records). Records were reloaded. ${error.message}${reloadError}`
            )
          : t(`העדכון נכשל: ${error.message}${reloadError}`, `The update failed: ${error.message}${reloadError}`),
      };
    }
  }

  async function migrateUnassignedNotebookProduct(productId) {
    const sourceProduct = (data.otherProducts || []).find((product) => product.id === productId);
    if (!sourceProduct) return { ok: false, message: t('המוצר לא נמצא.', 'The product could not be found.') };
    if (sourceProduct.is_unassigned_notebook) {
      return { ok: false, message: t('המוצר כבר הוגדר כמחברות לא ממוספרות.', 'This product is already set up as unnumbered notebooks.') };
    }

    const configuredProductPrice = Number(sourceProduct.selling_price);
    const fallbackUnitPrice = Number.isFinite(configuredProductPrice) && configuredProductPrice >= 0
      ? configuredProductPrice
      : notebookUnitPrice({ settings: data.settings, products: data.products || [] });
    const history = migrateUnassignedNotebookHistory({
      productId,
      fallbackUnitPrice,
      deliveries: data.deliveries || [],
      returns: data.returns || [],
      sales: data.sales || [],
    });
    let changedCount = 0;
    try {
      const notebookProduct = (data.products || []).find((product) =>
        normalizeIdentifier(product.serial_number) === UNNUMBERED_NOTEBOOK_ID
      );
      const notebookProductValues = {
        serial_number: UNNUMBERED_NOTEBOOK_ID,
        name: 'מחברות לא ממוספרות',
        name_en: 'Unnumbered notebooks',
        distribution_paused: true,
      };
      if (notebookProduct) await dataLayer.update('products', notebookProduct.id, notebookProductValues);
      else await dataLayer.create('products', notebookProductValues);

      for (const { id, values } of history.deliveryUpdates) {
        await dataLayer.update('deliveries', id, values);
        changedCount += 1;
      }
      for (const { id, values } of history.returnUpdates) {
        await dataLayer.update('returns', id, values);
        changedCount += 1;
      }
      for (const { id, values } of history.saleUpdates) {
        await dataLayer.update('sales', id, values);
        changedCount += 1;
      }
      await dataLayer.update('otherProducts', sourceProduct.id, { is_unassigned_notebook: true, is_active: false });
      changedCount += 1;
      await refetchAll();
      return { ok: true, migratedRecords: changedCount };
    } catch (error) {
      let reloadError = '';
      try {
        await refetchAll();
      } catch (refreshError) {
        reloadError = ` ${t(`טעינה מחדש נכשלה: ${refreshError.message}`, `Reload also failed: ${refreshError.message}`)}`;
      }
      return {
        ok: false,
        message: changedCount
          ? t(
              `ההעברה נעצרה לאחר עדכון ${changedCount} רשומות. אפשר לנסות שוב; ההיסטוריה נטענה מחדש. ${error.message}${reloadError}`,
              `Migration stopped after updating ${changedCount} records. You can retry; history was reloaded. ${error.message}${reloadError}`
            )
          : t(`ההעברה נכשלה: ${error.message}${reloadError}`, `Migration failed: ${error.message}${reloadError}`),
      };
    }
  }

  async function remove(table, id) {
    const problem = blocked(table, 'delete', { id });
    if (problem) return problem;
    if (table === 'stores' && STORE_TABLES.some((k) => (data[k] || []).some((r) => r.store_id === id))) {
      return {
        ok: false,
        message: t(
          'לחנות יש היסטוריה (אספקות, תשלומים וכו׳) ולכן אי אפשר למחוק אותה. אפשר לסמן אותה כלא פעילה.',
          'This store has history, so it cannot be deleted. Mark it as inactive instead.'
        ),
      };
    }
    if (table === 'deliveries') {
      const delivery = (data.deliveries || []).find((item) => item.id === id);
      const linkedPackages = packagesReopenedByDelivery(delivery, data.packages || []);
      await dataLayer.remove(table, id);
      try {
        for (const pkg of linkedPackages) {
          const reopened = await dataLayer.update('packages', pkg.id, pkg);
          patchCache('packages', 'update', { ...pkg, ...reopened });
        }
      } catch (error) {
        await refetchAll();
        return {
          ok: false,
          message: t(
            `האספקה נמחקה, אך פתיחת החבילות מחדש נכשלה: ${error.message}. הנתונים נטענו מחדש.`,
            `The delivery was deleted, but reopening its packages failed: ${error.message}. Records have been reloaded.`
          ),
        };
      }
      patchCache(table, 'delete', { id });
      await refetchAll();
      return { ok: true };
    }
    await dataLayer.remove(table, id);
    patchCache(table, 'delete', { id });
    return { ok: true };
  }

  // A collection owns a consecutive identifier range; its product entries are created automatically.
  async function saveCollection(values, id) {
    const problem = validateCollectionDefinition(values, data.collections, id);
    if (problem) {
      const w = problem.with;
      return {
        ok: false,
        message:
          problem.code === 'overlap'
            ? t(`הטווח חופף לאוסף "${w.name}"`, `The range overlaps "${w.name_en || w.name}"`)
            : t('טווח הפריטים אינו תקין', 'Invalid item range'),
      };
    }
    const payload = values.identifier_type === 'letters'
      ? {
          name: values.name,
          name_en: values.name_en,
          notes: values.notes || '',
          tone: values.tone || '',
          identifier_type: 'letters',
          identifier_from: String(values.identifier_from).trim().toUpperCase(),
          identifier_to: String(values.identifier_to).trim().toUpperCase(),
        }
      : {
          name: values.name,
          name_en: values.name_en,
          notes: values.notes || '',
          tone: values.tone || '',
          identifier_type: 'numbers',
          serial_from: Number(values.serial_from),
          serial_to: Number(values.serial_to),
        };
    const saved = id ? await dataLayer.update('collections', id, payload) : await dataLayer.create('collections', payload);
    const merged = { ...payload, ...saved, id: saved?.id || id };
    const missing = missingProductSerials([merged], data.products);
    if (missing.length) await dataLayer.bulkCreate('products', missing.map((serial_number) => ({ serial_number })));
    await refetchAll();
    return { ok: true, created: missing.length };
  }

  async function removeCollection(id) {
    const c = data.collections.find((x) => x.id === id);
    if (!c) return { ok: true };
    const serials = new Set(rangeIdentifiers(c));
    const belongsToCollection = (value) => {
      const serial = normalizeIdentifier(value);
      return serial !== null && serials.has(serial);
    };
    const stock = computeStock({ ...data, preorders: [] });
    const used =
      [...serials].some((s) => stock[String(s)] && (stock[String(s)].printed || stock[String(s)].delivered || stock[String(s)].returned || stock[String(s)].sold || stock[String(s)].reserved)) ||
      (data.packages || []).some((pkg) => (pkg.items || []).some((item) => belongsToCollection(item.serial_number)) && pkg.status !== 'cancelled') ||
      (data.preorders || []).some((p) => (p.items || []).some((it) => belongsToCollection(it.serial_number)));
    if (used) {
      return {
        ok: false,
        message: t('לאוסף יש פעילות (הדפסות, אספקות וכו׳) ולכן אי אפשר למחוק אותו.', 'This collection has activity (prints, deliveries...), so it cannot be deleted.'),
      };
    }
    await Promise.all(data.products.filter((p) => belongsToCollection(p.serial_number)).map((p) => dataLayer.remove('products', p.id)));
    await dataLayer.remove('collections', id);
    await refetchAll();
    return { ok: true };
  }

  async function saveProduct(serial, values) {
    const identifier = normalizeIdentifier(serial);
    const existing = data.products.find((product) => normalizeIdentifier(product.serial_number) === identifier);
    return save('products', {
      ...values,
      distribution_paused: values.distribution_paused === true,
      not_for_sale: false,
      serial_number: identifier,
    }, existing?.id);
  }

  async function bulkConfigureProducts(serials, changes) {
    const selected = new Set(serials.map(normalizeIdentifier).filter((serial) => serial !== null && serial !== UNNUMBERED_NOTEBOOK_ID));
    if (!selected.size) return { ok: false, message: t('יש לבחור מספרים תחילה.', 'Select items first.') };
    const productChanges = changes.distribution_paused === undefined
      ? null
      : { distribution_paused: changes.distribution_paused === true, not_for_sale: false };
    try {
      if (productChanges) {
        for (const serial of selected) {
          const existing = data.products.find((product) => normalizeIdentifier(product.serial_number) === serial);
          if (existing) await dataLayer.update('products', existing.id, productChanges);
          else await dataLayer.create('products', { serial_number: serial, ...productChanges });
        }
      }

      if (changes.townAction && changes.townNames?.length) {
        const townNames = new Set(changes.townNames.map((name) => String(name).trim().toLocaleLowerCase()));
        for (const town of data.towns || []) {
          if (!townNames.has(String(town.name || '').trim().toLocaleLowerCase())) continue;
          const current = new Set((town.assigned_serials || []).map(normalizeIdentifier).filter((serial) => serial !== null));
          for (const serial of selected) {
            if (changes.townAction === 'assign') current.add(serial);
            else current.delete(serial);
          }
          await dataLayer.update('towns', town.id, { assigned_serials: [...current].sort(compareIdentifiers) });
        }
      }
      await refetchAll();
      return { ok: true };
    } catch (error) {
      await refetchAll();
      return {
        ok: false,
        message: t(
          `העדכון נעצר לאחר שגיאה: ${error.message}. ייתכן שחלק מהשינויים כבר נשמרו; הרשומות נטענו מחדש.`,
          `The update stopped after an error: ${error.message}. Some changes may already have been saved; records have been reloaded.`
        ),
      };
    }
  }

  async function ensureTown(value) {
    const name = String(value || '').trim();
    if (!name) return name;
    const existing = (data.towns || []).find((town) => town.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) return existing.name;
    const created = await dataLayer.create('towns', { name, assigned_serials: [], notes: '' });
    await refetchAll();
    return created.name;
  }

  async function saveTown(name, values) {
    const normalizedName = String(name || '').trim();
    if (!normalizedName) return { ok: false, message: t('יש להזין שם עיר.', 'Enter a town name.') };
    const duplicate = (data.towns || []).find((town) => town.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase());
    const serials = [...new Set((values.assigned_serials || []).map(normalizeIdentifier).filter((serial) => serial !== null && serial !== UNNUMBERED_NOTEBOOK_ID))].sort(compareIdentifiers);
    const payload = { name: duplicate?.name || normalizedName, notes: String(values.notes || ''), assigned_serials: serials };
    const saved = duplicate
      ? await dataLayer.update('towns', duplicate.id, payload)
      : await dataLayer.create('towns', payload);
    patchCache('towns', duplicate ? 'update' : 'create', { ...payload, ...saved, id: saved?.id || duplicate?.id });
    await refetchAll();
    return { ok: true, record: saved };
  }

  async function issuePackages(packageIds, values, options) {
    const uniqueIds = [...new Set(packageIds)];
    const selectedPackages = uniqueIds.map((id) => (data.packages || []).find((item) => item.id === id));
    if (!uniqueIds.length || selectedPackages.some((pkg) => !pkg || pkg.status !== 'ready')) {
      return { ok: false, message: t('אחת או יותר מהחבילות אינן מוכנות לאספקה.', 'One or more selected packages are not ready for delivery.') };
    }
    const result = await save('deliveries', {
      ...values,
      package_ids: uniqueIds,
      package_id: uniqueIds.length === 1 ? uniqueIds[0] : undefined,
      reference: values.reference || selectedPackages.map((pkg) => `#${pkg.package_number}`).join(', '),
    }, undefined, options);
    if (!result.ok) return result;
    try {
      for (const pkg of selectedPackages) {
        await dataLayer.update('packages', pkg.id, {
          status: 'delivered',
          store_id: values.store_id,
          delivery_id: result.record?.id,
        });
      }
    } catch (error) {
      await refetchAll();
      return {
        ok: false,
        message: t(
          `האספקה נשמרה, אך עדכון מצב אחת החבילות נכשל: ${error.message}`,
          `The delivery was saved, but updating one of the package statuses failed: ${error.message}`
        ),
      };
    }
    await refetchAll();
    return { ok: true, record: result.record };
  }

  const issuePackage = (packageId, values) => issuePackages([packageId], values);

  return { save, remove, saveCollection, removeCollection, saveProduct, bulkConfigureProducts, saveTown, saveSetting, saveReadinessUpdates, migrateUnassignedNotebookProduct, issuePackage, issuePackages };
}