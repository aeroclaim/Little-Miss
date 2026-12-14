import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDistributionHistory, generatePackageContents, packageBreakdownGroups, packageHasDeliveryHistory, packagesForStoreTown, packagesReopenedByDelivery, rankPackagesForStore, townAssignments, validatePackageContents } from './packages.js';
import { UNNUMBERED_NOTEBOOK_ID } from './serials.js';

const catalog = [
  { serial: 1, product: {} },
  { serial: 2, product: {} },
  { serial: 3, product: {} },
];

test('town assignments are resolved independent of letter case and surrounding spaces', () => {
  assert.deepEqual(townAssignments('  Haifa ', [
    { name: 'haifa', assigned_serials: ['1', 2, 0, 'bad'] },
  ]), [1, 2]);
});

test('Joker identifiers can be assigned to towns and generated into packages', () => {
  const assigned = townAssignments('Haifa', [{ name: 'Haifa', assigned_serials: ['a'] }]);
  assert.deepEqual(assigned, ['A']);
  const generated = generatePackageContents({
    packages: [{ id: 'joker-package', package_number: 1, town: 'Haifa', assigned_serials: assigned }],
    catalog: [{ serial: 'A', product: {} }],
    stock: { A: { available: 3, physicalAvailable: 3 } },
    mode: 'recipe',
    recipes: [{ group: 'assigned', number_count: 1, copies_each: 2 }],
    random: () => 0,
  });

  test('unnumbered notebooks are excluded from town assignments and packages', () => {
    assert.deepEqual(townAssignments('Haifa', [{
      name: 'Haifa',
      assigned_serials: [UNNUMBERED_NOTEBOOK_ID, 12],
    }]), [12]);
    assert.throws(() => validatePackageContents({
      pkg: { status: 'draft', items: [] },
      items: [{ serial_number: UNNUMBERED_NOTEBOOK_ID, quantity: 1 }],
      stock: { [UNNUMBERED_NOTEBOOK_ID]: { available: 2 } },
      catalog: [{ serial: UNNUMBERED_NOTEBOOK_ID, product: {} }],
    }), /Unnumbered notebooks cannot be placed in packages/);
  });
  assert.deepEqual(generated[0].items, [{ serial_number: 'A', quantity: 2 }]);
  assert.deepEqual(packageBreakdownGroups(generated[0].items), [{ quantity: 2, serials: ['A'] }]);
});

test('package breakdown keeps each quantity grouped with its serial numbers', () => {
  assert.deepEqual(packageBreakdownGroups([
    { serial_number: 9, quantity: 1 },
    { serial_number: 2, quantity: 5 },
    { serial_number: 4, quantity: 1 },
    { serial_number: 3, quantity: 5 },
    { serial_number: 8, quantity: 0 },
  ]), [
    { quantity: 5, serials: [2, 3] },
    { quantity: 1, serials: [4, 9] },
  ]);
});

test('a delivered-status package can be dismantled after its delivery history is removed', () => {
  const pkg = { id: 'p1', status: 'delivered', delivery_id: 'd1' };
  assert.equal(packageHasDeliveryHistory(pkg, []), false);
  assert.equal(packageHasDeliveryHistory(pkg, [{ id: 'd1' }]), true);
});

test('package deletion detects current legacy and multi-package delivery records', () => {
  const pkg = { id: 'p2', status: 'delivered' };
  assert.equal(packageHasDeliveryHistory(pkg, [{ id: 'd1', package_id: 'p2' }]), true);
  assert.equal(packageHasDeliveryHistory(pkg, [{ id: 'd1', package_ids: ['p1', 'p2'] }]), true);
});

test('deleting a delivery reopens all linked legacy and combined packages', () => {
  const delivery = { id: 'd1', package_id: 'p1', package_ids: ['p1', 'p2'] };
  assert.deepEqual(packagesReopenedByDelivery(delivery, [
    { id: 'p1', status: 'delivered', delivery_id: 'd1', store_id: 's1' },
    { id: 'p2', status: 'delivered', delivery_id: 'd1', store_id: 's1' },
    { id: 'p3', status: 'ready' },
  ]), [
    { id: 'p1', status: 'ready', delivery_id: null, store_id: null },
    { id: 'p2', status: 'ready', delivery_id: null, store_id: null },
  ]);
});

