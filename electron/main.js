import { app, BrowserWindow, dialog, ipcMain, nativeTheme, protocol, shell, systemPreferences } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import chokidar from 'chokidar';
import { Library, isAudio } from './library.js';
import { writeMany } from './tags.js';
import { Organizer, plan } from './organize.js';
import { Settings } from './store.js';
import { Transcoder, needsTranscode } from './transcode.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = !!process.env.SURCO_DEV_URL;

protocol.registerSchemesAsPrivileged([
  { scheme: 'surco', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
]);

let win;
let settings;
let library;
let organizer;
let watcher;
let byId = new Map();
let transcoder;
const recentlyWritten = new Map(); // rutas que escribió la propia app → no reaccionar a su evento

const MIME = { '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.aiff': 'audio/aiff', '.aif': 'audio/aiff', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function reindex() {
  byId = new Map(library.snapshot().map((t) => [t.id, t.path]));
}

function pushLibrary() {
  reindex();
  send('library:changed', library.snapshot());
}

function markWritten(paths) {
  const until = Date.now() + 4000;
  for (const p of paths) recentlyWritten.set(path.resolve(p), until);
}

// Sirve archivos locales con soporte de rangos, necesario para adelantar en la pista.
function serveFile(file, request) {
  const stat = fs.statSync(file);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = request.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = 0;
    let end = stat.size - 1;
    if (m && m[1]) {
      start = parseInt(m[1], 10);
      if (m[2]) end = parseInt(m[2], 10);
    } else if (m && m[2]) {
      start = Math.max(0, stat.size - parseInt(m[2], 10)); // "bytes=-N": los últimos N bytes
    }
    end = Math.min(end, stat.size - 1);
    if (start > end || start >= stat.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    const body = Readable.toWeb(fs.createReadStream(file, { start, end }));
    return new Response(body, {
      status: 206,
      headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${stat.size}` }
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)), {
    headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(stat.size), 'Cache-Control': 'no-cache' }
  });
}

function registerProtocol() {
  protocol.handle('surco', async (request) => {
    try {
      const url = new URL(request.url);
      const id = decodeURIComponent(url.pathname.slice(1));
      // Solo se sirven archivos que están en la biblioteca: el renderer nunca pide rutas arbitrarias.
      let file = url.host === 'audio' ? byId.get(id) : url.host === 'cover' ? library.coverPath(id) : null;
      if (file && url.host === 'audio') {
        const t = library.tracks.get(file);
        if (t && needsTranscode(t)) file = await transcoder.get(t);
      }
      if (!file || !fs.existsSync(file)) return new Response('No encontrado', { status: 404 });
      return serveFile(file, request);
    } catch (e) {
      return new Response(String(e), { status: 500 });
    }
  });
}

async function scanAll() {
  send('scan:progress', { done: 0, total: 0, running: true });
  const res = await library.scan(settings.data.folders, (p) => send('scan:progress', { ...p, running: true }));
  send('scan:progress', { ...res, running: false });
  pushLibrary();
  return res;
}

function startWatcher() {
  if (watcher) watcher.close();
  const folders = settings.data.folders.filter((f) => fs.existsSync(f));
  if (!folders.length) return;
  const pending = new Set();
  let timer;
  const flush = async () => {
    const paths = [...pending];
    pending.clear();
    await library.refresh(paths);
    pushLibrary();
  };
  const onEvent = (p) => {
    if (!isAudio(p)) return;
    const until = recentlyWritten.get(path.resolve(p));
    if (until && until > Date.now()) return;
    pending.add(p);
    clearTimeout(timer);
    timer = setTimeout(flush, 1500);
  };
  watcher = chokidar.watch(folders, {
    ignoreInitial: true,
    ignored: (p) => path.basename(p).startsWith('.'),
    awaitWriteFinish: { stabilityThreshold: 1200, pollInterval: 200 }
  });
  watcher.on('add', onEvent).on('change', onEvent).on('unlink', onEvent);
}

function accentColor() {
  try {
    const c = systemPreferences.getAccentColor?.();
    if (c) return '#' + c.slice(0, 6);
  } catch {}
  return '#0067C0';
}

function rootOfFactory() {
  return (p) => library.rootOf(p, settings.data.folders);
}

function tracksByIds(ids) {
  const all = library.snapshot();
  if (!ids || !ids.length) return all;
  const set = new Set(ids);
  return all.filter((t) => set.has(t.id));
}

function registerIpc() {
  ipcMain.handle('init', () => ({ settings: settings.data, tracks: library.snapshot(), accent: accentColor(), platform: process.platform }));

  ipcMain.handle('settings:set', async (_e, patch) => {
    const before = JSON.stringify(settings.data.folders);
    const data = await settings.update(patch);
    if (JSON.stringify(data.folders) !== before) {
      startWatcher();
      scanAll();
    }
    return data;
  });

  ipcMain.handle('folders:add', async () => {
    const res = await dialog.showOpenDialog(win, { title: 'Añadir carpeta de música', properties: ['openDirectory', 'multiSelections'] });
    if (res.canceled) return settings.data;
    const folders = [...new Set([...settings.data.folders, ...res.filePaths.map((p) => path.resolve(p))])];
    const data = await settings.update({ folders });
    startWatcher();
    scanAll();
    return data;
  });

  ipcMain.handle('folders:remove', async (_e, folder) => {
    const data = await settings.update({ folders: settings.data.folders.filter((f) => f !== folder) });
    startWatcher();
    scanAll();
    return data;
  });

  ipcMain.handle('library:scan', () => scanAll());

  ipcMain.handle('dialog:pickImage', async () => {
    const res = await dialog.showOpenDialog(win, { title: 'Elegir carátula', properties: ['openFile'], filters: [{ name: 'Imágenes', extensions: ['jpg', 'jpeg', 'png'] }] });
    return res.canceled ? null : res.filePaths[0];
  });

  // items: [{ id, changes }]; cover: ruta de imagen, null para quitarla, undefined para no tocarla.
  ipcMain.handle('tags:write', async (_e, { items, cover }) => {
    const resolved = items.map((it) => ({ path: byId.get(it.id), changes: it.changes })).filter((it) => it.path);
    markWritten(resolved.map((r) => r.path));
    const res = writeMany(resolved, cover, (p) => send('task:progress', { label: 'Guardando etiquetas', ...p }));
    await library.refresh(res.ok);
    pushLibrary();
    return res;
  });

  ipcMain.handle('organize:plan', (_e, { pattern, ids }) => {
    const moves = plan(tracksByIds(ids), pattern, rootOfFactory());
    return moves
      .map((m) => ({ from: m.from, to: m.to, fromRel: path.relative(m.root, m.from), toRel: path.relative(m.root, m.to) }))
      .sort((a, b) => a.toRel.localeCompare(b.toRel, 'es', { numeric: true }));
  });

  ipcMain.handle('organize:apply', async (_e, { pattern, ids }) => {
    const moves = plan(tracksByIds(ids), pattern, rootOfFactory());
    if (watcher) await watcher.close();
    watcher = null;
    try {
      const res = await organizer.apply(moves, { moveSidecars: settings.data.moveSidecars }, (p) => send('task:progress', { label: 'Organizando archivos', ...p }));
      await library.movePaths(res.moved);
      pushLibrary();
      return { moved: res.moved.length, failed: res.failed, undoId: res.undoId };
    } finally {
      startWatcher();
    }
  });

  ipcMain.handle('organize:history', () => organizer.history());

  ipcMain.handle('organize:undo', async (_e, id) => {
    if (watcher) await watcher.close();
    watcher = null;
    try {
      const res = await organizer.undo(id);
      await library.movePaths(res.reverted);
      pushLibrary();
      return { reverted: res.reverted.length, failed: res.failed };
    } finally {
      startWatcher();
    }
  });

  ipcMain.handle('shell:show', (_e, id) => {
    const p = byId.get(id);
    if (p) shell.showItemInFolder(p);
  });
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0E0F11',
    autoHideMenuBar: true,
    title: 'Surco',
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (isDev) await win.loadURL(process.env.SURCO_DEV_URL);
  else await win.loadFile(path.join(__dirname, '../dist/index.html'));
}

// Permite usar una carpeta de datos aparte (pruebas, o una biblioteca portátil).
if (process.env.SURCO_DATA_DIR) app.setPath('userData', process.env.SURCO_DATA_DIR);

app.whenReady().then(async () => {
  const dataDir = app.getPath('userData');
  settings = new Settings(path.join(dataDir, 'settings.json'));
  await settings.load();
  library = new Library(dataDir);
  await library.load();
  reindex();
  organizer = new Organizer(dataDir);
  transcoder = new Transcoder(path.join(app.getPath('temp'), 'surco-transcode'));
  registerProtocol();
  registerIpc();
  await createWindow();
  startWatcher();
  if (settings.data.folders.length) await scanAll();

  // Captura de pantalla automática para pruebas: SURCO_SNAPSHOT=archivo.png
  if (process.env.SURCO_SNAPSHOT) {
    for (const [i, js] of (process.env.SURCO_SNAPSHOT_STEPS || '').split('|||').filter(Boolean).entries()) {
      await new Promise((r) => setTimeout(r, 1200));
      await win.webContents.executeJavaScript(js).catch((e) => console.error('paso', i, e));
    }
    await new Promise((r) => setTimeout(r, 1500));
    const img = await win.webContents.capturePage();
    fs.writeFileSync(process.env.SURCO_SNAPSHOT, img.toPNG());
    app.quit();
  }

  systemPreferences.on?.('accent-color-changed', () => send('system:accent', accentColor()));
  nativeTheme.on('updated', () => send('system:accent', accentColor()));
});

app.on('window-all-closed', () => {
  if (watcher) watcher.close();
  app.quit();
});
