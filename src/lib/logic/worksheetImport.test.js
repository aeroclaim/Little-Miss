import assert from 'node:assert/strict';
import test from 'node:test';
import { parseItemWorksheetRows } from './worksheetImport.js';

const entries = [
  { serial: 12 },
  { serial: 24 },
];

test('worksheet import detects item and amount headers and adds duplicate rows', () => {
  const result = parseItemWorksheetRows([
    ['Item no.', 'Amount'],
    [12, 4],
    [24, 3],
    [12, 2],
  ], entries);

  assert.deepEqual(result.quantities, { 12: 6, 24: 3 });
  assert.equal(result.importedRows, 3);
  assert.deepEqual(result.unknownIdentifiers, []);
});

test('worksheet import detects Hebrew headings and reports unavailable items', () => {
  const result = parseItemWorksheetRows([
    ['כמות', 'מספר פריט'],
    [2, 12],
    [5, 999],
  ], entries);

  assert.deepEqual(result.quantities, { 12: 2 });
  assert.deepEqual(result.unknownIdentifiers, ['999']);
});

test('worksheet import rejects ambiguous columns and invalid quantities', () => {
  assert.throws(() => parseItemWorksheetRows([
    ['Column A', 'Column B'],
    [12, 24],
  ], entries), /Could not identify|Could not determine/);

  assert.throws(() => parseItemWorksheetRows([
    ['Item no.', 'Amount'],
    [12, 'three'],
  ], entries), /Invalid whole-number quantity/);
});
