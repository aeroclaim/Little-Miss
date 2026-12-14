import { isDistributionPaused } from './productAvailability.js';
import { itemsToMap } from './items.js';
import { compareIdentifiers, normalizeIdentifier, UNNUMBERED_NOTEBOOK_ID } from './serials.js';

function weightedPick(entries, remaining, random) {
  const maximum = Math.max(...entries.map((entry) => remaining[entry.serial]));
  const candidates = entries.filter((entry) => remaining[entry.serial] >= maximum * 0.8);
  const totalWeight = candidates.reduce((sum, entry) => sum + remaining[entry.serial], 0);
  let choice = random() * totalWeight;
  for (const entry of candidates) {
    choice -= remaining[entry.serial];
    if (choice <= 0) return entry;
  }
  return candidates[candidates.length - 1];
}

function pickLeastDistributed(entries, usage, history, remaining, random) {
  const leastBatchUsage = Math.min(...entries.map((entry) => usage[entry.serial] || 0));
  entries = entries.filter((entry) => (usage[entry.serial] || 0) === leastBatchUsage);
  const leastDistributed = Math.min(...entries.map((entry) => history[entry.serial] || 0));
  entries = entries.filter((entry) => (history[entry.serial] || 0) === leastDistributed);
  return weightedPick(entries, remaining, random);
}

const normalizeTown = (name) => String(name || '').trim().toLocaleLowerCase();

export function buildDistributionHistory(deliveries = [], stores = []) {
  const storeById = new Map(stores.map((store) => [store.id, store]));
  const byStore = {};
  const byTown = {};
  for (const delivery of deliveries) {
    const store = storeById.get(delivery.store_id);
    const townKey = normalizeTown(store?.town);
    for (const item of delivery.items || []) {
      const serial = normalizeIdentifier(item.serial_number);
      const quantity = Math.max(0, Number(item.quantity) || 0);
      if (serial === null || !quantity) continue;
      if (delivery.store_id) {
        byStore[delivery.store_id] ||= {};
        byStore[delivery.store_id][serial] = (byStore[delivery.store_id][serial] || 0) + quantity;
      }
      if (townKey) {
        byTown[townKey] ||= {};
        byTown[townKey][serial] = (byTown[townKey][serial] || 0) + quantity;
      }
    }
  }
  return { byStore, byTown };
}

export function rankPackagesForStore(packages = [], storeId, deliveries = [], stores = [], storeTown = '') {
  const history = buildDistributionHistory(deliveries, stores).byStore[storeId] || {};
  const townKey = normalizeTown(storeTown || stores.find((store) => store.id === storeId)?.town);
  return packages
    .map((pkg) => {
      const items = pkg.items || [];
      const units = items.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0), 0);
      const receivedBefore = items.reduce((sum, item) =>
        sum + (history[item.serial_number] || 0) * Math.max(0, Number(item.quantity) || 0), 0
      );
      return {
        ...pkg,
        storeHistoryAverage: units ? receivedBefore / units : Infinity,
        storeTownMatch: !!townKey && normalizeTown(pkg.town) === townKey,
      };
    })
    .sort((a, b) =>
      Number(b.storeTownMatch) - Number(a.storeTownMatch) ||
      a.storeHistoryAverage - b.storeHistoryAverage ||
      Number(a.package_number) - Number(b.package_number)
    );
}

export function packagesForStoreTown(packages = [], townName) {
  const townKey = normalizeTown(townName);
  if (!townKey) return [];
  return packages.filter((pkg) => normalizeTown(pkg.town) === townKey);
}

export function townAssignments(townName, towns = []) {
  const townKey = normalizeTown(townName);
  const town = towns.find((entry) => String(entry.name || '').trim().toLocaleLowerCase() === townKey);
  return (town?.assigned_serials || []).map(normalizeIdentifier).filter((serial) => serial !== null && serial !== UNNUMBERED_NOTEBOOK_ID);
}

