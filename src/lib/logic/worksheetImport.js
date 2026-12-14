function normalizeHeader(value) {
  return String(value ?? '').trim().toLocaleLowerCase().replace(/[\s._#'’"()/\\-]+/g, '');
}

function headerKind(value) {
  const header = normalizeHeader(value);
  if (/^(itemno|itemnumber|serialno|serialnumber|notebookno|notebooknumber|number|no|item|serial|notebook|product|sku|code|מספר|מספרפריט|מספרמחברת|פריט|מחברת|מקט)$/.test(header)) {
    return 'identifier';
  }
  if (/^(qty|quantity|amount|copies|units|count|ready|returned|delivered|כמות|יחידות|עותקים|מלאי|מוכן|הוחזרו|נמכרו)$/.test(header)) {
    return 'quantity';
  }
  return null;
}

function identifierKey(value) {
  return String(value ?? '').trim().toLocaleLowerCase();
}

function entryIdentity(entry) {
  const key = String(entry.key ?? entry.serial ?? entry.id ?? '');
  const aliases = [key, entry.serial, entry.sku, entry.name, entry.name_en, ...(entry.aliases || [])]
    .filter((alias) => alias !== undefined && alias !== null && String(alias).trim());
  return { key, aliases };
}

function resolveColumns(rows, entries) {
  const lookup = new Map();
  for (const entry of entries) {
    const identity = entryIdentity(entry);
    for (const alias of identity.aliases) {
      const key = identifierKey(alias);
      if (!lookup.has(key)) lookup.set(key, identity.key);
    }
  }

  const headerRowIndex = rows.slice(0, 10).findIndex((row) =>
    Array.isArray(row) && row.some((cell) => headerKind(cell) === 'identifier') &&
    row.some((cell) => headerKind(cell) === 'quantity')
  );
  if (headerRowIndex >= 0) {
    const header = rows[headerRowIndex];
    const identifierColumn = header.findIndex((cell) => headerKind(cell) === 'identifier');
    const quantityColumn = header.findIndex((cell) => headerKind(cell) === 'quantity');
    return {
      headerRowIndex,
      identifierColumn,
      quantityColumn,
      identifierTitle: String(header[identifierColumn] || ''),
      quantityTitle: String(header[quantityColumn] || ''),
      lookup,
    };
  }

  const candidateRows = rows.slice(0, 20);
  const columnCount = Math.max(0, ...candidateRows.map((row) => Array.isArray(row) ? row.length : 0));
  const populatedColumns = Array.from({ length: columnCount }, (_, column) => column)
    .filter((column) => candidateRows.some((row) => String(row?.[column] ?? '').trim()));
  if (populatedColumns.length !== 2) {
    throw new Error('Could not identify the item-number and quantity columns. Add clear column headings such as “Item no.” and “Amount”.');
  }

  const matchScore = (column) => candidateRows.reduce((score, row) =>
    score + (lookup.has(identifierKey(row?.[column])) ? 1 : 0), 0);
  const scores = populatedColumns.map(matchScore);
  if (scores[0] === scores[1]) {
    throw new Error('Could not determine which column contains item numbers. Add an “Item no.” or “Quantity” heading.');
  }
  const identifierColumn = scores[0] > scores[1] ? populatedColumns[0] : populatedColumns[1];
  const quantityColumn = populatedColumns.find((column) => column !== identifierColumn);
  return {
    headerRowIndex: -1,
    identifierColumn,
    quantityColumn,
    identifierTitle: `Column ${identifierColumn + 1}`,
    quantityTitle: `Column ${quantityColumn + 1}`,
    lookup,
  };
}

export function parseItemWorksheetRows(rows, entries) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('The worksheet is empty.');
  const columns = resolveColumns(rows, entries);
  const quantities = {};
  const unknownIdentifiers = new Set();
  let importedRows = 0;
  for (let index = columns.headerRowIndex + 1; index < rows.length; index += 1) {
    const row = rows[index];
    if (!Array.isArray(row)) continue;
    const rawIdentifier = row[columns.identifierColumn];
    const rawQuantity = row[columns.quantityColumn];
    if (!String(rawIdentifier ?? '').trim() && !String(rawQuantity ?? '').trim()) continue;
    const key = columns.lookup.get(identifierKey(rawIdentifier));
    if (!key) {
      unknownIdentifiers.add(String(rawIdentifier ?? '').trim() || `row ${index + 1}`);
      continue;
    }
    const numericQuantity = typeof rawQuantity === 'number'
      ? rawQuantity
      : Number(String(rawQuantity ?? '').replace(/[,\s]/g, ''));
    if (!Number.isInteger(numericQuantity) || numericQuantity < 0) {
      throw new Error(`Invalid whole-number quantity on worksheet row ${index + 1}.`);
    }
    if (numericQuantity === 0) continue;
    quantities[key] = (quantities[key] || 0) + numericQuantity;
    importedRows += 1;
  }
  if (!importedRows) throw new Error('No matching items with a positive quantity were found in the worksheet.');
  return {
    quantities,
    importedRows,
    unknownIdentifiers: [...unknownIdentifiers],
    identifierTitle: columns.identifierTitle,
    quantityTitle: columns.quantityTitle,
  };
}

export async function readItemWorksheet(file, entries) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) throw new Error('The worksheet file contains no sheets.');
  const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '', raw: true });
  return parseItemWorksheetRows(rows, entries);
}
