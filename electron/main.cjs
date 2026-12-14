const { app, BrowserWindow, dialog, ipcMain, safeStorage, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { randomUUID } = crypto;
const os = require('node:os');

let mainWindow = null;
let unsavedChanges = { dirty: false, lang: 'en' };

app.setName('Little Miss');
app.setPath('userData', path.join(app.getPath('appData'), 'Little Miss'));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('in-process-gpu');
app.commandLine.appendSwitch('disable-gpu-sandbox');

const TABLES = ['collections', 'products', 'otherProducts', 'otherProductOrders', 'printOrders', 'stores', 'towns', 'priceTiers', 'deliveries', 'sales', 'payments', 'returns', 'preorders', 'packageBatches', 'packages', 'expenses', 'documents'];
const EMPTY_DATA = () => Object.fromEntries([...TABLES, 'settings'].map((table) => [table, []]));
const storePath = () => path.join(app.getPath('userData'), 'data.json');
const uploadsPath = () => path.join(app.getPath('userData'), 'uploads');

ipcMain.on('unsaved-changes:update', (event, dirty, lang) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || typeof dirty !== 'boolean') return;
  unsavedChanges = { dirty, lang: lang === 'he' ? 'he' : 'en' };
});

async function migrateLegacyUserData() {
  const currentPath = storePath();
  const current = await readStore();
  const currentCount = TABLES.reduce((sum, table) => sum + current[table].length, 0);
  if (currentCount) return;

  const legacyDir = path.join(app.getPath('appData'), 'littlemiss');
  const legacyPath = path.join(legacyDir, 'data.json');
  if (path.resolve(legacyPath).toLowerCase() === path.resolve(currentPath).toLowerCase()) return;

  let legacy;
  try {
    legacy = JSON.parse(await fs.readFile(legacyPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const legacyCount = TABLES.reduce((sum, table) => sum + (Array.isArray(legacy[table]) ? legacy[table].length : 0), 0);
  if (!legacyCount) return;

  const fileIdMap = new Map();
  await fs.mkdir(uploadsPath(), { recursive: true });
  for (const [id, metadata] of Object.entries(legacy.files || {})) {
    const newId = current.files?.[id] ? randomUUID() : id;
    const extension = path.extname(metadata.filename || '');
    const filename = `${newId}${extension}`;
    await fs.copyFile(path.join(legacyDir, 'uploads', metadata.filename), path.join(uploadsPath(), filename));
    current.files = { ...current.files, [newId]: { ...metadata, filename } };
    fileIdMap.set(id, newId);
  }

  const rewriteRefs = (value) => {
    if (Array.isArray(value)) return value.map(rewriteRefs);
    if (!value || typeof value !== 'object') {
      if (typeof value !== 'string') return value;
      return value.replace(/local-file:([^/?#]+)/g, (reference, id) => `local-file:${fileIdMap.get(id) || id}`);
    }
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rewriteRefs(child)]));
  };
  const migrated = rewriteRefs(legacy);
  const existingSettings = new Map((current.settings || []).map((setting) => [setting.key, setting]));
  migrated.settings = [...(migrated.settings || []).filter((setting) => !existingSettings.has(setting.key)), ...existingSettings.values()];
  migrated.files = { ...(migrated.files || {}), ...(current.files || {}) };
  for (const table of TABLES) current[table] = Array.isArray(migrated[table]) ? migrated[table] : [];
  current.settings = migrated.settings;
  current.files = migrated.files;

  const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const currentExists = await fs.stat(currentPath).then(() => true, (error) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  if (currentExists) await fs.copyFile(currentPath, `${currentPath}.before-legacy-migration-${timestamp}`);
  await writeStore(current);
}

async function readStore() {
  try {
    const stored = JSON.parse(await fs.readFile(storePath(), 'utf8'));
    return { ...EMPTY_DATA(), ...stored };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return EMPTY_DATA();
  }
}

async function writeStore(data) {
  const target = storePath();
  const temporary = `${target}.tmp`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(temporary, JSON.stringify(data), 'utf8');
  await fs.rename(temporary, target);
}

let storeQueue = Promise.resolve();
function mutateStore(mutator) {
  const operation = storeQueue.then(async () => {
    const data = await readStore();
    const result = await mutator(data);
    await writeStore(data);
    return result;
  });
  storeQueue = operation.catch(() => {});
  return operation;
}

function assertTable(table) {
  if (![...TABLES, 'settings'].includes(table)) throw new Error('Unknown data table');
}

function createRecord(values) {
  return { ...values, id: values.id || randomUUID(), created_date: values.created_date || new Date().toISOString() };
}

ipcMain.handle('data:load-all', async () => {
  const data = await readStore();
  return Object.fromEntries(TABLES.map((table) => [table, data[table]]));
});

ipcMain.handle('data:load-settings', async () => (await readStore()).settings);

ipcMain.handle('data:import', async (_event, backup) => {
  if (backup?.version !== 1 || !Array.isArray(backup.settings)) throw new Error('Unsupported backup file');
  const optionalTables = new Set(['towns', 'packageBatches', 'packages', 'expenses', 'otherProducts', 'otherProductOrders', 'documents']);
  for (const table of TABLES) {
    if (!Array.isArray(backup[table]) && !optionalTables.has(table)) throw new Error('Backup is missing data tables');
  }
  return mutateStore(async (data) => {
    for (const table of TABLES) data[table] = backup[table] || [];
    data.settings = backup.settings;
    data.files = {};
    const fileRefs = new Map();
    await fs.mkdir(uploadsPath(), { recursive: true });
    for (const file of backup.files || []) {
      const id = randomUUID();
      const extension = path.extname(path.basename(file.name || '')).slice(0, 16);
      const filename = `${id}${extension}`;
      await fs.writeFile(path.join(uploadsPath(), filename), Buffer.from(file.data, 'base64'));
      data.files[id] = { filename, type: file.type || 'application/octet-stream' };
      fileRefs.set(file.ref, `local-file:${id}`);
    }
    const rewriteRefs = (value) => {
      if (Array.isArray(value)) return value.map(rewriteRefs);
      if (!value || typeof value !== 'object') {
        if (typeof value !== 'string') return value;
        return value.replace(/local-file:([^/?#]+)/g, (reference, id) => fileRefs.get(`local-file:${id}`) || reference);
      }
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rewriteRefs(child)]));
    };
    for (const table of TABLES) data[table] = rewriteRefs(data[table]);
    data.settings = rewriteRefs(data.settings);
    return true;
  });
});

ipcMain.handle('data:create', async (_event, table, values) => {
  assertTable(table);
  return mutateStore((data) => {
    const record = createRecord(values);
    data[table].push(record);
    return record;
  });
});

ipcMain.handle('data:bulk-create', async (_event, table, rows) => {
  assertTable(table);
  return mutateStore((data) => {
    const records = rows.map(createRecord);
    data[table].push(...records);
    return records;
  });
});

ipcMain.handle('data:update', async (_event, table, id, patch) => {
  assertTable(table);
  return mutateStore((data) => {
    const index = data[table].findIndex((record) => record.id === id);
    if (index < 0) throw new Error('Record not found');
    data[table][index] = { ...data[table][index], ...patch, id };
    return data[table][index];
  });
});

ipcMain.handle('data:remove', async (_event, table, id) => {
  assertTable(table);
  return mutateStore((data) => {
    data[table] = data[table].filter((record) => record.id !== id);
  });
});

ipcMain.handle('file:save', async (_event, { name, type, bytes }) => {
  const id = randomUUID();
  const extension = path.extname(path.basename(name || '')).slice(0, 16);
  const filename = `${id}${extension}`;
  await fs.mkdir(uploadsPath(), { recursive: true });
  await fs.writeFile(path.join(uploadsPath(), filename), Buffer.from(bytes));
  await mutateStore((data) => {
    data.files = { ...data.files, [id]: { filename, type: type || 'application/octet-stream' } };
  });
  return `local-file:${id}`;
});

ipcMain.handle('file:read', async (_event, fileRef) => {
  const id = String(fileRef).replace(/^local-file:/, '');
  const metadata = (await readStore()).files?.[id];
  if (!metadata) throw new Error('File not found');
  return { bytes: await fs.readFile(path.join(uploadsPath(), metadata.filename)), type: metadata.type, name: metadata.filename };
});

ipcMain.handle('file:read-path', async (_event, filePath) => {
  const target = String(filePath || '');
  const allowedExtensions = new Set(['.avif', '.bmp', '.gif', '.jpeg', '.jpg', '.pdf', '.png', '.svg', '.webp']);
  if (!path.isAbsolute(target) || !allowedExtensions.has(path.extname(target).toLowerCase())) {
    throw new Error('Only local image and PDF files can be previewed');
  }
  const details = await fs.stat(target);
  if (!details.isFile() || details.size > 50 * 1024 * 1024) throw new Error('The preview file is unavailable or exceeds 50 MB');
  const types = {
    '.avif': 'image/avif',
    '.bmp': 'image/bmp',
    '.gif': 'image/gif',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
  };
  return { bytes: await fs.readFile(target), type: types[path.extname(target).toLowerCase()] };
});

// ---- Documents: PDF rendering, digital signature API, Gmail. Secrets never leave this process. ----
const SECRET_NAMES = ['ypay_client_id', 'ypay_client_secret', 'gmail_app_password'];
const secretsPath = () => path.join(app.getPath('userData'), 'secrets.json');

async function readSecrets() {
  try {
    const raw = JSON.parse(await fs.readFile(secretsPath(), 'utf8'));
    const out = {};
    for (const name of SECRET_NAMES) {
      const entry = raw[name];
      if (!entry) continue;
      out[name] = entry.encrypted ? safeStorage.decryptString(Buffer.from(entry.value, 'base64')) : entry.value;
    }
    return out;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

async function writeSecret(name, value) {
  if (!SECRET_NAMES.includes(name)) throw new Error('Unknown secret');
  let raw = {};
  try {
    raw = JSON.parse(await fs.readFile(secretsPath(), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const encryptionAvailable = safeStorage.isEncryptionAvailable();
  if (!encryptionAvailable) throw new Error('Secure storage is unavailable; the secret was not saved.');
  if (encryptionAvailable) {
    for (const existingName of Object.keys(raw)) {
      const entry = raw[existingName];
      if (entry?.encrypted === false && typeof entry.value === 'string') {
        raw[existingName] = { encrypted: true, value: safeStorage.encryptString(entry.value).toString('base64') };
      }
    }
  }
  if (!value) delete raw[name];
  else raw[name] = { encrypted: true, value: safeStorage.encryptString(String(value)).toString('base64') };
  await fs.mkdir(path.dirname(secretsPath()), { recursive: true });
  await fs.writeFile(secretsPath(), JSON.stringify(raw), 'utf8');
}

ipcMain.handle('secrets:status', async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Unauthorized');
  const secrets = await readSecrets();
  return Object.fromEntries(SECRET_NAMES.map((name) => [name, !!secrets[name]]));
});
ipcMain.handle('secrets:set', async (event, name, value) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Unauthorized');
  await writeSecret(name, typeof value === 'string' ? value.trim() : '');
  return true;
});

const NETWORK_CODES = new Set([
  'ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNECTION', 'ESOCKET', 'EDNS', 'UND_ERR_CONNECT_TIMEOUT',
]);
function isNetworkError(error) {
  const code = error?.code || error?.cause?.code;
  if (code && NETWORK_CODES.has(code)) return true;
  return error?.name === 'TypeError' && /fetch failed/i.test(error.message || '');
}
const failure = (error) => ({ ok: false, network: isNetworkError(error), error: error?.message || String(error) });

async function renderPdf(html) {
  const file = path.join(os.tmpdir(), `littlemiss-doc-${randomUUID()}.html`);
  await fs.writeFile(file, html, 'utf8');
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await window.loadFile(file);
    return await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true });
  } finally {
    window.destroy();
    fs.rm(file, { force: true }).catch(() => {});
  }
}

async function documentPdf({ html, signedFileRef }) {
  if (signedFileRef) {
    const id = String(signedFileRef).replace(/^local-file:/, '');
    const metadata = (await readStore()).files?.[id];
    if (metadata) return Buffer.from(await fs.readFile(path.join(uploadsPath(), metadata.filename)));
  }
  return Buffer.from(await renderPdf(html));
}

ipcMain.handle('documents:save-pdf', async (event, payload) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Unauthorized');
  const safeName = String(payload.filename || 'document.pdf').replace(/[\\/:*?"<>|]/g, '_');
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath: safeName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (canceled || !filePath) return { ok: false, canceled: true };
  await fs.writeFile(filePath, await documentPdf(payload));
  return { ok: true, path: filePath };
});

ipcMain.handle('documents:print', async (_event, html) => {
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  const file = path.join(os.tmpdir(), `littlemiss-print-${randomUUID()}.html`);
  try {
    await fs.writeFile(file, html, 'utf8');
    await window.loadFile(file);
    return await new Promise((resolve) => window.webContents.print({ silent: false, printBackground: true }, (success, reason) => resolve({ ok: success, error: reason })));
  } finally {
    window.destroy();
    fs.rm(file, { force: true }).catch(() => {});
  }
});

const YPAY_API_BASE = 'https://ypay.co.il/api/v2/';

function ypayPdfUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !/(^|\.)ypay\.co\.il$/i.test(url.hostname)) {
    throw new Error('YPAY returned a PDF URL outside ypay.co.il.');
  }
  return url;
}

async function downloadYpayPdf(url) {
  const target = ypayPdfUrl(url);
  const response = await fetch(target, { signal: AbortSignal.timeout(60000), redirect: 'error' });
  if (!response.ok) throw new Error(`Could not download the YPAY PDF (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 5 || bytes.subarray(0, 5).toString() !== '%PDF-') {
    throw new Error('YPAY PDF download did not return a PDF file.');
  }
  return bytes;
}

ipcMain.handle('documents:ypay-create', async (event, { payload }) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Unauthorized');
  const { ypay_client_id: clientId, ypay_client_secret: clientSecret } = await readSecrets();
  if (!clientId || !clientSecret) return { ok: false, network: false, error: 'Save the YPAY client ID and client secret in Document settings first.' };
  let tokenResponse;
  try {
    tokenResponse = await fetch(`${YPAY_API_BASE}accessToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
      signal: AbortSignal.timeout(60000),
    });
  } catch (error) {
    return { ...failure(error), ambiguous: false };
  }
  if (!tokenResponse.ok) {
    const body = await tokenResponse.json().catch(() => ({}));
    return { ok: false, network: tokenResponse.status >= 500, ambiguous: false, error: `YPAY authentication failed (${body.responseCode || tokenResponse.status}): ${body.message || 'Check credentials and environment.'}` };
  }
  let tokenBody;
  try {
    tokenBody = await tokenResponse.json();
  } catch {
    return { ok: false, network: false, ambiguous: false, error: 'YPAY authentication returned an invalid response.' };
  }
  const token = tokenBody.access_token;
  if (!token) return { ok: false, network: false, ambiguous: false, error: 'YPAY authentication response did not include an access token.' };
  let response;
  try {
    response = await fetch(`${YPAY_API_BASE}document`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60000),
    });
  } catch (error) {
    return { ok: false, network: false, ambiguous: true, error: `YPAY may have received this document request. Check the YPAY account before retrying to avoid issuing a duplicate. (${error.message || String(error)})` };
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.responseCode !== 1 || !result.serialNumber || !result.url) {
    const ambiguous = response.ok || response.status >= 500;
    return {
      ok: false, network: ambiguous, ambiguous,
      error: `YPAY document creation failed (${result.responseCode || response.status}): ${result.message || 'Unexpected response.'}`,
    };
  }
  let financials = {};
  let financialsError = '';
  try {
    const dataResponse = await fetch(`${YPAY_API_BASE}document/getData`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ docType: payload.docType, serialNumber: result.serialNumber }),
      signal: AbortSignal.timeout(60000),
    });
    if (dataResponse.ok) {
      const official = await dataResponse.json();
      financials = {
        ...(official.totalBefore != null && official.totalBefore !== '' && Number.isFinite(Number(official.totalBefore)) ? { subtotal: Number(official.totalBefore) } : {}),
        ...(official.vat != null && official.vat !== '' && Number.isFinite(Number(official.vat)) ? { vat_amount: Number(official.vat) } : {}),
        ...(official.total != null && official.total !== '' && Number.isFinite(Number(official.total)) ? { total: Number(official.total) } : {}),
      };
    } else {
      financialsError = `YPAY issued the document, but financial reconciliation failed (${dataResponse.status}).`;
    }
  } catch (error) {
    financialsError = `YPAY issued the document, but financial reconciliation failed: ${error.message || String(error)}`;
  }
  try {
    const bytes = await downloadYpayPdf(result.url);
    return { ok: true, serialNumber: String(result.serialNumber), url: result.url, bytes, financials, financialsError };
  } catch (error) {
    return { ok: true, serialNumber: String(result.serialNumber), url: result.url, downloadPending: true, downloadError: error.message, financials, financialsError };
  }
});

