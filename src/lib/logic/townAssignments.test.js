import assert from 'node:assert/strict';
import test from 'node:test';
import { balanceTownAssignments } from './townAssignments.js';

test('balances every town to the requested share while spreading items evenly', () => {
  const result = balanceTownAssignments({
    towns: [{ name: 'C' }, { name: 'A' }, { name: 'B' }, { name: 'D' }],
    serials: [1, 2, 3, 4, 5],
    targetRatio: 0.6,
  });

  assert.equal(result.targetPerTown, 3);
  assert.deepEqual(Object.values(result.assignments).map((items) => items.length), [3, 3, 3, 3]);
  assert.deepEqual(Object.values(result.itemTownCounts).sort((a, b) => a - b), [2, 2, 2, 3, 3]);
});

test('preserves existing assignments and never removes town assignments above target', () => {
  const result = balanceTownAssignments({
    towns: [
      { name: 'A', assigned_serials: [1, 2, 3, 4] },
      { name: 'B', assigned_serials: [1, 2] },
    ],
    serials: [1, 2, 3, 4, 5],
    targetRatio: 0.6,
  });

  assert.deepEqual(result.assignments.A, [1, 2, 3, 4]);
  assert.equal(result.assignments.B.length, 3);
  assert.equal(result.addedByTown.A, 0);
  assert.equal(result.addedByTown.B, 1);
});

test('keeps lettered identifiers and unknown existing identifiers intact', () => {
  const result = balanceTownAssignments({
    towns: [{ name: 'A', assigned_serials: ['B', 'Z'] }],
    serials: ['a', 'b', 'c'],
    targetRatio: 1,
  });

  assert.deepEqual(result.assignments.A, ['A', 'B', 'C', 'Z']);
});
