import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, protocol, screen, shell, systemPreferences, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import chokidar from 'chokidar';
import { Library, isAudio } from './library.js';
import { writeMany } from './tags.js';
import { Organizer, plan, planFolders } from './organize.js';
import { Settings } from './store.js';
import { Transcoder, needsTranscode } from './transcode.js';
import { FingerprintCache } from './fingerprint.js';
import { byAudio, byHash, byTags, quality } from './duplicates.js';
import { Plays } from './plays.js';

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
let miniWin = null;
let trayWin = null;
let tray = null;
let plays;
let fpCache;
let dupesJob = null;
let lastState = null;
let quitting = false;
const recentlyWritten = new Map(); // rutas que escribió la propia app → no reaccionar a su evento

const MIME = { '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.aiff': 'audio/aiff', '.aif': 'audio/aiff', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function broadcast(channel, payload) {
  for (const w of [win, miniWin, trayWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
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
      headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Access-Control-Allow-Origin': '*' }
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)), {
    headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(stat.size), 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' }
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
  ipcMain.handle('init', (e) => ({ settings: settings.data, tracks: e.sender === win?.webContents ? library.snapshot() : [], accent: accentColor(), platform: process.platform, plays: plays.data, state: lastState }));

  ipcMain.handle('settings:set', async (_e, patch) => {
    const before = JSON.stringify(settings.data.folders);
    const data = await settings.update(patch);
    broadcast('settings:changed', data);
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
    await library.refresh(res.ok, { coverChanged: cover !== undefined });
    pushLibrary();
    return res;
  });

  // mode "folders": solo carpetas "Artista del álbum - Álbum"; mode "pattern": patrón completo.
  const makePlan = ({ mode, pattern, ids, renameFiles }) => {
    if (mode === 'pattern') return { moves: plan(tracksByIds(ids), pattern, rootOfFactory()), skipped: [] };
    return planFolders(tracksByIds(ids), rootOfFactory(), { renameFiles, allTracks: library.snapshot(), exists: (p) => fs.existsSync(p) });
  };

  ipcMain.handle('organize:plan', (_e, opts) => {
    const { moves, skipped } = makePlan(opts);
    const rows = moves
      .map((m) => ({ from: m.from, to: m.to, fromRel: path.relative(m.root, m.from), toRel: path.relative(m.root, m.to), isDir: m.kind === 'dir', count: m.tracks?.length || 1 }))
      .sort((a, b) => b.isDir - a.isDir || a.toRel.localeCompare(b.toRel, 'es', { numeric: true }));
    return { rows, files: moves.reduce((n, m) => n + (m.tracks?.length || 1), 0), skipped: skipped.length };
  });

  ipcMain.handle('organize:apply', async (_e, opts) => {
    const { moves } = makePlan(opts);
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

  // --- Estado del reproductor: la ventana principal lo publica y las demás lo reciben.
  ipcMain.on('player:state', (_e, state) => {
    const prev = lastState;
    lastState = state;
    for (const w of [miniWin, trayWin]) if (w && !w.isDestroyed()) w.webContents.send('player:state', state);
    if (!prev || prev.track?.id !== state.track?.id || prev.playing !== state.playing) updateTray();
  });
  ipcMain.on('player:command', (_e, cmd) => {
    if (cmd?.type === 'show') return showMain();
    if (cmd?.type === 'mini') return openMini();
    send('player:command', cmd);
  });

  ipcMain.handle('mini:open', () => openMini());
  ipcMain.handle('mini:close', () => closeMini());
  ipcMain.handle('mini:pin', async (_e, pinned) => {
    miniWin?.setAlwaysOnTop(pinned, 'floating');
    await settings.update({ miniPinned: pinned });
    broadcast('settings:changed', settings.data);
    return pinned;
  });
  ipcMain.handle('mini:layout', async (_e, layout) => {
    if (miniWin) {
      const [w, h] = MINI_SIZES[layout] || MINI_SIZES.card;
      miniWin.setMinimumSize(w, h);
      miniWin.setSize(w, h);
    }
    await settings.update({ miniLayout: layout });
    broadcast('settings:changed', settings.data);
    return layout;
  });
  ipcMain.handle('tray:hide', () => trayWin?.hide());

  // --- Reproducciones
  ipcMain.handle('plays:add', (_e, id) => {
    plays.add(id);
    send('plays:changed', plays.data);
  });

  // --- Duplicados
  ipcMain.handle('dupes:find', async (_e, { mode, ids }) => {
    if (dupesJob) dupesJob.cancelled = true;
    const job = { cancelled: false };
    dupesJob = job;
    const all = library.snapshot();
    const tracks = ids?.length ? all.filter((t) => ids.includes(t.id)) : all;
    const progress = (p) => send('dupes:progress', { mode, ...p });
    let groups = [];
    let errors = [];
    if (mode === 'tags') groups = byTags(tracks);
    else if (mode === 'hash') groups = await byHash(tracks, progress);
    else {
      const res = await byAudio(tracks, (t) => fpCache.get(t), progress, () => job.cancelled);
      if (res.cancelled) return { cancelled: true };
      groups = res.groups;
      errors = res.errors;
    }
    if (dupesJob === job) dupesJob = null;
    const byIdMap = new Map(all.map((t) => [t.id, t]));
    return {
      errors,
      groups: groups
        .map((g) => {
          const ts = g.map((id) => byIdMap.get(id)).sort((a, b) => quality(b) - quality(a));
          return { ids: ts.map((t) => t.id), keep: ts[0].id };
        })
        .sort((a, b) => (byIdMap.get(a.keep).artist || '').localeCompare(byIdMap.get(b.keep).artist || ''))
    };
  });
  ipcMain.handle('dupes:cancel', () => {
    if (dupesJob) dupesJob.cancelled = true;
  });

  // Envía archivos a la papelera de Windows (se pueden recuperar desde ahí).
  // `merge` indica a qué pista pasan las reproducciones de cada archivo borrado.
  ipcMain.handle('files:trash', async (_e, { ids, merge = {} }) => {
    const ok = [];
    const failed = [];
    for (const id of ids) {
      const p = byId.get(id);
      if (!p) continue;
      try {
        markWritten([p]);
        await shell.trashItem(p);
        ok.push(p);
        if (merge[id]) plays.merge(id, merge[id]);
      } catch (e) {
        failed.push({ path: p, error: String(e.message || e) });
      }
    }
    await library.refresh(ok);
    pushLibrary();
    send('plays:changed', plays.data);
    return { trashed: ok.length, failed };
  });

  ipcMain.handle('shell:show', (_e, id) => {
    const p = byId.get(id);
    if (p) shell.showItemInFolder(p);
  });
}

const MINI_SIZES = { card: [320, 548], bar: [470, 76] };

function loadRoute(w, hash) {
  if (isDev) return w.loadURL(`${process.env.SURCO_DEV_URL}#${hash}`);
  return w.loadFile(path.join(__dirname, '../dist/index.html'), { hash });
}

const webPreferences = () => ({ preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false });

function iconPath() {
  return path.join(__dirname, '../build/icon.png');
}

function showMain() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function openMini() {
  if (miniWin) {
    miniWin.show();
    miniWin.focus();
    return;
  }
  const [w, h] = MINI_SIZES[settings.data.miniLayout] || MINI_SIZES.card;
  const b = settings.data.miniBounds;
  miniWin = new BrowserWindow({
    width: w,
    height: h,
    x: b?.x,
    y: b?.y,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    title: 'Surco mini',
    backgroundColor: '#1B2733',
    icon: iconPath(),
    webPreferences: webPreferences()
  });
  miniWin.setAlwaysOnTop(!!settings.data.miniPinned, 'floating');
  loadRoute(miniWin, 'mini');
  const saveBounds = () => {
    if (!miniWin) return;
    const { x, y } = miniWin.getBounds();
    settings.update({ miniBounds: { x, y } });
  };
  miniWin.on('moved', saveBounds);
  miniWin.on('closed', () => {
    miniWin = null;
    showMain();
  });
  win?.hide();
}

function closeMini() {
  if (miniWin) miniWin.close();
  else showMain();
}

function toggleTrayPopup() {
  if (!trayWin) {
    trayWin = new BrowserWindow({
      width: 300,
      height: 168,
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#15171A',
      webPreferences: webPreferences()
    });
    loadRoute(trayWin, 'tray');
    trayWin.on('blur', () => trayWin?.hide());
    trayWin.on('closed', () => (trayWin = null));
  }
  if (trayWin.isVisible()) return trayWin.hide();
  // Se ubica junto al ícono, dentro del área útil (la barra de tareas puede estar en cualquier borde).
  const tb = tray.getBounds();
  const area = screen.getDisplayNearestPoint({ x: tb.x, y: tb.y }).workArea;
  const [w, h] = trayWin.getSize();
  let x = Math.round(tb.x + tb.width / 2 - w / 2);
  let y = tb.y > area.y + area.height / 2 ? area.y + area.height - h - 8 : area.y + 8;
  if (tb.x < area.x) x = area.x + 8; // barra a la izquierda
  if (tb.x >= area.x + area.width) x = area.x + area.width - w - 8; // barra a la derecha
  x = Math.max(area.x + 8, Math.min(x, area.x + area.width - w - 8));
  trayWin.setPosition(x, y);
  trayWin.show();
  trayWin.focus();
}

function updateTray() {
  if (!tray) return;
  const t = lastState?.track;
  tray.setToolTip(t ? `${t.title} — ${t.artist || 'Surco'}` : 'Surco');
  const cmd = (type) => () => send('player:command', { type });
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t ? `${t.title}${t.artist ? ' — ' + t.artist : ''}`.slice(0, 60) : 'Nada sonando', enabled: false },
      { type: 'separator' },
      { label: lastState?.playing ? 'Pausa' : 'Reproducir', click: cmd('toggle'), enabled: !!t },
      { label: 'Siguiente', click: cmd('next'), enabled: !!t },
      { label: 'Anterior', click: cmd('prev'), enabled: !!t },
      { type: 'separator' },
      { label: 'Abrir Surco', click: showMain },
      { label: 'Reproductor mini', click: openMini },
      { type: 'separator' },
      { label: 'Salir', click: () => { quitting = true; app.quit(); } }
    ])
  );
}

