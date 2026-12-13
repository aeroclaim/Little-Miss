// Numeric notebook serials and alphabetic item identifiers share the catalog workflows.
export const UNNUMBERED_NOTEBOOK_ID = 'UNNUMBERED_NOTEBOOKS';

export function isUnnumberedNotebook(value) {
  return String(value ?? '').trim().toUpperCase() === UNNUMBERED_NOTEBOOK_ID;
}

export const TONES = [
  { key: 'rose', he: 'ורוד', en: 'Rose', bg: '#FBD5E0', fg: '#8E1F4A' },
  { key: 'lavender', he: 'סגול', en: 'Lavender', bg: '#E3D5F7', fg: '#5B2E91' },
  { key: 'mint', he: 'ירוק', en: 'Mint', bg: '#CDEBDC', fg: '#1F6B4A' },
  { key: 'sunshine', he: 'צהוב', en: 'Sunshine', bg: '#FDEBB8', fg: '#7A5A00' },
  { key: 'sky', he: 'כחול', en: 'Sky', bg: '#CFE5F8', fg: '#1D5A8C' },
  { key: 'peach', he: 'אפרסק', en: 'Peach', bg: '#FBD9C4', fg: '#9A4B1B' },
  { key: 'lime', he: 'ליים', en: 'Lime', bg: '#DCEBC0', fg: '#4B6B14' },
  { key: 'lilac', he: 'לילך', en: 'Lilac', bg: '#F2D2EE', fg: '#8A2F7F' },
];
export const NEUTRAL_TONE = { bg: '#ECE9F2', fg: '#5C5870' };