ipcMain.handle('documents:ypay-download', async (event, url) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Unauthorized');
  try {
    return { ok: true, bytes: await downloadYpayPdf(url) };
  } catch (error) {
    return failure(error);
  }
});

ipcMain.handle('documents:ypay-link', async (event, payload) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Unauthorized');
  const { ypay_client_id: clientId, ypay_client_secret: clientSecret } = await readSecrets();
  if (!clientId || !clientSecret) return { ok: false, network: false, error: 'Save the YPAY client ID and client secret in Document settings first.' };
  let tokenResponse;
  try {
    tokenResponse = await fetch(`${YPAY_API_BASE}accessToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
      signal: AbortSignal.timeout(60000),
    });
  } catch (error) {
    return failure(error);
  }
  if (!tokenResponse.ok) {
    const body = await tokenResponse.json().catch(() => ({}));
    return { ok: false, network: tokenResponse.status >= 500, error: `YPAY authentication failed (${body.responseCode || tokenResponse.status}): ${body.message || 'Check credentials.'}` };
  }
  let tokenBody;
  try {
    tokenBody = await tokenResponse.json();
  } catch {
    return { ok: false, network: false, error: 'YPAY authentication returned an invalid response.' };
  }
  const token = tokenBody.access_token;
  if (!token) return { ok: false, network: false, error: 'YPAY authentication response did not include an access token.' };
  try {
    const response = await fetch(`${YPAY_API_BASE}document/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.responseCode !== 1) {
      return { ok: false, network: response.status >= 500, error: `YPAY could not link the receipt (${result.responseCode || response.status}): ${result.message || 'Unexpected response.'}` };
    }
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
});