function createTray() {
  const img = nativeImage.createFromPath(iconPath());
  tray = new Tray(img.isEmpty() ? img : img.resize({ width: 16, height: 16 }));
  tray.on('click', toggleTrayPopup);
  updateTray();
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
    icon: iconPath(),
    webPreferences: webPreferences()
  });
  win.setMenu(null);
  // Opción "Al cerrar, seguir en la bandeja": la ventana se oculta y la música sigue.
  win.on('close', (e) => {
    if (settings.data.closeToTray && !quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => {
    win = null;
    if (miniWin) miniWin.close();
    if (trayWin) trayWin.close();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (isDev) await win.loadURL(process.env.SURCO_DEV_URL);
  else await win.loadFile(path.join(__dirname, '../dist/index.html'));
}

// Permite usar una carpeta de datos aparte (pruebas, o una biblioteca portátil).
if (process.env.SURCO_DATA_DIR) app.setPath('userData', process.env.SURCO_DATA_DIR);

// Una sola instancia: abrir Surco otra vez muestra la ventana existente.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else app.on('second-instance', () => showMain());


app.whenReady().then(async () => {
  if (!gotLock) return;
  const dataDir = app.getPath('userData');
  settings = new Settings(path.join(dataDir, 'settings.json'));
  await settings.load();
  library = new Library(dataDir);
  await library.load();
  reindex();
  organizer = new Organizer(dataDir);
  plays = new Plays(path.join(dataDir, 'plays.json'));
  await plays.load();
  fpCache = new FingerprintCache(path.join(dataDir, 'fingerprints'));
  transcoder = new Transcoder(path.join(app.getPath('temp'), 'surco-transcode'));
  registerProtocol();
  registerIpc();
  await createWindow();
  createTray();
  // Atajos globales: Ctrl+Alt+M alterna mini/completo; Ctrl+Alt+T fija el mini encima.
  globalShortcut.register('CommandOrControl+Alt+M', () => (miniWin ? closeMini() : openMini()));
  globalShortcut.register('CommandOrControl+Alt+T', async () => {
    if (!miniWin) return;
    const pinned = !settings.data.miniPinned;
    miniWin.setAlwaysOnTop(pinned, 'floating');
    await settings.update({ miniPinned: pinned });
    broadcast('settings:changed', settings.data);
  });
  startWatcher();
  if (settings.data.folders.length) await scanAll();

  // Captura de pantalla automática para pruebas: SURCO_SNAPSHOT=archivo.png
  if (process.env.SURCO_SNAPSHOT) {
    for (const [i, js] of (process.env.SURCO_SNAPSHOT_STEPS || '').split('|||').filter(Boolean).entries()) {
      await new Promise((r) => setTimeout(r, 1200));
      await win.webContents.executeJavaScript(js).catch((e) => console.error('paso', i, e));
    }
    await new Promise((r) => setTimeout(r, 1500));
    const which = process.env.SURCO_SNAPSHOT_WINDOW;
    const target = which === 'mini' ? miniWin : which === 'tray' ? trayWin : win;
    const img = await target.webContents.capturePage();
    fs.writeFileSync(process.env.SURCO_SNAPSHOT, img.toPNG());
    app.quit();
  }

  systemPreferences.on?.('accent-color-changed', () => broadcast('system:accent', accentColor()));
  nativeTheme.on('updated', () => broadcast('system:accent', accentColor()));
});

app.on('before-quit', () => {
  quitting = true;
});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  try {
    plays?.saveNow();
  } catch {}
});

app.on('window-all-closed', () => {
  if (watcher) watcher.close();
  app.quit();
});
