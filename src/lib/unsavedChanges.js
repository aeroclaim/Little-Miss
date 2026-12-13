const changes = new Map();

function syncUnsavedChanges() {
  const dirty = changes.size > 0;
  const lang = changes.values().next().value || 'en';
  window.littlemissDesktop?.setUnsavedChanges(dirty, lang);
  window.dispatchEvent(new CustomEvent('littlemiss:unsavedchanges', { detail: { dirty, lang } }));
}

export function updateUnsavedChange(id, dirty, lang = 'en') {
  if (dirty) changes.set(id, lang);
  else changes.delete(id);
  syncUnsavedChanges();
}

export function hasUnsavedChanges() {
  return changes.size > 0;
}

export function currentUnsavedChangesLanguage() {
  return changes.values().next().value || 'en';
}