export function toneFromColor(value) {
  const match = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(String(value || '').trim());
  if (!match) return null;
  const digits = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join('') : match[1];
  const channels = [0, 2, 4].map((index) => parseInt(digits.slice(index, index + 2), 16) / 255);
  const luminance = channels.reduce((sum, channel, index) => {
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / 0.05;
  return {
    bg: `#${digits.toUpperCase()}`,
    fg: whiteContrast > darkContrast ? '#FFFFFF' : '#201B2C',
  };
}

export function rgbFromHex(value) {
  const tone = toneFromColor(value);
  if (!tone) return null;
  const hex = tone.bg.slice(1);
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

export function rangeSerials(from, to) {
  const a = Number(from);
  const b = Number(to);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a) return [];
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

export function normalizeIdentifier(value) {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? value : null;
  const text = String(value ?? '').trim();
  if (isUnnumberedNotebook(text)) return UNNUMBERED_NOTEBOOK_ID;
  if (/^[1-9]\d*$/.test(text)) return Number(text);
  if (/^[a-z]$/i.test(text)) return text.toUpperCase();
  return null;
}

/** @param {string|number} left @param {string|number} right */
export function compareIdentifiers(left, right) {
  const a = normalizeIdentifier(left);
  const b = normalizeIdentifier(right);
  if (a === UNNUMBERED_NOTEBOOK_ID) return b === UNNUMBERED_NOTEBOOK_ID ? 0 : 1;
  if (b === UNNUMBERED_NOTEBOOK_ID) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'number') return -1;
  if (typeof b === 'number') return 1;
  return String(a || '').localeCompare(String(b || ''), 'en');
}

export function isLetterCollection(collection) {
  return collection?.identifier_type === 'letters';
}

export function collectionRange(collection) {
  if (isLetterCollection(collection)) {
    return [String(collection.identifier_from || '').toUpperCase(), String(collection.identifier_to || '').toUpperCase()];
  }
  return [Number(collection?.serial_from), Number(collection?.serial_to)];
}

export function collectionRangeLabel(collection) {
  const [from, to] = collectionRange(collection);
  return `${from}–${to}`;
}

/** @returns {(number|string)[]} */
export function rangeIdentifiers(collection) {
  if (!isLetterCollection(collection)) return rangeSerials(collection?.serial_from, collection?.serial_to);
  const from = String(collection.identifier_from || '').toUpperCase();
  const to = String(collection.identifier_to || '').toUpperCase();
  if (!/^[A-Z]$/.test(from) || !/^[A-Z]$/.test(to) || from > to) return [];
  return Array.from({ length: to.charCodeAt(0) - from.charCodeAt(0) + 1 }, (_, index) =>
    String.fromCharCode(from.charCodeAt(0) + index)
  );
}

export function sortCollections(collections = []) {
  return [...collections].sort((x, y) => {
    const typeOrder = Number(isLetterCollection(x)) - Number(isLetterCollection(y));
    if (typeOrder) return typeOrder;
    return compareIdentifiers(collectionRange(x)[0], collectionRange(y)[0]);
  });
}

export function collectionOf(serial, collections) {
  const identifier = normalizeIdentifier(serial);
  if (identifier === null) return null;
  return collections.find((collection) => {
    if (isLetterCollection(collection) !== (typeof identifier === 'string')) return false;
    if (typeof identifier === 'string') {
      const from = String(collection.identifier_from || '').toUpperCase();
      const to = String(collection.identifier_to || '').toUpperCase();
      return identifier >= from && identifier <= to;
    }
    return identifier >= Number(collection.serial_from) && identifier <= Number(collection.serial_to);
  }) || null;
}

export function toneOf(collection, sortedCollections) {
  if (!collection) return NEUTRAL_TONE;
  const chosenTone = TONES.find((tone) => tone.key === collection.tone);
  if (chosenTone) return chosenTone;
  const customTone = toneFromColor(collection.tone);
  if (customTone) return customTone;
  const idx = sortedCollections.findIndex((c) => c.id === collection.id);
  return idx < 0 ? NEUTRAL_TONE : TONES[idx % TONES.length];
}

// Returns null when the range is fine, otherwise { code: 'invalid' | 'overlap', with? }
export function validateCollectionRange({ serial_from, serial_to }, collections, ignoreId) {
  return validateCollectionDefinition({ identifier_type: 'numbers', serial_from, serial_to }, collections, ignoreId);
}

export function validateCollectionDefinition(collection, collections, ignoreId) {
  const letters = isLetterCollection(collection);
  if (letters) {
    const from = String(collection.identifier_from || '').trim().toUpperCase();
    const to = String(collection.identifier_to || '').trim().toUpperCase();
    if (!/^[A-Z]$/.test(from) || !/^[A-Z]$/.test(to) || from > to) return { code: 'invalid' };
    const clash = collections.find((other) => {
      if (other.id === ignoreId || !isLetterCollection(other)) return false;
      const otherFrom = String(other.identifier_from || '').toUpperCase();
      const otherTo = String(other.identifier_to || '').toUpperCase();
      return from <= otherTo && to >= otherFrom;
    });
    return clash ? { code: 'overlap', with: clash } : null;
  }
  const from = Number(collection.serial_from);
  const to = Number(collection.serial_to);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return { code: 'invalid' };
  const clash = collections.find((other) => {
    if (other.id === ignoreId || isLetterCollection(other)) return false;
    return from <= Number(other.serial_to) && to >= Number(other.serial_from);
  });
  return clash ? { code: 'overlap', with: clash } : null;
}

/** @returns {(number|string)[]} */
export function collectionIdentifiers(collection) {
  return rangeIdentifiers(collection);
}

// Every serial that exists in the catalog: all collection ranges + any product record.
export function buildCatalog(collections = [], products = []) {
  const sorted = sortCollections(collections);
  const productBySerial = new Map(products.map((product) => [normalizeIdentifier(product.serial_number), product]));
  const serials = new Set(products.map((product) => normalizeIdentifier(product.serial_number)).filter((serial) => serial !== null));
  for (const collection of sorted) for (const identifier of rangeIdentifiers(collection)) serials.add(identifier);
  return [...serials]
    .sort(compareIdentifiers)
    .map((serial) => ({ serial, product: productBySerial.get(serial) || null, collection: collectionOf(serial, sorted) }));
}

export function missingProductSerials(collections = [], products = []) {
  const have = new Set(products.map((product) => normalizeIdentifier(product.serial_number)));
  const out = [];
  for (const collection of collections) {
    for (const identifier of rangeIdentifiers(collection)) if (!have.has(identifier)) out.push(identifier);
  }
  return out;
}

export function collectionLabel(collection, lang = 'he') {
  if (!collection) return lang === 'en' ? 'Uncategorized' : 'ללא אוסף';
  return lang === 'en' ? collection.name_en || collection.name : collection.name;
}

export function productLabel(entry, lang = 'he') {
  const p = entry?.product;
  if (!p) return '';
  return (lang === 'en' ? p.name_en || p.name : p.name || p.name_en) || '';
}