test('distribution history counts all past delivery quantities by store and current town', () => {
  const history = buildDistributionHistory([
    { store_id: 's1', items: [{ serial_number: 1, quantity: 10 }, { serial_number: 2, quantity: 2 }] },
    { store_id: 's2', items: [{ serial_number: 1, quantity: 5 }, { serial_number: 3, quantity: 9 }] },
  ], [
    { id: 's1', town: 'Haifa' },
    { id: 's2', town: ' Haifa ' },
  ]);
  assert.deepEqual(history.byStore.s1, { 1: 10, 2: 2 });
  assert.deepEqual(history.byTown.haifa, { 1: 15, 2: 2, 3: 9 });
});

test('store delivery suggestions rank packages with the least previously delivered contents first', () => {
  const ranked = rankPackagesForStore([
    { id: 'common', package_number: 1, items: [{ serial_number: 1, quantity: 4 }] },
    { id: 'rare', package_number: 2, items: [{ serial_number: 2, quantity: 4 }] },
  ], 's1', [
    { store_id: 's1', items: [{ serial_number: 1, quantity: 20 }] },
  ], [{ id: 's1', town: 'Haifa' }]);
  assert.deepEqual(ranked.map((pkg) => pkg.id), ['rare', 'common']);
});

test('all store package options stay visible with local recommendations first', () => {
  const ranked = rankPackagesForStore([
    { id: 'other-rare', package_number: 1, town: 'Tel Aviv', items: [{ serial_number: 2, quantity: 1 }] },
    { id: 'local-common', package_number: 2, town: 'Haifa', items: [{ serial_number: 1, quantity: 1 }] },
    { id: 'local-rare', package_number: 3, town: ' Haifa ', items: [{ serial_number: 2, quantity: 1 }] },
  ], 's1', [
    { store_id: 's1', items: [{ serial_number: 1, quantity: 20 }] },
  ], [{ id: 's1', town: 'Haifa' }], 'Haifa');
  assert.deepEqual(ranked.map((pkg) => pkg.id), ['local-rare', 'local-common', 'other-rare']);
  assert.deepEqual(ranked.map((pkg) => pkg.storeTownMatch), [true, true, false]);
});

test('store recommendation falls back to the rarest package overall when none match the town', () => {
  const ranked = rankPackagesForStore([
    { id: 'common', package_number: 1, town: 'Tel Aviv', items: [{ serial_number: 1, quantity: 1 }] },
    { id: 'rare', package_number: 2, town: 'Jerusalem', items: [{ serial_number: 2, quantity: 1 }] },
  ], 's1', [{ store_id: 's1', items: [{ serial_number: 1, quantity: 20 }] }], [{ id: 's1', town: 'Haifa' }]);
  assert.deepEqual(ranked.map((pkg) => pkg.id), ['rare', 'common']);
  assert.equal(ranked[0].storeTownMatch, false);
});

test('manual package edits enforce available stock and release a ready package reservation', () => {
  const pkg = { status: 'ready', items: [{ serial_number: 1, quantity: 6 }] };
  const catalogByNumber = [{ serial: 1, product: {} }, { serial: 2, product: {} }];
  const stock = { 1: { available: 2 }, 2: { available: 3 } };

  assert.doesNotThrow(() => validatePackageContents({
    pkg,
    items: [{ serial_number: 1, quantity: 8 }, { serial_number: 2, quantity: 3 }],
    stock,
    catalog: catalogByNumber,
  }));
  assert.throws(() => validatePackageContents({
    pkg,
    items: [{ serial_number: 1, quantity: 9 }],
    stock,
    catalog: catalogByNumber,
  }), /maximum package quantity is 8/);
  assert.doesNotThrow(() => validatePackageContents({
    pkg: { status: 'draft', items: [] },
    items: [{ serial_number: 1, quantity: 9 }],
    stock: { 1: { available: 2 } },
    catalog: catalogByNumber,
    allowStockOverride: true,
  }));
  assert.throws(() => validatePackageContents({
    pkg: { status: 'draft', items: [] },
    items: [{ serial_number: 1, quantity: 9 }],
    stock: { 1: { available: 2 } },
    catalog: [{ serial: 1, product: { not_for_sale: true } }],
    allowStockOverride: true,
  }), /marked not for sale/);
  assert.doesNotThrow(() => validatePackageContents({
    pkg: { status: 'ready', items: [{ serial_number: 1, quantity: 8 }] },
    items: [{ serial_number: 1, quantity: 8 }],
    stock: { 1: { available: -2 } },
    catalog: catalogByNumber,
  }));
});

