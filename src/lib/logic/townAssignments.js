import { compareIdentifiers, normalizeIdentifier } from './serials.js';

export function balanceTownAssignments({ towns = [], serials = [], targetRatio = 0.6 }) {
  const identifiers = [...new Set(serials.map(normalizeIdentifier).filter((serial) => serial !== null))]
    .sort(compareIdentifiers);
  const identifierOrder = new Map(identifiers.map((serial, index) => [serial, index]));
  const ratio = Math.min(1, Math.max(0, Number(targetRatio) || 0));
  const targetPerTown = Math.ceil(identifiers.length * ratio);
  const identifierSet = new Set(identifiers);
  const rows = towns
    .map((town) => ({
      name: String(town.name || '').trim(),
      assignments: new Set((town.assigned_serials || []).map(normalizeIdentifier).filter((serial) => serial !== null)),
    }))
    .filter((town) => town.name)
    .sort((a, b) => a.name.localeCompare(b.name));
  const townCounts = new Map(identifiers.map((serial) => [
    serial,
    rows.reduce((count, town) => count + Number(town.assignments.has(serial)), 0),
  ]));
  const addedByTown = Object.fromEntries(rows.map((town) => [town.name, 0]));
  const needs = rows.map((town) => Math.max(
    0,
    targetPerTown - [...town.assignments].filter((serial) => identifierSet.has(serial)).length
  ));

  while (needs.some((need) => need > 0)) {
    let progressed = false;
    for (let townIndex = 0; townIndex < rows.length; townIndex += 1) {
      if (needs[townIndex] <= 0) continue;
      const town = rows[townIndex];
      const offset = identifiers.length ? (townIndex * Math.max(1, targetPerTown)) % identifiers.length : 0;
      const candidate = identifiers
        .filter((serial) => !town.assignments.has(serial))
        .sort((a, b) => townCounts.get(a) - townCounts.get(b) ||
          ((identifierOrder.get(a) - offset + identifiers.length) % identifiers.length) -
          ((identifierOrder.get(b) - offset + identifiers.length) % identifiers.length))[0];
      if (candidate === undefined) continue;
      town.assignments.add(candidate);
      townCounts.set(candidate, townCounts.get(candidate) + 1);
      needs[townIndex] -= 1;
      addedByTown[town.name] += 1;
      progressed = true;
    }
    if (!progressed) break;
  }

  return {
    assignments: Object.fromEntries(rows.map((town) => [
      town.name,
      [...town.assignments].sort(compareIdentifiers),
    ])),
    addedByTown,
    targetPerTown,
    itemTownCounts: Object.fromEntries(townCounts),
  };
}
