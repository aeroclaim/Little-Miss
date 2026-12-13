import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createPackageWorkbook, createPackageWorksheetXml } from './packageSpreadsheet.js';

const headers = {
  packageNumber: 'Package number',
  town: 'Town',
  serialNumbers: 'Item numbers',
  copiesEach: 'Copies each',
  totalUnits: 'Total items',
};

test('package workbook separates quantity groups and merges package columns', () => {
  const bytes = createPackageWorkbook([
    {
      package_number: 7,
      town: 'Haifa',
      total_units: 9,
      items: [
        { serial_number: 14, quantity: 1 },
        { serial_number: 2, quantity: 4 },
        { serial_number: 8, quantity: 4 },
      ],
    },
  ], headers);
  const files = unzipSync(bytes);
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);

  assert.ok(files['[Content_Types].xml']);
  assert.ok(files['xl/workbook.xml']);
  assert.match(sheet, /<c r="C2" t="inlineStr"><is><t xml:space="preserve">2, 8<\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="D2"><v>4<\/v><\/c>/);
  assert.match(sheet, /<c r="C3" t="inlineStr"><is><t xml:space="preserve">14<\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="E2"><v>9<\/v><\/c>/);
  assert.match(sheet, /<c r="A3" t="inlineStr"><is><t xml:space="preserve"><\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="B3" t="inlineStr"><is><t xml:space="preserve"><\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="E3" t="inlineStr"><is><t xml:space="preserve"><\/t><\/is><\/c>/);
  assert.match(sheet, /<mergeCell ref="A2:A3"\/>/);
  assert.match(sheet, /<mergeCell ref="B2:B3"\/>/);
  assert.match(sheet, /<mergeCell ref="E2:E3"\/>/);
});

test('package workbook uses one row for a package without generated contents', () => {
  const worksheet = createPackageWorksheetXml([{
    package_number: 3,
    town: 'Tel Aviv',
    total_units: 0,
    items: [],
  }], headers);

  assert.match(worksheet, /<c r="A2"><v>3<\/v><\/c>/);
  assert.match(worksheet, /<c r="B2" t="inlineStr"><is><t xml:space="preserve">Tel Aviv<\/t><\/is><\/c>/);
  assert.match(worksheet, /<c r="E2"><v>0<\/v><\/c>/);
  assert.doesNotMatch(worksheet, /<mergeCells/);
});
