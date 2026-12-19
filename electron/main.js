'use strict';
const { app, BrowserWindow, ipcMain, dialog, net, safeStorage, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createServices, PUBLIC_METHODS } = require('./db');
const { createTmdb, TmdbError, IMPORT_CATEGORIES } = require('./tmdb');
const { createUpdater } = require('./updater');
const { autoUpdater } = require('electron-updater');

let svc;
let coversDir;
let tmdb;
let updates;

// Ключ TMDB: шифруется средствами ОС (Windows DPAPI), в интерфейс и в Git не попадает.
const KEY_SETTING = 'tmdb_key';
function readKey() {
  const v = svc.getSetting(KEY_SETTING);
  if (!v) return null;
  if (v.startsWith('enc:')) { try { return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')); } catch { return null; } }
  return v.startsWith('raw:') ? v.slice(4) : null;
}
function writeKey(key) {
  if (!key) return svc.setSetting(KEY_SETTING, null);
  svc.setSetting(KEY_SETTING, safeStorage.isEncryptionAvailable()
    ? 'enc:' + safeStorage.encryptString(key).toString('base64')
    : 'raw:' + key);
}
const KEY_PAGE = 'https://www.themoviedb.org/settings/api';

const tmdbHandlers = {
  status: async () => ({ hasKey: !!readKey(), online: net.isOnline() }),
  async setKey(key) {
    key = String(key || '').trim();
    if (!key) { writeKey(null); return { hasKey: false }; }
    if (!/^[A-Za-z0-9._-]{20,}$/.test(key)) throw new Error('Ключ выглядит неверно. Скопируйте «API Key» целиком со страницы TMDB.');
    try {
      await tmdb.verifyKey(key);
      writeKey(key);
      return { hasKey: true, verified: true };
    } catch (e) {
      if (e instanceof TmdbError && (e.code === 'OFFLINE' || e.code === 'TIMEOUT')) {
        writeKey(key); // сеть недоступна — сохраняем, проверим при первом поиске
        return { hasKey: true, verified: false };
      }
      throw e;
    }
  },
  async search(q) {
    const results = await tmdb.search(q);
    return results.map(r => ({ ...r, owned: svc.tmdbOwned(r.tmdb_type, r.tmdb_id) }));
  },
  async importItem(arg) {
    const type = arg && arg.tmdb_type, id = arg && arg.tmdb_id, category = arg && arg.category;
    if (!IMPORT_CATEGORIES.includes(category)) throw new Error('Выберите раздел: фильмы, сериалы, аниме или мультфильмы');
    const owned = svc.tmdbOwned(type, id);
    if (owned) return { id: owned, duplicate: true };
    const d = await tmdb.details(type, id, category);
    const img = await tmdb.poster(d.posterPath);
    const cover = img ? svc.saveCoverBuffer(img.buffer, img.ext) : null;
    try {
      const item = svc.createFromCatalog({ ...d.draft, cover_path: cover }, d.tmdb, d.rating);
      return { id: item.id, coverSaved: !!cover };
    } catch (e) {
      svc.removeCover(cover); // не оставляем «осиротевший» файл
      throw e;
    }
  },
  async openKeyPage() { await shell.openExternal(KEY_PAGE); return true; },
};

// IPC принимаем только от нашего окна, загруженного из локального файла.
const trusted = e => !!e.senderFrame && e.senderFrame.url.startsWith('file://');

function registerIpc() {
  ipcMain.handle('svc:call', (e, name, ...args) => {
    if (!trusted(e)) return { ok: false, error: 'Недоверенный отправитель' };
    if (!PUBLIC_METHODS.includes(name)) return { ok: false, error: 'Неизвестный метод' };
    try {
      const data = svc[name](...args);
      return { ok: true, data: name === 'meta' ? { ...data, coversUrl: pathToFileURL(coversDir).href + '/' } : data };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('tmdb:call', async (e, name, ...args) => {
    if (!trusted(e)) return { ok: false, error: 'Недоверенный отправитель' };
    if (!Object.prototype.hasOwnProperty.call(tmdbHandlers, name)) return { ok: false, error: 'Неизвестный метод' };
    try { return { ok: true, data: await tmdbHandlers[name](...args) }; }
    catch (err) { return { ok: false, error: err.message || String(err) }; }
  });

  ipcMain.handle('updates:call', async (e, action) => {
    if (!trusted(e)) return { ok: false, error: 'Недоверенный отправитель' };
    if (!updates || !['state', 'check', 'download', 'install'].includes(action)) return { ok: false, error: 'Неизвестная операция обновления' };
    try {
      let data;
      if (action === 'state') data = updates.getState();
      else if (action === 'check') data = await updates.check();
      else if (action === 'download') data = await updates.download();
      else data = updates.install();
      return { ok: true, data };
    } catch (err) { return { ok: false, error: err.message || String(err) }; }
  });

  ipcMain.handle('svc:pickCover', async e => {
    if (!trusted(e)) return { ok: false, error: 'Недоверенный отправитель' };
    try {
      const win = BrowserWindow.fromWebContents(e.sender);
      const r = await dialog.showOpenDialog(win, {
        title: 'Выберите изображение или видео',
        properties: ['openFile'],
        filters: [{ name: 'Медиафайлы', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov'] }],
      });
      if (r.canceled || !r.filePaths[0]) return { ok: true, data: null };
      return { ok: true, data: svc.importCover(r.filePaths[0]) };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640,
    backgroundColor: '#061316', title: 'MY UNIVERSE', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  const dataDir = app.getPath('userData');
  coversDir = path.join(dataDir, 'covers');
  svc = createServices({ dbPath: path.join(dataDir, 'my-universe.db'), coversDir });
  svc.seedDemo();
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  updates = createUpdater({ updater: autoUpdater, app, isPackaged: app.isPackaged });
  updates.subscribe(state => { for (const win of BrowserWindow.getAllWindows()) win.webContents.send('updates:state', state); });
  tmdb = createTmdb({ fetch: (u, o) => net.fetch(u, o), getKey: readKey });
  registerIpc();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { try { svc && svc.close(); } catch { /* уже закрыта */ } });