export function packageHasDeliveryHistory(pkg, deliveries = []) {
  const packageId = String(pkg?.id || '');
  if (!packageId) return false;
  const deliveryId = String(pkg.delivery_id || '');
  return deliveries.some((delivery) =>
    (deliveryId && String(delivery.id || '') === deliveryId) ||
    String(delivery.package_id || '') === packageId ||
    (delivery.package_ids || []).some((id) => String(id) === packageId)
  );
}

export function packagesReopenedByDelivery(delivery, packages = []) {
  if (!delivery) return [];
  const linkedIds = new Set([
    ...(delivery.package_ids || []),
    ...(delivery.package_id ? [delivery.package_id] : []),
  ]);
  return packages
    .filter((pkg) => pkg.delivery_id === delivery.id || linkedIds.has(pkg.id))
    .map((pkg) => ({ ...pkg, status: 'ready', delivery_id: null, store_id: null }));
}

export function packageItemMaximum(pkg, serial, stock) {
  const currentQuantity = itemsToMap(pkg.items)[serial] || 0;
  const available = Math.max(0, Number(stock[serial]?.available) || 0);
  return available + (pkg.status === 'ready' ? currentQuantity : 0);
}

export function validatePackageContents({ pkg, items, stock, catalog, allowStockOverride = false }) {
  const original = itemsToMap(pkg.items);
  const catalogBySerial = new Map(catalog.map((entry) => [entry.serial, entry]));
  for (const [serialText, quantity] of Object.entries(itemsToMap(items))) {
    const serial = normalizeIdentifier(serialText);
    if (serial === null || !Number.isInteger(quantity) || quantity < 1) {
      throw new Error('Package quantities must be positive whole numbers');
    }
    const entry = catalogBySerial.get(serial);
    if (!entry) throw new Error(`Item #${serial} is not in the catalog`);
    if (serial === UNNUMBERED_NOTEBOOK_ID) throw new Error('Unnumbered notebooks cannot be placed in packages');
    const previousQuantity = original[serial] || 0;
    if (quantity > previousQuantity && entry.product?.not_for_sale) {
      throw new Error(`Item #${serial} is marked not for sale and cannot be added to a package`);
    }
    const maximum = packageItemMaximum(pkg, serial, stock);
    if (!allowStockOverride && quantity > previousQuantity && quantity > maximum) {
      throw new Error(`Not enough available stock for item #${serial}; maximum package quantity is ${maximum}`);
    }
  }
}