ipcMain.handle('documents:email', async (_event, { from, to, subject, body, filename, html, signedFileRef }) => {
  try {
    const { gmail_app_password: password } = await readSecrets();
    if (!from || !password) return { ok: false, network: false, error: 'Gmail is not configured (address and app password).' };
    if (!to) return { ok: false, network: false, error: 'The customer has no e-mail address.' };
    const nodemailer = require('nodemailer');
    const attachment = await documentPdf({ html, signedFileRef });
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: from, pass: password },
      connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 40000,
    });
    await transport.sendMail({ from, to, subject, text: body, attachments: [{ filename, content: attachment, contentType: 'application/pdf' }] });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
});

function isAllowedLocalUrl(value) {
  try {
    const target = new URL(value);
    if (target.protocol === 'blob:' || target.protocol === 'data:' || target.protocol === 'file:') return true;
    if (!process.env.VITE_DEV_SERVER_URL) return false;
    const devServer = new URL(process.env.VITE_DEV_SERVER_URL);
    return target.hostname === devServer.hostname && target.port === devServer.port;
  } catch {
    return false;
  }
}

async function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 650,
    icon: path.join(__dirname, '..', process.env.VITE_DEV_SERVER_URL ? 'public' : 'dist', 'app-icon.ico'),
    backgroundColor: '#f7f4f2',
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow = window;
  let closePromptOpen = false;
  let allowClose = false;
  window.on('close', (event) => {
    if (allowClose || !unsavedChanges.dirty) return;
    event.preventDefault();
    if (closePromptOpen) return;
    closePromptOpen = true;
    const hebrew = unsavedChanges.lang === 'he';
    dialog.showMessageBox(window, {
      type: 'warning',
      title: hebrew ? 'שינויים שלא נשמרו' : 'Unsaved changes',
      message: hebrew ? 'יש שינויים שלא נשמרו.' : 'You have unsaved changes.',
      detail: hebrew ? 'האם לצאת בלי לשמור את השינויים?' : 'Leave without saving your changes?',
      buttons: hebrew ? ['להישאר', 'לצאת בלי לשמור'] : ['Stay', 'Leave without saving'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    }).then(({ response }) => {
      closePromptOpen = false;
      if (response === 1) {
        allowClose = true;
        window.close();
      }
    }).catch((error) => {
      closePromptOpen = false;
      console.error('Could not show unsaved changes prompt:', error);
    });
  });
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, target) => {
    if (!isAllowedLocalUrl(target)) event.preventDefault();
  });
  window.webContents.once('did-finish-load', () => {
    window.show();
  });
  window.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      dialog.showErrorBox('Little Miss could not load', `${description}\n${url}`);
      window.show();
    }
  });
  if (process.env.VITE_DEV_SERVER_URL) {
    await window.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    await window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowedLocalUrl(details.url) });
  });
  return migrateLegacyUserData().then(createWindow);
}).catch((error) => {
  const details = error?.stack || error?.message || String(error);
  console.error('Little Miss startup failed:', details);
  dialog.showErrorBox('Little Miss could not start', details);
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});