test('manual package edits cannot add not-for-sale items', () => {
  assert.throws(() => validatePackageContents({
    pkg: { status: 'draft', items: [] },
    items: [{ serial_number: 1, quantity: 1 }],
    stock: { 1: { available: 2 } },
    catalog: [{ serial: 1, product: { not_for_sale: true } }],
  }), /marked not for sale/);
});

test('assigned variations with enough printed stock can be packaged', () => {
  const [pkg] = generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: townAssignments('Haifa', [{ name: 'haifa', assigned_serials: [1, 2] }]) }],
    recipes: [{ group: 'assigned', number_count: 2, copies_each: 4 }],
    catalog,
    stock: {
      1: { physicalAvailable: 10, available: 10 },
      2: { physicalAvailable: 10, available: 10 },
    },
    random: () => 0,
  });
  assert.deepEqual(pkg.items, [{ serial_number: 1, quantity: 4 }, { serial_number: 2, quantity: 4 }]);
  assert.equal(pkg.total_units, 8);
});

test('identical package recipes spread numbers across the selected packages', () => {
  const packages = Array.from({ length: 4 }, (_, index) => ({
    id: `p${index + 1}`,
    package_number: index + 1,
    town: 'Haifa',
    assigned_serials: [1, 2, 3, 4, 5, 6, 7, 8],
  }));
  const generated = generatePackageContents({
    packages,
    recipes: [{ group: 'assigned', number_count: 3, copies_each: 10 }],
    catalog: Array.from({ length: 8 }, (_, index) => ({ serial: index + 1, product: {} })),
    stock: Object.fromEntries(Array.from({ length: 8 }, (_, index) => [index + 1, { physicalAvailable: 100, available: 100 }])),
    random: () => 0,
  });
  const serialSets = generated.map((pkg) => pkg.items.map((item) => item.serial_number));

  assert.equal(new Set(serialSets.map((serials) => serials.join(','))).size, generated.length);
  const usageCounts = Object.fromEntries(Array.from({ length: 8 }, (_, index) => [index + 1, 0]));
  for (const pkg of generated) {
    assert.equal(pkg.items.length, 3);
    for (const item of pkg.items) usageCounts[item.serial_number] += 1;
  }
  assert.ok(Math.max(...Object.values(usageCounts)) - Math.min(...Object.values(usageCounts)) <= 1);
});

test('package recipes prefer numbers least delivered in the destination town', () => {
  const [pkg] = generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: [1, 2] }],
    recipes: [{ group: 'assigned', number_count: 1, copies_each: 1 }],
    catalog: catalog.slice(0, 2),
    stock: { 1: { physicalAvailable: 100 }, 2: { physicalAvailable: 100 } },
    history: { byTown: { haifa: { 1: 30, 2: 1 } } },
    random: () => 0,
  });
  assert.deepEqual(pkg.items, [{ serial_number: 2, quantity: 1 }]);
});

test('store-designated package recipes prefer that store’s least-delivered numbers and spread numbers between packages', () => {
  const generated = generatePackageContents({
    packages: [
      { id: 'p1', package_number: 1, town: 'Haifa', designated_store_id: 's1', assigned_serials: [1, 2, 3] },
      { id: 'p2', package_number: 2, town: 'Haifa', designated_store_id: 's1', assigned_serials: [1, 2, 3] },
    ],
    recipes: [{ group: 'assigned', number_count: 2, copies_each: 1 }],
    catalog,
    stock: { 1: { physicalAvailable: 10 }, 2: { physicalAvailable: 10 }, 3: { physicalAvailable: 10 } },
    history: { byStore: { s1: { 1: 20, 2: 5, 3: 0 } } },
    random: () => 0,
  });
  const usageCounts = Object.fromEntries(catalog.map((entry) => [entry.serial, 0]));
  for (const pkg of generated) {
    for (const item of pkg.items) usageCounts[item.serial_number] += item.quantity;
  }
  assert.deepEqual(generated[0].items.map((item) => item.serial_number), [2, 3]);
  assert.deepEqual(generated[1].items.map((item) => item.serial_number), [1, 2]);
  assert.equal(Math.max(...Object.values(usageCounts)) - Math.min(...Object.values(usageCounts)), 1);
});