export function generatePackageContents({
  packages,
  recipes = [],
  catalog,
  stock,
  existingPackages = [],
  history = { byTown: {}, byStore: {} },
  mode = 'recipe',
  targetUnits,
  localPercent = 50,
  maxPerItem,
  random = Math.random,
}) {
  const selectedIds = new Set(packages.map((pkg) => pkg.id));
  const reservedBySerial = {};
  for (const pkg of existingPackages) {
    if (pkg.status !== 'ready') continue;
    for (const item of pkg.items || []) {
      reservedBySerial[item.serial_number] = (reservedBySerial[item.serial_number] || 0) + Number(item.quantity || 0);
    }
  }
  const remaining = Object.fromEntries(
    catalog.map((entry) => {
      const current = stock[entry.serial] || {};
      const available = Number(current.available) || 0;
      const physicalAvailable = current.physicalAvailable == null
        ? available + (reservedBySerial[entry.serial] || 0)
        : Number(current.physicalAvailable) || 0;
      return [entry.serial, Math.max(0, physicalAvailable)];
    })
  );
  for (const pkg of existingPackages) {
    if (pkg.status !== 'ready' || selectedIds.has(pkg.id)) continue;
    for (const item of pkg.items || []) remaining[item.serial_number] = (remaining[item.serial_number] || 0) - Number(item.quantity || 0);
  }
  const usageByTownAndGroup = new Map();

  const getUsage = (distributionKey, group) => {
    const key = `${distributionKey}:${group}`;
    if (!usageByTownAndGroup.has(key)) usageByTownAndGroup.set(key, {});
    return usageByTownAndGroup.get(key);
  };

  const states = packages.map((pkg) => {
    const townKey = normalizeTown(pkg.town);
    const assigned = new Set((pkg.assigned_serials || []).map(normalizeIdentifier).filter((serial) => serial !== null));
    return {
      pkg,
      assigned,
      townKey,
      storeHistory: pkg.designated_store_id
        ? history.byStore?.[pkg.designated_store_id] || {}
        : history.byTown?.[townKey] || {},
      distributionKey: pkg.designated_store_id
        ? `store:${pkg.designated_store_id}`
        : `town:${townKey}`,
      selected: new Set(),
      quantities: {},
      totalUnits: 0,
      assignedUnits: 0,
      outsideUnits: 0,
    };
  });

  const orderedForRound = (round) => {
    if (!states.length) return [];
    const start = round % states.length;
    return [...states.slice(start), ...states.slice(0, start)];
  };
  const eligibleFor = (state, group, minimumQuantity, distinct) => catalog.filter((entry) => {
    if (entry.serial === UNNUMBERED_NOTEBOOK_ID) return false;
    const matchesGroup = group === 'assigned'
      ? state.assigned.has(entry.serial)
      : !state.assigned.has(entry.serial);
    return matchesGroup &&
      !isDistributionPaused(entry.product) &&
      (!distinct || !state.selected.has(entry.serial)) &&
      (state.maxPerItem == null || (state.quantities[entry.serial] || 0) < state.maxPerItem) &&
      remaining[entry.serial] >= minimumQuantity;
  });
  const allocate = (state, group, candidates, quantity) => {
    const usage = getUsage(state.distributionKey, group);
    const picked = pickLeastDistributed(candidates, usage, state.storeHistory, remaining, random);
    remaining[picked.serial] -= quantity;
    usage[picked.serial] = (usage[picked.serial] || 0) + quantity;
    state.quantities[picked.serial] = (state.quantities[picked.serial] || 0) + quantity;
    state.totalUnits += quantity;
    if (group === 'assigned') state.assignedUnits += quantity;
    else state.outsideUnits += quantity;
    state.selected.add(picked.serial);
  };

  if (mode === 'auto') {
    const requestedUnits = Math.floor(Number(targetUnits));
    const requestedLocalPercent = Number(localPercent);
    const requestedMaxPerItem = maxPerItem == null || maxPerItem === '' ? null : Math.floor(Number(maxPerItem));
    if (!Number.isInteger(requestedUnits) || requestedUnits < 1) throw new Error('Target package size must be a positive whole number');
    if (!Number.isFinite(requestedLocalPercent) || requestedLocalPercent < 0 || requestedLocalPercent > 100) {
      throw new Error('Local item percentage must be between 0 and 100');
    }
    if (requestedMaxPerItem !== null && (!Number.isInteger(requestedMaxPerItem) || requestedMaxPerItem < 1)) {
      throw new Error('Maximum copies per item must be a positive whole number');
    }
    for (const state of states) {
      if (requestedLocalPercent > 0 && state.assigned.size === 0) {
        throw new Error(`No town-assigned numbers are configured for package #${state.pkg.package_number} (${state.pkg.town || 'unknown town'}). Assign numbers to this town first.`);
      }
      state.targetUnits = requestedUnits;
      state.maxPerItem = requestedMaxPerItem;
      state.targetAssignedUnits = Math.round(requestedUnits * requestedLocalPercent / 100);
      state.targetOutsideUnits = requestedUnits - state.targetAssignedUnits;
    }

    let round = 0;
    for (const [group, targetKey, currentKey] of [
      ['assigned', 'targetAssignedUnits', 'assignedUnits'],
      ['outside', 'targetOutsideUnits', 'outsideUnits'],
    ]) {
      while (true) {
        let allocated = false;
        for (const state of orderedForRound(round++)) {
          if (state.totalUnits >= state.targetUnits || state[currentKey] >= state[targetKey]) continue;
          const eligible = eligibleFor(state, group, 1, false);
          if (!eligible.length) continue;
          allocate(state, group, eligible, 1);
          allocated = true;
        }
        if (!allocated) break;
      }
    }

    while (true) {
      let allocated = false;
      for (const state of orderedForRound(round++)) {
        if (state.totalUnits >= state.targetUnits) continue;
        const preferredGroup = state.assignedUnits < state.targetAssignedUnits ? 'assigned' : 'outside';
        const preferred = eligibleFor(state, preferredGroup, 1, false);
        const fallbackGroup = preferredGroup === 'assigned' ? 'outside' : 'assigned';
        const fallback = preferred.length ? preferred : eligibleFor(state, fallbackGroup, 1, false);
        const group = preferred.length ? preferredGroup : fallbackGroup;
        if (!fallback.length) continue;
        allocate(state, group, fallback, 1);
        allocated = true;
      }
      if (!allocated) break;
    }
  } else {
    const preparedRecipes = recipes.flatMap((recipe) => {
      const numberCount = Math.floor(Number(recipe.number_count));
      const copiesEach = Math.floor(Number(recipe.copies_each));
      if (!numberCount && !copiesEach) return [];
      if (!Number.isInteger(numberCount) || numberCount < 1 || !Number.isInteger(copiesEach) || copiesEach < 1) {
        throw new Error('Recipe counts must be positive whole numbers');
      }
      return [{ ...recipe, numberCount, copiesEach }];
    });

    for (const recipe of preparedRecipes) {
      const group = recipe.group === 'assigned' ? 'assigned' : 'outside';
      for (const state of states) {
        if (group === 'assigned' && state.assigned.size === 0) {
          throw new Error(`No town-assigned numbers are configured for package #${state.pkg.package_number} (${state.pkg.town || 'unknown town'}). Assign numbers to this town first.`);
        }
      }
      for (let index = 0; index < recipe.numberCount; index += 1) {
        for (const state of orderedForRound(index)) {
          const eligible = eligibleFor(state, group, recipe.copiesEach, true);
          if (!eligible.length) {
            const eligibleCount = eligibleFor(state, group, recipe.copiesEach, false).length;
            const groupLabel = group === 'assigned' ? 'town-assigned' : 'out-of-town';
            throw new Error(
              `Not enough available ${groupLabel} stock for package #${state.pkg.package_number} (${state.pkg.town || 'unknown town'}): ` +
              `requested ${recipe.numberCount} distinct numbers × ${recipe.copiesEach}; only ${eligibleCount} eligible numbers remain.`
            );
          }
          allocate(state, group, eligible, recipe.copiesEach);
        }
      }
    }
  }

  return states.map(({ pkg, quantities }) => {
    const items = Object.entries(quantities)
      .map(([serial_number, quantity]) => ({ serial_number: normalizeIdentifier(serial_number), quantity }))
      .sort((a, b) => compareIdentifiers(a.serial_number, b.serial_number));
    return {
      ...pkg,
      items,
      total_units: items.reduce((sum, item) => sum + item.quantity, 0),
      status: items.length ? 'ready' : 'draft',
    };
  });
}

export function packageBreakdown(items) {
  return packageBreakdownGroups(items)
    .map(({ quantity, serials }) => `${serials.join(', ')} × ${quantity}`)
    .join(' · ');
}

export function packageBreakdownGroups(items) {
  const groups = new Map();
  for (const item of items || []) {
    const quantity = Number(item.quantity) || 0;
    if (quantity <= 0) continue;
    if (!groups.has(quantity)) groups.set(quantity, []);
    groups.get(quantity).push(normalizeIdentifier(item.serial_number));
  }
  return [...groups]
    .sort(([a], [b]) => b - a)
    .map(([quantity, serials]) => ({ quantity, serials: serials.sort(compareIdentifiers) }));
}
