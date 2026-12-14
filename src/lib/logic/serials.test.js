import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCatalog,
  collectionOf,
  collectionRangeLabel,
  compareIdentifiers,
  missingProductSerials,
  normalizeIdentifier,
  rangeIdentifiers,
  validateCollectionDefinition,
} from './serials.js';

const jokers = {
  id: 'joker',
  name: 'Joker',
  identifier_type: 'letters',
  identifier_from: 'A',
  identifier_to: 'P',
};

test('lettered collection builds and sorts A-P catalog identifiers after numeric IDs', () => {
  assert.deepEqual(rangeIdentifiers(jokers), 'ABCDEFGHIJKLMNOP'.split(''));
  const catalog = buildCatalog([
    { id: 'numbers', serial_from: 1, serial_to: 2 },
    jokers,
  ], [{ serial_number: 'a', name: 'Joker A' }]);
  assert.deepEqual(catalog.map((entry) => entry.serial), [1, 2, ...'ABCDEFGHIJKLMNOP']);
  assert.equal(catalog[2].product.name, 'Joker A');
  assert.equal(catalog[2].collection.id, 'joker');
  assert.equal(collectionOf('p', [jokers]).id, 'joker');
  assert.equal(collectionRangeLabel(jokers), 'A–P');
  assert.deepEqual(missingProductSerials([jokers], [{ serial_number: 'A' }]), 'BCDEFGHIJKLMNOP'.split(''));
});

test('identifier normalization and sorting preserve numeric compatibility', () => {
  assert.equal(normalizeIdentifier('12'), 12);
  assert.equal(normalizeIdentifier('a'), 'A');
  assert.equal(normalizeIdentifier('AA'), null);
  assert.deepEqual(['P', 10, 'A', 2].sort(compareIdentifiers), [2, 10, 'A', 'P']);
});

test('letter ranges validate overlaps independently of numeric ranges', () => {
  const numbers = { id: 'numbers', serial_from: 1, serial_to: 300 };
  assert.equal(validateCollectionDefinition({
    identifier_type: 'letters',
    identifier_from: 'A',
    identifier_to: 'P',
  }, [numbers]), null);
  assert.equal(validateCollectionDefinition({
    identifier_type: 'letters',
    identifier_from: 'H',
    identifier_to: 'Z',
  }, [jokers]).code, 'overlap');
  assert.equal(validateCollectionDefinition({
    identifier_type: 'letters',
    identifier_from: 'P',
    identifier_to: 'A',
  }, [] ).code, 'invalid');
});