test('automatic packages fill target units with variable quantities at the requested local ratio', () => {
  const [pkg] = generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: [1, 2] }],
    catalog: [
      { serial: 1, product: {} },
      { serial: 2, product: {} },
      { serial: 3, product: {} },
      { serial: 4, product: {} },
    ],
    stock: Object.fromEntries([1, 2, 3, 4].map((serial) => [serial, { physicalAvailable: 30 }])),
    mode: 'auto',
    targetUnits: 10,
    localPercent: 60,
    random: () => 0,
  });
  const assignedUnits = pkg.items.filter((item) => [1, 2].includes(item.serial_number)).reduce((sum, item) => sum + item.quantity, 0);
  const outsideUnits = pkg.items.filter((item) => [3, 4].includes(item.serial_number)).reduce((sum, item) => sum + item.quantity, 0);
  assert.equal(pkg.total_units, 10);
  assert.equal(assignedUnits, 6);
  assert.equal(outsideUnits, 4);
  assert.ok(pkg.items.some((item) => item.quantity > 1));
});

test('automatic packages maximize fill when one side of the requested ratio is scarce', () => {
  const [pkg] = generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: [1, 2] }],
    catalog: [1, 2, 3, 4].map((serial) => ({ serial, product: {} })),
    stock: {
      1: { physicalAvailable: 1 },
      2: { physicalAvailable: 0 },
      3: { physicalAvailable: 10 },
      4: { physicalAvailable: 10 },
    },
    mode: 'auto',
    targetUnits: 10,
    localPercent: 50,
    random: () => 0,
  });
  assert.equal(pkg.total_units, 10);
  assert.equal(pkg.items.find((item) => item.serial_number === 1)?.quantity, 1);
});

test('automatic packages use all available stock when it cannot reach the target', () => {
  const [pkg] = generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: [1] }],
    catalog: [{ serial: 1, product: {} }, { serial: 2, product: {} }],
    stock: { 1: { physicalAvailable: 2 }, 2: { physicalAvailable: 1 } },
    mode: 'auto',
    targetUnits: 10,
    localPercent: 50,
    random: () => 0,
  });
  assert.equal(pkg.total_units, 3);
});

test('automatic packages can limit copies per item within each package', () => {
  const [pkg] = generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: [1] }],
    catalog: [{ serial: 1, product: {} }],
    stock: { 1: { physicalAvailable: 20 } },
    mode: 'auto',
    targetUnits: 10,
    localPercent: 100,
    maxPerItem: 3,
    random: () => 0,
  });
  assert.equal(pkg.total_units, 3);
  assert.deepEqual(pkg.items, [{ serial_number: 1, quantity: 3 }]);
});

test('automatic package stock shortages are spread evenly across the whole batch', () => {
  const packages = Array.from({ length: 4 }, (_, index) => ({
    id: `p${index + 1}`,
    package_number: index + 1,
    town: 'Haifa',
    assigned_serials: [1, 2, 3, 4, 5, 6],
  }));
  const generated = generatePackageContents({
    packages,
    catalog: [1, 2, 3, 4, 5, 6].map((serial) => ({ serial, product: {} })),
    stock: Object.fromEntries([1, 2, 3, 4, 5, 6].map((serial) => [serial, { physicalAvailable: 1 }])),
    mode: 'auto',
    targetUnits: 4,
    localPercent: 100,
    random: () => 0,
  });
  const packageTotals = generated.map((pkg) => pkg.total_units);
  const serialUsage = Object.fromEntries([1, 2, 3, 4, 5, 6].map((serial) => [serial, 0]));
  for (const pkg of generated) {
    for (const item of pkg.items) serialUsage[item.serial_number] += item.quantity;
  }

  assert.deepEqual([...packageTotals].sort(), [1, 1, 2, 2]);
  assert.equal(Math.max(...packageTotals) - Math.min(...packageTotals), 1);
  assert.equal(Math.max(...Object.values(serialUsage)) - Math.min(...Object.values(serialUsage)), 0);
});

