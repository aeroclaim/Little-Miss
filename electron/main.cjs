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
const SECRET_NAMES = ['docusign_private_key', 'gmail_app_password'];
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
  if (!value) delete raw[name];
  else if (safeStorage.isEncryptionAvailable()) raw[name] = { encrypted: true, value: safeStorage.encryptString(String(value)).toString('base64') };
  else raw[name] = { encrypted: false, value: String(value) };
  await fs.mkdir(path.dirname(secretsPath()), { recursive: true });
  await fs.writeFile(secretsPath(), JSON.stringify(raw), 'utf8');
}

ipcMain.handle('secrets:status', async () => {
  const secrets = await readSecrets();
  return Object.fromEntries(SECRET_NAMES.map((name) => [name, !!secrets[name]]));
});
ipcMain.handle('secrets:set', async (_event, name, value) => {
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

// DocuSign: JWT Grant login, then an embedded-signing envelope that the owner signs in a window.
const SIGN_RETURN_URL = 'https://littlemiss.invalid/docusign-return';
const base64Url = (input) => Buffer.from(input).toString('base64url');

class SignError extends Error {
  constructor(message, network = false) {
    super(message);
    this.network = network;
  }
}

async function docusignJson(url, options, what) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(60000) });
  if (!response.ok) {
    const text = (await response.text()).slice(0, 400);
    throw new SignError(`DocuSign ${what} failed (${response.status}): ${text}`, response.status >= 500);
  }
  return response;
}

async function docusignLogin({ integrationKey, userId, accountId, environment }, privateKey) {
  const authHost = environment === 'production' ? 'account.docusign.com' : 'account-d.docusign.com';
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64Url(JSON.stringify({ iss: integrationKey, sub: userId, aud: authHost, iat: now, exp: now + 3600, scope: 'signature impersonation' }))}`;
  let signature;
  try {
    signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url');
  } catch {
    throw new SignError('The DocuSign private key is not a valid RSA key (PEM).');
  }
  const tokenResponse = await fetch(`https://${authHost}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(60000),
  });
  if (!tokenResponse.ok) {
    const body = await tokenResponse.json().catch(() => ({}));
    if (body.error === 'consent_required') {
      const consent = `https://${authHost}/oauth/auth?response_type=code&scope=signature%20impersonation&client_id=${encodeURIComponent(integrationKey)}&redirect_uri=${encodeURIComponent('https://developers.docusign.com/platform/auth/consent')}`;
      throw new SignError(`DocuSign consent is required. Open this link once while logged in to DocuSign and click Accept: ${consent}`);
    }
    throw new SignError(`DocuSign login failed (${tokenResponse.status}): ${body.error || ''} ${body.error_description || ''}`.trim(), tokenResponse.status >= 500);
  }
  const { access_token: token } = await tokenResponse.json();
  const info = await (await docusignJson(`https://${authHost}/oauth/userinfo`, { headers: { Authorization: `Bearer ${token}` } }, 'account lookup')).json();
  const account = (info.accounts || []).find((entry) => entry.account_id === accountId);
  if (!account) throw new SignError('The DocuSign API Account ID does not belong to this user.');
  return { token, base: `${account.base_uri}/restapi/v2.1/accounts/${accountId}` };
}

function collectSigningResult(url) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 1100, height: 850, title: 'DocuSign', autoHideMenuBar: true, parent: mainWindow || undefined, modal: !!mainWindow,
      webPreferences: { partition: 'docusign-signing', sandbox: true, nodeIntegration: false, contextIsolation: true },
    });
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
      if (!win.isDestroyed()) win.destroy();
    };
    const intercept = (event, target) => {
      if (!target.startsWith(SIGN_RETURN_URL)) return;
      event.preventDefault();
      finish(new URL(target).searchParams.get('event') || 'unknown');
    };
    win.webContents.on('will-redirect', intercept);
    win.webContents.on('will-navigate', intercept);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => finish('closed'));
    win.loadURL(url).catch(() => finish('load_failed'));
  });
}

ipcMain.handle('documents:sign', async (_event, { html, filename, documentNumber, documentLabel, docusign }) => {
  try {
    const { docusign_private_key: privateKey } = await readSecrets();
    const { integrationKey, userId, accountId, signerEmail, signerName } = docusign || {};
    if (!integrationKey || !userId || !accountId || !privateKey) return { ok: false, network: false, error: 'DocuSign is not configured (integration key, user ID, account ID and private key).' };
    if (!signerEmail) return { ok: false, network: false, error: 'Set the signer e-mail (the Gmail address) in the document settings.' };
    const pdf = Buffer.from(await renderPdf(html));
    const { token, base } = await docusignLogin(docusign, privateKey);
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const signer = { email: signerEmail, name: signerName || signerEmail, recipientId: '1', clientUserId: '1000' };
    const envelope = await (await docusignJson(`${base}/envelopes`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        emailSubject: `${documentLabel} ${documentNumber}`,
        status: 'sent',
        documents: [{ documentBase64: pdf.toString('base64'), name: filename, fileExtension: 'pdf', documentId: '1' }],
        recipients: {
          signers: [{
            ...signer,
            tabs: { signHereTabs: [{ anchorString: '/lmsign/', anchorUnits: 'pixels', anchorXOffset: '-40', anchorYOffset: '-10', documentId: '1' }] },
          }],
        },
      }),
    }, 'envelope creation')).json();
    const view = await (await docusignJson(`${base}/envelopes/${envelope.envelopeId}/views/recipient`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ returnUrl: SIGN_RETURN_URL, authenticationMethod: 'none', email: signer.email, userName: signer.name, clientUserId: signer.clientUserId }),
    }, 'signing session')).json();
    const outcome = await collectSigningResult(view.url);
    if (outcome !== 'signing_complete') {
      return { ok: false, network: false, error: outcome === 'closed' ? 'Signing was cancelled.' : `Signing was not completed (${outcome}).` };
    }
    const signed = await docusignJson(`${base}/envelopes/${envelope.envelopeId}/documents/combined`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/pdf' } }, 'signed document download');
    return { ok: true, bytes: Buffer.from(await signed.arrayBuffer()) };
  } catch (error) {
    if (error instanceof SignError) return { ok: false, network: error.network, error: error.message };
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