test('automatic package local stock is balanced between packages before foreign stock fills the batch', () => {
  const packages = Array.from({ length: 3 }, (_, index) => ({
    id: `p${index + 1}`,
    package_number: index + 1,
    town: 'Haifa',
    assigned_serials: [1, 2, 3],
  }));
  const generated = generatePackageContents({
    packages,
    catalog: [1, 2, 3, 4, 5, 6].map((serial) => ({ serial, product: {} })),
    stock: {
      1: { physicalAvailable: 1 },
      2: { physicalAvailable: 1 },
      3: { physicalAvailable: 1 },
      4: { physicalAvailable: 6 },
      5: { physicalAvailable: 6 },
      6: { physicalAvailable: 6 },
    },
    mode: 'auto',
    targetUnits: 4,
    localPercent: 50,
    random: () => 0,
  });
  const localUnits = generated.map((pkg) =>
    pkg.items.filter((item) => item.serial_number <= 3).reduce((sum, item) => sum + item.quantity, 0)
  );

  assert.deepEqual(generated.map((pkg) => pkg.total_units), [4, 4, 4]);
  assert.deepEqual(localUnits, [1, 1, 1]);
});

test('selected ready package reservation is released during its own regeneration', () => {
  const existingPackages = [{ id: 'p1', status: 'ready', items: [{ serial_number: 1, quantity: 8 }] }];
  const [pkg] = generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: [1] }],
    recipes: [{ group: 'assigned', number_count: 1, copies_each: 10 }],
    catalog: [catalog[0]],
    stock: { 1: { physicalAvailable: 10, available: 2 } },
    existingPackages,
    random: () => 0,
  });
  assert.deepEqual(pkg.items, [{ serial_number: 1, quantity: 10 }]);
});

test('other ready packages remain reserved and cannot be allocated twice', () => {
  const existingPackages = [{ id: 'reserved', status: 'ready', items: [{ serial_number: 1, quantity: 6 }] }];
  assert.throws(() => generatePackageContents({
    packages: [{ id: 'new', package_number: 2, town: 'Haifa', assigned_serials: [1] }],
    recipes: [{ group: 'assigned', number_count: 1, copies_each: 5 }],
    catalog: [catalog[0]],
    stock: { 1: { physicalAvailable: 10, available: 4 } },
    existingPackages,
    random: () => 0,
  }), /only 0 eligible numbers remain/);
});

test('paused numbers are not eligible for package recipes', () => {
  assert.throws(() => generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: [1] }],
    recipes: [{ group: 'assigned', number_count: 1, copies_each: 1 }],
    catalog: [{ serial: 1, product: { distribution_paused: true } }],
    stock: { 1: { physicalAvailable: 4, available: 4 } },
  }), /only 0 eligible numbers remain/);
});

test('legacy not-for-sale items are excluded from automatic package recipes', () => {
  assert.throws(() => generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: [1] }],
    recipes: [{ group: 'assigned', number_count: 1, copies_each: 1 }],
    catalog: [{ serial: 1, product: { not_for_sale: true } }],
    stock: { 1: { physicalAvailable: 4, available: 4 } },
  }), /only 0 eligible numbers remain/);
});

test('missing town assignments produce a setup error instead of a stock shortage', () => {
  assert.throws(() => generatePackageContents({
    packages: [{ id: 'p1', package_number: 1, town: 'Haifa', assigned_serials: townAssignments('Haifa', []) }],
    recipes: [{ group: 'assigned', number_count: 1, copies_each: 1 }],
    catalog,
    stock: {},
  }), /No town-assigned numbers are configured for package #1 \(Haifa\)/);
});
