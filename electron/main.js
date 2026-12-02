import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, MessageChannelMain, nativeImage, nativeTheme, net, protocol, screen, shell, systemPreferences, Tray, utilityProcess } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Library, inProcessRunner, isAudio } from './library.js';
import { writeMany } from './tags.js';
import { Organizer, plan, planFolders } from './organize.js';
import { Settings, dailyBackup, readJsonSafe, writeJson } from './store.js';
import { Thumbs } from './thumbs.js';
import { Logger } from './logger.js';
import { DecodeStream } from './decoder.js';
import { MusicBrainz, changesFor, groupAlbums as groupForAutofill, listUndo, missingOf, proposeFor, proposeLocal, saveUndo } from './autofill.js';
import { Transcoder, needsTranscode } from './transcode.js';
import { FingerprintCache } from './fingerprint.js';
import { byAudio, byHash, byTags, quality } from './duplicates.js';
import { Plays } from './plays.js';
import { Playlists, pathKey, readM3u, toM3u8 } from './playlists.js';
import { audioArgs, register as registerDefaults, status as defaultsStatus, unregister as unregisterDefaults } from './defaults.js';
import { readTrack, sha1 } from './reader.js';
import { startUpdater } from './updater.js';
import { TagUndo } from './tagundo.js';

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
let playlists;
let lastQueue = null;
let updater = null;
let tagUndo = null;
// Sesión de reproducción (cola, posición): se guarda seguido para retomar al abrir,
// también después de un cierre inesperado.
let session = null;
let sessionTimer = null;
const sessionFile = () => path.join(app.getPath('userData'), 'session.json');
function saveSessionSoon() {
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => writeJson(sessionFile(), session).catch((e) => log.warn('sesión', e)), 1500);
}
function saveSessionSync() {
  if (!session) return;
  clearTimeout(sessionTimer);
  const f = sessionFile();
  fs.writeFileSync(f + '.tmp', JSON.stringify(session));
  fs.renameSync(f + '.tmp', f);
}
// Archivos abiertos desde el Explorador que no están en la biblioteca: se reproducen
// sin agregarlos (id «ext:<sha1 de la ruta>»).
const extTracks = new Map();
let pendingOpen = null; // archivos recibidos antes de que la ventana esté lista
let openBuffer = [];
let openTimer = null;
let fpCache;
let dupesJob = null;
let lastState = null;
let quitting = false;
let thumbs;
let log = { info() {}, warn() {}, error() {} };
let scanning = null; // promesa del escaneo en curso
let rescanQueued = false;
let mb;
let autofillJob = null;
const proposals = new Map(); // id de álbum → propuesta vigente
let enginePort = null;
let enginePost = () => {};
const decoders = new Map(); // gen → DecodeStream

// Motor de reproducción: la ventana pide pistas por un MessagePort y recibe PCM.
function connectEngine(sender) {
  if (enginePort) {
    enginePort.close();
    for (const d of decoders.values()) d.close();
    decoders.clear();
  }
  const { port1, port2 } = new MessageChannelMain();
  enginePort = port1;
  const post = (m) => {
    try {
      port1.postMessage(m);
    } catch {}
  };
  port1.on('message', ({ data: m }) => {
    if (m.type === 'open') {
      const file = byId.get(m.trackId) || extTracks.get(m.trackId)?.path;
      if (!file) return post({ type: 'error', gen: m.gen, message: 'La pista ya no está en la biblioteca.' });
      const d = new DecodeStream({
        file,
        start: m.start,
        rate: m.rate,
        onChunk: (buf) => post({ type: 'pcm', gen: m.gen, buf }),
        onEnd: ({ frames }) => {
          decoders.delete(m.gen);
          post({ type: 'end', gen: m.gen, frames });
        },
        onError: (err) => {
          decoders.delete(m.gen);
          log.warn('No se pudo reproducir', file, err);
          post({ type: 'error', gen: m.gen, message: /^Falta ffmpeg/.test(err?.message || '') ? err.message : 'No se pudo reproducir este archivo.' });
        }
      });
      decoders.set(m.gen, d);
      d.more(m.frames || m.rate * 2);
      d.open().catch((e) => d.onError(e));
    } else if (m.type === 'more') decoders.get(m.gen)?.more(m.frames);
    else if (m.type === 'close') {
      decoders.get(m.gen)?.close();
      decoders.delete(m.gen);
    }
  });
  enginePost = post;
  port1.start();
  sender.postMessage('engine:port', null, [port2]);
}

// Antes de escribir, mover o borrar archivos se cierran los decodificadores que los
// tengan abiertos y se espera a que ffmpeg termine: en Windows un archivo abierto no
// se puede renombrar ni borrar. El motor retoma donde iba con resumeEngine().
async function freeFiles(paths) {
  const set = paths && new Set(paths.map((p) => path.resolve(p)));
  const gens = [];
  const waits = [];
  for (const [gen, d] of decoders) {
    if (set && !set.has(path.resolve(d.file))) continue;
    gens.push(gen);
    waits.push(d.closeAndWait());
    decoders.delete(gen);
  }
  if (!gens.length) return;
  enginePost({ type: 'suspend', gens });
  await Promise.all(waits);
}

function resumeEngine() {
  enginePost({ type: 'resume' });
}

const FREEING = new Set(['tags:write', 'tags:undo', 'organize:apply', 'organize:undo', 'files:trash', 'autofill:apply', 'autofill:undo']);
function handle(channel, fn) {
  ipcMain.handle(channel, !FREEING.has(channel) ? fn : async (...args) => {
    try {
      return await fn(...args);
    } finally {
      resumeEngine();
    }
  });
}
const recentlyWritten = new Map(); // rutas que escribió la propia app → no reaccionar a su evento

const MIME = { '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.aiff': 'audio/aiff', '.aif': 'audio/aiff', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function broadcast(channel, payload) {
  for (const w of [win, miniWin, trayWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

// Resuelve rutas de audio: las de la biblioteca por su id; las demás se leen aparte.
async function resolveOpen(paths) {
  const byPath = new Map();
  for (const [id, p] of byId) byPath.set(pathKey(p), id);
  const ids = [];
  const ext = [];
  for (const p of paths) {
    const known = byPath.get(pathKey(p));
    if (known) {
      ids.push(known);
      continue;
    }
    const id = 'ext:' + sha1(path.resolve(p));
    try {
      let t = extTracks.get(id);
      if (!t) {
        const st = await fs.promises.stat(p);
        t = await readTrack(p, st, id, library.ctx());
        t.external = true;
        extTracks.set(id, t);
      }
      ids.push(id);
      ext.push(t);
    } catch (e) {
      log.warn('No se pudo abrir', p, e);
    }
  }
  return { ids, tracks: ext };
}

// Junta los archivos que llegan casi juntos (Windows abre una instancia por archivo
// al elegir varios) y los manda en una sola cola.
function queueOpen(paths) {
  if (!paths.length) return;
  openBuffer.push(...paths);
  clearTimeout(openTimer);
  openTimer = setTimeout(async () => {
    const list = [...new Set(openBuffer)];
    openBuffer = [];
    const res = await resolveOpen(list);
    if (!res.ids.length) return;
    if (win && !win.isDestroyed() && win.webContents.getURL()) {
      send('covers:meta', library.coverMeta());
      send('files:open', res);
    } else pendingOpen = res;
  }, 300);
}

function reindex() {
  byId = new Map(library.snapshot().map((t) => [t.id, t.path]));
}

// Listas guardadas: resumen con ids vigentes (se reparan por ruta si el id se perdió).
function playlistSummary() {
  const byPath = new Map();
  for (const [id, p] of byId) byPath.set(pathKey(p), id);
  return playlists.summary(byId, byPath);
}
function pushPlaylists() {
  broadcast('playlists:changed', playlistSummary());
}
const itemsOf = (ids) => (ids || []).map((id) => ({ id, path: byId.get(id) || null }));

// Biblioteca completa: solo al terminar un escaneo con cambios.
function pushLibrary() {
  reindex();
  send('library:changed', library.snapshot());
  send('covers:meta', library.coverMeta());
}

// Cambios puntuales (editar, mover, borrar): se envía solo lo que cambió.
function pushDelta({ upserts = [], removes = [] }) {
  for (const id of removes) byId.delete(id);
  let moved = false;
  for (const t of upserts) {
    if (byId.get(t.id) !== t.path) moved = true;
    byId.set(t.id, t.path);
  }
  if (moved && playlists) playlists.updatePaths(byId).catch(() => {});
  // Una pista movida conserva su id pero cambia de ruta: se limpia la ruta vieja.
  if (upserts.length || removes.length) send('library:delta', { upserts, removes });
  send('covers:meta', library.coverMeta());
}

function markWritten(paths) {
  const until = Date.now() + 4000;
  for (const p of paths) recentlyWritten.set(path.resolve(p), until);
}

// Sirve archivos locales con soporte de rangos, necesario para adelantar en la pista.
function serveFile(file, request, cacheable = false) {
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
    headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(stat.size), 'Cache-Control': cacheable ? 'max-age=31536000, immutable' : 'no-cache', 'Access-Control-Allow-Origin': '*' }
  });
}

function registerProtocol() {
  protocol.handle('surco', async (request) => {
    try {
      const url = new URL(request.url);
      const id = decodeURIComponent(url.pathname.slice(1));
      // Solo se sirven archivos que están en la biblioteca: el renderer nunca pide rutas arbitrarias.
      let file = null;
      if (url.host === 'audio') {
        file = byId.get(id);
        const t = file && library.tracks.get(file);
        if (t && needsTranscode(t)) file = await transcoder.get(t);
      } else if (url.host === 'cover') file = library.coverPath(id);
      else if (url.host === 'thumb') file = (await thumbs.ensure(id)) || library.coverPath(id);
      if (!file || !fs.existsSync(file)) return new Response('No encontrado', { status: 404 });
      // Las imágenes llevan la revisión en la dirección (?r=…): se pueden guardar en caché sin miedo.
      return serveFile(file, request, url.host !== 'audio');
    } catch (e) {
      return new Response(String(e), { status: 500 });
    }
  });
}

// La lectura pesada corre en un proceso aparte (utilityProcess) para que la ventana
// nunca se trabe. Si ese proceso fallara, se usa la lectura en el proceso principal.
function workerRunner(job, { onBatch, onProgress }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = utilityProcess.fork(path.join(__dirname, 'scan-worker.js'), [], { serviceName: 'Surco: lectura de biblioteca' });
    } catch (e) {
      return reject(e);
    }
    let chain = Promise.resolve();
    let finished = false;
    child.on('message', (m) => {
      if (m.type === 'batch') chain = chain.then(() => onBatch(m)).catch((e) => log.error('lote', e));
      else if (m.type === 'progress') onProgress(m);
      else if (m.type === 'done') {
        finished = true;
        chain.then(() => {
          child.kill();
          resolve(m);
        });
      } else if (m.type === 'error') {
        finished = true;
        child.kill();
        reject(new Error(m.error));
      }
    });
    child.on('exit', (code) => {
      if (!finished) reject(new Error(`El proceso de lectura terminó inesperadamente (código ${code})`));
    });
    child.postMessage({ type: 'scan', ...job });
  });
}

async function runScan() {
  const started = Date.now();
  send('scan:progress', { done: 0, total: 0, running: true });
  const progress = (p) => send('scan:progress', { done: p.done, total: p.total, running: true });
  let res;
  try {
    res = await library.scan(settings.data.folders, progress, workerRunner);
  } catch (e) {
    log.error('Lectura en proceso aparte falló; se reintenta en el proceso principal:', e);
    res = await library.scan(settings.data.folders, progress, inProcessRunner);
  }
  log.info(`Lectura: ${res.total} archivos, ${res.changed} leídos, ${res.removed} quitados, ${res.errors.length} errores, ${Math.round((Date.now() - started) / 1000)} s`);
  for (const e of res.errors.slice(0, 20)) log.warn('No se pudo leer', e.path, e.error);
  send('scan:progress', { ...res, running: false });
  if (res.changed || res.removed) pushLibrary();
  thumbs.backfill(() => send('covers:meta', library.coverMeta())).catch((e) => log.error('miniaturas', e));
  return res;
}

// Un solo escaneo a la vez; si se pide otro mientras corre, se hace uno más al terminar.
async function scanAll() {
  if (scanning) {
    rescanQueued = true;
    return scanning;
  }
  scanning = runScan().finally(() => {
    scanning = null;
    if (rescanQueued) {
      rescanQueued = false;
      scanAll();
    }
  });
  return scanning;
}

// Vigilancia de carpetas con el mecanismo nativo de Windows (un solo vigilante por
// carpeta raíz, sin recorrer el árbol al arrancar). Los cambios se agrupan y se
// procesan cuando el archivo deja de cambiar.
function startWatcher() {
  stopWatcher();
  const folders = settings.data.folders.filter((f) => fs.existsSync(f));
  if (!folders.length) return;
  const pending = new Set();
  let timer;
  const flush = async () => {
    const paths = [...pending];
    pending.clear();
    try {
      pushDelta(await library.refresh(paths));
    } catch (e) {
      log.error('vigilancia', e);
    }
  };
  const onEvent = (root) => (_type, name) => {
    if (!name) return;
    const p = path.join(root, name.toString());
    if (path.basename(p).startsWith('.')) return;
    if (!isAudio(p)) {
      // Una carpeta renombrada o movida: se revisa todo con un escaneo incremental.
      if (!path.extname(p)) {
        clearTimeout(timer);
        timer = setTimeout(() => scanAll(), 3000);
      }
      return;
    }
    const until = recentlyWritten.get(path.resolve(p));
    if (until && until > Date.now()) return;
    pending.add(p);
    clearTimeout(timer);
    timer = setTimeout(flush, 2000);
  };
  watcher = [];
  for (const f of folders) {
    try {
      const w = fs.watch(f, { recursive: true }, onEvent(f));
      w.on('error', (e) => log.warn('vigilancia de carpeta', f, e));
      watcher.push(w);
    } catch (e) {
      log.warn('No se pudo vigilar', f, e);
    }
  }
}

function stopWatcher() {
  if (Array.isArray(watcher)) for (const w of watcher) w.close();
  watcher = null;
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
  ipcMain.handle('init', (e) => ({
    settings: settings.data,
    tracks: e.sender === win?.webContents ? library.snapshot() : [],
    coverMeta: library.coverMeta(),
    accent: accentColor(),
    platform: process.platform,
    plays: plays.data,
    state: lastState,
    queue: lastQueue,
    openFiles: e.sender === win?.webContents ? takePending() : null,
    playlists: playlistSummary(),
    session: e.sender === win?.webContents ? session : null,
    version: app.getVersion(),
    update: updater ? { ...updater.state } : null,
    versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
    libInfo: { loadSource: library.loadSource, savedAt: library.lastSave ? new Date(library.lastSave).toISOString() : null, dataDir: app.getPath('userData') }
  }));
  ipcMain.on('engine:connect', (e) => connectEngine(e.sender));
  // «Copiar informe»: versión, equipo, biblioteca y las últimas líneas del registro,
  // listo para pegar en un mensaje cuando algo falla.
  ipcMain.handle('report:copy', async () => {
    const os = await import('node:os');
    const logDir = path.join(app.getPath('userData'), 'logs');
    let logText = '';
    try {
      const old = fs.existsSync(path.join(logDir, 'surco.old.log')) ? fs.readFileSync(path.join(logDir, 'surco.old.log'), 'utf8') : '';
      logText = (old + fs.readFileSync(path.join(logDir, 'surco.log'), 'utf8')).split('\n').slice(-250).join('\n');
    } catch {}
    const tracks = library.snapshot();
    const errors = logText.split('\n').filter((l) => / \[(error|warn)\] /.test(l)).length;
    const text = [
      `Informe de Surco ${app.getVersion()} — ${new Date().toLocaleString('es-CL')}`,
      `Windows ${os.release()} ${process.arch} · Electron ${process.versions.electron} · ${Math.round(os.totalmem() / 2 ** 30)} GB RAM`,
      `Memoria de Surco: ${Math.round(process.memoryUsage().rss / 2 ** 20)} MB (proceso principal)`,
      `Biblioteca: ${tracks.length} pistas · carpetas: ${(settings.data.folders || []).join(' | ')} · cargada desde: ${library.loadSource}`,
      `Listas: ${playlists.lists.length} · cola: ${lastQueue?.total ?? 0} pistas`,
      `Avisos y errores en el registro (últimas 250 líneas): ${errors}`,
      '',
      '--- Registro ---',
      logText.trim()
    ].join('\r\n');
    clipboard.writeText(text);
    return { ok: true, errors, chars: text.length };
  });

  ipcMain.handle('update:check', () => updater?.check());
  ipcMain.handle('update:install', () => updater?.install());

  ipcMain.on('session:save', (_e, s) => {
    if (!s || !Array.isArray(s.queue)) return;
    session = { ...s, queue: s.queue.slice(0, 20000), savedAt: Date.now() };
    saveSessionSoon();
  });
  ipcMain.on('log', (_e, level, msg) => log.write(level === 'error' ? 'error' : 'info', '[ventana]', String(msg).slice(0, 4000) + (String(msg).startsWith('Arranque:') ? ` · proceso ${Math.round(process.uptime() * 1000)} ms` : '')));

  ipcMain.handle('settings:set', async (_e, patch) => {
    const before = JSON.stringify(settings.data.folders);
    const data = await settings.update(patch);
    if ('autoUpdate' in patch) updater?.setEnabled(patch.autoUpdate !== false);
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
  handle('tags:write', async (_e, { items, cover, label }) => {
    const resolved = items.map((it) => ({ id: it.id, path: byId.get(it.id), changes: it.changes })).filter((it) => it.path);
    await freeFiles(resolved.map((r) => r.path));
    // Estado previo para poder deshacer (si falla, se escribe igual pero se avisa).
    let undoId = null;
    try {
      undoId = await tagUndo.capture(resolved, cover !== undefined, label || `Etiquetas de ${resolved.length === 1 ? '1 archivo' : `${resolved.length} archivos`}`);
    } catch (e) {
      log.warn('No se pudo guardar el estado para deshacer', e);
    }
    markWritten(resolved.map((r) => r.path));
    const res = writeMany(resolved, cover, (p) => send('task:progress', { label: 'Guardando etiquetas', ...p }));
    const delta = await library.refresh(res.ok, { coverChanged: cover !== undefined });
    if (cover !== undefined) await Promise.all([...new Set(delta.upserts.map((t) => t.coverId).filter(Boolean))].map((id) => thumbs.ensure(id).catch(() => null)));
    pushDelta(delta);
    for (const f of res.failed) log.warn('No se pudo guardar etiquetas', f.path, f.error);
    if (undoId) broadcast('tags:history', tagUndo.history());
    return { ...res, undoId };
  });

  ipcMain.handle('tags:history', () => tagUndo.history());
  handle('tags:undo', async (_e, id) => {
    const res = await tagUndo.undo(
      id,
      (tid, p) => byId.get(tid) || (fs.existsSync(p) ? p : null),
      async (paths) => {
        await freeFiles(paths);
        markWritten(paths);
      }
    );
    const delta = await library.refresh(res.ok, { coverChanged: true });
    await Promise.all([...new Set(delta.upserts.map((t) => t.coverId).filter(Boolean))].map((cid) => thumbs.ensure(cid).catch(() => null)));
    pushDelta(delta);
    broadcast('tags:history', tagUndo.history());
    return { restored: res.ok.length, failed: res.failed, missing: res.missing };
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

  handle('organize:apply', async (_e, opts) => {
    const { moves } = makePlan(opts);
    stopWatcher();
    await freeFiles(null);
    try {
      const res = await organizer.apply(moves, { moveSidecars: settings.data.moveSidecars }, (p) => send('task:progress', { label: 'Organizando archivos', ...p }));
      pushDelta(await library.movePaths(res.moved));
      for (const f of res.failed) log.warn('No se pudo mover', f.from, f.error);
      return { moved: res.moved.length, failed: res.failed, undoId: res.undoId };
    } finally {
      startWatcher();
    }
  });

  ipcMain.handle('organize:history', () => organizer.history());

  handle('organize:undo', async (_e, id) => {
    stopWatcher();
    await freeFiles(null);
    try {
      const res = await organizer.undo(id);
      pushDelta(await library.movePaths(res.reverted));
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
  // Cola (solo al cambiar): la ventana principal la publica y el mini la muestra.
  ipcMain.on('player:queue', (_e, q) => {
    lastQueue = q;
    if (miniWin && !miniWin.isDestroyed()) miniWin.webContents.send('player:queue', q);
  });

  // --- Listas guardadas
  // --- Programa predeterminado para audio
  ipcMain.handle('defaults:status', () => defaultsStatus());
  ipcMain.handle('defaults:register', async () => {
    if (!app.isPackaged) return { ok: false, error: 'Solo funciona con Surco instalado.' };
    try {
      await registerDefaults(process.execPath);
      await settings.update({ defaultRegistered: true });
      broadcast('settings:changed', settings.data);
      shell.openExternal('ms-settings:defaultapps?registeredAppUser=Surco');
      return { ok: true };
    } catch (e) {
      log.warn('registro de programa predeterminado', e);
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle('open:external', (_e, url) => {
    if (/^https:\/\/github\.com\/araveauabogado-alt\//.test(String(url))) shell.openExternal(url);
  });
  ipcMain.handle('defaults:open', () => shell.openExternal('ms-settings:defaultapps?registeredAppUser=Surco'));
  ipcMain.handle('defaults:unregister', async () => {
    try {
      await unregisterDefaults(process.execPath);
      await settings.update({ defaultRegistered: false });
      broadcast('settings:changed', settings.data);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('playlists:list', () => playlistSummary());
  ipcMain.handle('playlists:create', async (_e, { name, ids }) => {
    const l = await playlists.create(name, itemsOf(ids));
    pushPlaylists();
    return l.id;
  });
  ipcMain.handle('playlists:rename', async (_e, { id, name }) => {
    await playlists.rename(id, name);
    pushPlaylists();
  });
  ipcMain.handle('playlists:delete', async (_e, id) => {
    await playlists.remove(id);
    pushPlaylists();
  });
  ipcMain.handle('playlists:add', async (_e, { id, ids }) => {
    await playlists.add(id, itemsOf(ids));
    pushPlaylists();
  });
  ipcMain.handle('playlists:set', async (_e, { id, ids }) => {
    await playlists.setItems(id, itemsOf(ids));
    pushPlaylists();
  });
  ipcMain.handle('playlists:export', async (_e, id) => {
    const l = playlists.get(id);
    if (!l) return { ok: false };
    const res = await dialog.showSaveDialog(win, {
      title: 'Exportar lista',
      defaultPath: path.join(app.getPath('music'), `${l.name.replace(/[<>:"/\\|?*]/g, '_')}.m3u8`),
      filters: [{ name: 'Lista M3U8', extensions: ['m3u8'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false };
    const meta = new Map(library.snapshot().map((t) => [t.id, t]));
    const sum = playlistSummary().find((x) => x.id === id);
    const entries = sum.ids.map((tid) => meta.get(tid)).filter(Boolean);
    await fs.promises.writeFile(res.filePath, toM3u8(l.name, entries), 'utf8');
    return { ok: true, file: res.filePath, count: entries.length };
  });
  ipcMain.handle('playlists:import', async () => {
    const res = await dialog.showOpenDialog(win, { title: 'Importar lista', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Listas', extensions: ['m3u8', 'm3u'] }] });
    if (res.canceled) return { ok: false };
    const byPath = new Map();
    for (const [id, p] of byId) byPath.set(pathKey(p), id);
    let found = 0, missing = 0;
    for (const file of res.filePaths) {
      const { name, paths } = await readM3u(file);
      const items = [];
      for (const p of paths) {
        const id = byPath.get(pathKey(p));
        if (id) found++;
        else missing++;
        items.push({ id: id || null, path: p });
      }
      await playlists.create(name, items);
    }
    pushPlaylists();
    return { ok: true, lists: res.filePaths.length, found, missing };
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
    await settings.update({ miniLayout: layout });
    await animateMiniLayout(layout);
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
  handle('files:trash', async (_e, { ids, merge = {} }) => {
    const ok = [];
    const failed = [];
    await freeFiles(ids.map((id) => byId.get(id)).filter(Boolean));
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
    pushDelta(await library.refresh(ok));
    send('plays:changed', plays.data);
    return { trashed: ok.length, failed };
  });

  // --- Autocompletar datos de álbumes
  ipcMain.handle('autofill:start', async (_e, { onlyIds } = {}) => {
    if (autofillJob) autofillJob.cancelled = true;
    const job = { cancelled: false };
    autofillJob = job;
    const albums = groupForAutofill(library.snapshot())
      .map((a) => ({ ...a, missing: missingOf(a) }))
      .filter((a) => a.missing.length && (!onlyIds || onlyIds.includes(a.id)));
    const list = albums.map((a) => ({ id: a.id, title: a.title, artist: a.artist, dir: a.dir, coverId: a.coverId, missing: a.missing, tracks: a.tracks.length }));
    proposals.clear();
    // 1) Lo que se puede deducir sin internet sale de inmediato, para todos los álbumes.
    const locals = albums.map((a) => proposeLocal(a));
    for (const p of locals) proposals.set(p.id, p);
    // 2) Solo se consulta MusicBrainz para los que necesitan algo que no se puede deducir.
    const remote = albums.filter((a, i) => locals[i].remote === 'pending');
    send('autofill:results', locals);
    (async () => {
      let done = 0;
      let errors = 0;
      send('autofill:progress', { done: 0, total: remote.length, running: remote.length > 0 });
      for (const a of remote) {
        if (job.cancelled) break;
        const p = await proposeFor(a, mb);
        if (p.error) {
          errors++;
          if (errors <= 3) log.warn('Autocompletar:', a.title, p.error);
        }
        proposals.set(a.id, p);
        done++;
        send('autofill:result', p);
        send('autofill:progress', { done, total: remote.length, running: true });
        if (done % 10 === 0) mb.saveCache().catch(() => {});
      }
      await mb.saveCache().catch(() => {});
      send('autofill:progress', { done, total: remote.length, running: false, cancelled: job.cancelled });
      if (autofillJob === job) autofillJob = null;
    })().catch((e) => log.error('autocompletar', e));
    return list;
  });

  ipcMain.handle('autofill:cancel', () => {
    if (autofillJob) autofillJob.cancelled = true;
  });

  // Elegir otro resultado de MusicBrainz para un álbum.
  ipcMain.handle('autofill:candidate', async (_e, { id, releaseId }) => {
    const a = groupForAutofill(library.snapshot()).find((x) => x.id === id);
    if (!a) return null;
    const p = await proposeFor(a, mb, { releaseId });
    proposals.set(id, p);
    return p;
  });

  // Aplica lo aprobado. items: [{ id: álbum, keys: [campos elegidos] }]
  handle('autofill:apply', async (_e, items) => {
    const byIdMap = new Map(library.snapshot().map((t) => [t.id, t]));
    const undo = { at: new Date().toISOString(), albums: 0, items: [], covers: [] };
    const okPaths = [];
    const failed = [];
    let coverChanged = false;
    for (const { id, keys } of items) {
      const p = proposals.get(id);
      if (!p) continue;
      const changes = changesFor(p, byIdMap, keys);
      let coverFile;
      if (keys.includes('cover') && p.cover) {
        try {
          const res = await net.fetch(p.cover.downloadUrl, { headers: { 'User-Agent': 'Surco/0.4' } });
          if (!res.ok) throw new Error(`Cover Art Archive respondió ${res.status}`);
          coverFile = path.join(app.getPath('temp'), `surco-cover-${Date.now()}.jpg`);
          await fs.promises.writeFile(coverFile, Buffer.from(await res.arrayBuffer()));
        } catch (e) {
          failed.push({ path: p.dir, error: `Carátula: ${e.message || e}` });
        }
      }
      // Pistas a escribir: las que tienen cambios y, si hay carátula nueva, todas las del álbum.
      const targets = new Map(changes.map((c) => [c.id, c]));
      if (coverFile) for (const tid of p.trackIds) if (!targets.has(tid) && byIdMap.get(tid)) targets.set(tid, { id: tid, path: byIdMap.get(tid).path, changes: {}, before: {} });
      const writes = [...targets.values()];
      if (!writes.length) continue;
      await freeFiles(writes.map((w) => w.path));
      markWritten(writes.map((w) => w.path));
      const res = writeMany(writes.map((w) => ({ path: w.path, changes: w.changes })), coverFile, (pr) => send('task:progress', { label: 'Completando datos', ...pr }));
      okPaths.push(...res.ok);
      failed.push(...res.failed);
      const okSet = new Set(res.ok);
      for (const w of writes) if (okSet.has(w.path)) undo.items.push({ path: w.path, before: w.before, coverAdded: !!coverFile });
      if (coverFile) {
        coverChanged = true;
        fs.promises.rm(coverFile, { force: true }).catch(() => {});
      }
      undo.albums++;
      proposals.delete(id);
    }
    let undoId = null;
    if (undo.items.length) undoId = await saveUndo(path.join(app.getPath('userData'), 'autofill-undo'), undo);
    const delta = await library.refresh(okPaths, { coverChanged });
    if (coverChanged) await Promise.all([...new Set(delta.upserts.map((t) => t.coverId).filter(Boolean))].map((cid) => thumbs.ensure(cid).catch(() => null)));
    pushDelta(delta);
    for (const f of failed) log.warn('Autocompletar no pudo escribir', f.path, f.error);
    return { tracks: okPaths.length, albums: undo.albums, failed, undoId };
  });

  ipcMain.handle('autofill:history', () => listUndo(path.join(app.getPath('userData'), 'autofill-undo')));

  handle('autofill:undo', async (_e, id) => {
    const file = path.join(app.getPath('userData'), 'autofill-undo', `${id}.json`);
    const data = await readJsonSafe(file, null);
    if (!data.data) throw new Error('No se encontró esa operación.');
    const items = data.data.items;
    await freeFiles(items.map((i) => i.path));
    markWritten(items.map((i) => i.path));
    const res = writeMany(items.filter((i) => Object.keys(i.before).length).map((i) => ({ path: i.path, changes: i.before })), undefined);
    // Las carátulas agregadas se quitan.
    const coverItems = items.filter((i) => i.coverAdded).map((i) => ({ path: i.path, changes: {} }));
    const res2 = coverItems.length ? writeMany(coverItems, null) : { ok: [], failed: [] };
    await fs.promises.rm(file, { force: true });
    const delta = await library.refresh([...new Set([...res.ok, ...res2.ok])], { coverChanged: coverItems.length > 0 });
    pushDelta(delta);
    return { reverted: delta.upserts.length, failed: [...res.failed, ...res2.failed] };
  });

  // --- Respaldo y diagnóstico
  ipcMain.handle('backup:export', async () => {
    const day = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(win, {
      title: 'Exportar respaldo de Surco',
      defaultPath: path.join(app.getPath('documents'), `Surco-respaldo-${day}.json`),
      filters: [{ name: 'Respaldo de Surco', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false };
    await library.save();
    plays.saveNow();
    const dataDir = app.getPath('userData');
    const read = async (f) => (await readJsonSafe(path.join(dataDir, f), null)).data;
    await writeJson(res.filePath, { app: 'surco', backupVersion: 1, exportedAt: new Date().toISOString(), settings: settings.data, library: await read('library.json'), plays: plays.data, playlists: { version: 1, lists: playlists.lists } });
    return { ok: true, file: res.filePath, tracks: library.tracks.size };
  });

  ipcMain.handle('backup:import', async () => {
    const res = await dialog.showOpenDialog(win, { title: 'Importar respaldo de Surco', properties: ['openFile'], filters: [{ name: 'Respaldo de Surco', extensions: ['json'] }] });
    if (res.canceled || !res.filePaths[0]) return { ok: false };
    let data;
    try {
      data = JSON.parse(await fs.promises.readFile(res.filePaths[0], 'utf8'));
    } catch {
      return { ok: false, error: 'El archivo no es un respaldo válido.' };
    }
    if (data?.app !== 'surco' || !data.library?.tracks) return { ok: false, error: 'El archivo no es un respaldo de Surco.' };
    const dataDir = app.getPath('userData');
    stopWatcher();
    await writeJson(path.join(dataDir, 'settings.json'), data.settings || {});
    await writeJson(path.join(dataDir, 'library.json'), data.library);
    await writeJson(path.join(dataDir, 'plays.json'), data.plays || {});
    if (data.playlists?.lists) await writeJson(path.join(dataDir, 'playlists.json'), data.playlists);
    log.info('Respaldo importado desde', res.filePaths[0]);
    quitting = true;
    app.relaunch();
    app.exit(0);
    return { ok: true };
  });

  ipcMain.handle('shell:openData', () => shell.openPath(app.getPath('userData')));

  ipcMain.handle('shell:show', (_e, id) => {
    const p = byId.get(id);
    if (p) shell.showItemInFolder(p);
  });
}

// La vista tarjeta del mini se diseña a 320 px de ancho y se escala entera
// (textos, botones y carátula) al cambiar el tamaño de la ventana.
const MINI_BASE = { w: 320, h: 566 };
const MINI_LIMITS = { min: 240, max: 520 };
const MINI_BAR = [470, 76];

function miniTargetSize(layout) {
  if (layout === 'bar') return { width: MINI_BAR[0], height: MINI_BAR[1] };
  const w = Math.max(MINI_LIMITS.min, Math.min(MINI_LIMITS.max, settings.data.miniWidth || MINI_BASE.w));
  return { width: w, height: Math.round(w / (MINI_BASE.w / MINI_BASE.h)) };
}

function applyMiniConstraints(layout) {
  if (layout === 'bar') {
    miniWin.setAspectRatio(0);
    miniWin.setResizable(false);
    miniWin.setMinimumSize(MINI_BAR[0], MINI_BAR[1]);
    miniWin.setMaximumSize(MINI_BAR[0], MINI_BAR[1]);
    return;
  }
  const ratio = MINI_BASE.w / MINI_BASE.h;
  miniWin.setResizable(true);
  miniWin.setMinimumSize(MINI_LIMITS.min, Math.round(MINI_LIMITS.min / ratio));
  miniWin.setMaximumSize(MINI_LIMITS.max, Math.round(MINI_LIMITS.max / ratio));
  miniWin.setAspectRatio(ratio);
}

function applyMiniLayout(layout) {
  if (!miniWin) return;
  applyMiniConstraints(layout);
  const { width, height } = miniTargetSize(layout);
  miniWin.setSize(width, height);
}

// Cambio animado Tarjeta <-> Barra: la ventana cambia de forma en ~240 ms
// anclada a la esquina más cercana y sin salirse de la pantalla.
let miniAnim = null;
function animateMiniLayout(layout, ms = 240) {
  if (!miniWin) return Promise.resolve();
  if (miniAnim) miniAnim.cancel();
  const from = miniWin.getBounds();
  const size = miniTargetSize(layout);
  const area = screen.getDisplayMatching(from).workArea;
  // Se ancla a la esquina de la pantalla más cercana: en la esquina inferior derecha
  // quedan fijos los bordes derecho e inferior; en la superior izquierda, los opuestos.
  const nearRight = area.x + area.width - (from.x + from.width) < from.x - area.x;
  const nearBottom = area.y + area.height - (from.y + from.height) < from.y - area.y;
  let x = nearRight ? from.x + from.width - size.width : from.x;
  let y = nearBottom ? from.y + from.height - size.height : from.y;
  x = Math.min(Math.max(x, area.x), area.x + area.width - size.width);
  y = Math.min(Math.max(y, area.y), area.y + area.height - size.height);
  const to = { x, y, width: size.width, height: size.height };
  miniWin.setAspectRatio(0);
  miniWin.setResizable(true);
  miniWin.setMinimumSize(1, 1);
  miniWin.setMaximumSize(10000, 10000);
  const ease = (k) => 1 - Math.pow(1 - k, 3);
  const t0 = Date.now();
  return new Promise((resolve) => {
    let timer;
    const done = () => {
      clearTimeout(timer);
      miniAnim = null;
      if (miniWin && !miniWin.isDestroyed()) {
        miniWin.setBounds(to);
        applyMiniConstraints(layout);
        log.info('mini', layout, JSON.stringify(miniWin.getBounds()));
      }
      resolve();
    };
    miniAnim = { cancel: () => { clearTimeout(timer); miniAnim = null; resolve(); } };
    const step = () => {
      if (!miniWin || miniWin.isDestroyed()) return done();
      const k = Math.min(1, (Date.now() - t0) / ms);
      if (k >= 1) return done();
      const e = ease(k);
      const lerp = (a, b) => Math.round(a + (b - a) * e);
      miniWin.setBounds({ x: lerp(from.x, to.x), y: lerp(from.y, to.y), width: lerp(from.width, to.width), height: lerp(from.height, to.height) });
      timer = setTimeout(step, 15);
    };
    step();
  });
}

function closeAction() {
  const a = settings.data.closeAction;
  if (a === 'minimize' || a === 'tray' || a === 'quit') return a;
  return settings.data.closeToTray ? 'tray' : 'minimize';
}

function loadRoute(w, hash) {
  if (isDev) return w.loadURL(`${process.env.SURCO_DEV_URL}#${hash}`);
  return w.loadFile(path.join(__dirname, '../dist/index.html'), { hash });
}

const webPreferences = () => ({ preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false });

function iconPath() {
  return path.join(__dirname, '../build/icon.png');
}

// Nota (0.9.1): no se usa setSkipTaskbar. Una ventana oculta ya no tiene botón en la
// barra de tareas; quitarlo además a mano (ITaskbarList::DeleteTab) y luego ocultar
// dejaba en Windows un botón fantasma que no hacía nada.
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
  const b = settings.data.miniBounds;
  miniWin = new BrowserWindow({
    width: MINI_BASE.w,
    height: MINI_BASE.h,
    x: b?.x,
    y: b?.y,
    frame: false,
    resizable: true,
    thickFrame: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    title: 'Surco mini',
    backgroundColor: '#1B2733',
    icon: iconPath(),
    webPreferences: webPreferences()
  });
  miniWin.setAlwaysOnTop(!!settings.data.miniPinned, 'floating');
  applyMiniLayout(settings.data.miniLayout);
  // Si quedó parcialmente fuera de la pantalla (otro monitor, otro tamaño), se acomoda.
  const bounds = miniWin.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - bounds.width);
  const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - bounds.height);
  if (x !== bounds.x || y !== bounds.y) miniWin.setPosition(x, y);
  loadRoute(miniWin, 'mini');
  let saveTimer;
  const saveBounds = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!miniWin || miniWin.isDestroyed()) return;
      if (miniAnim) return saveBounds();
      const { x, y, width } = miniWin.getBounds();
      const patch = { miniBounds: { x, y } };
      if (settings.data.miniLayout !== 'bar') patch.miniWidth = width;
      settings.update(patch);
    }, 400);
  };
  miniWin.on('moved', saveBounds);
  miniWin.on('resized', saveBounds);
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

// Ícono de bandeja: solo el logo, claro para barras de tareas oscuras y oscuro para
// barras claras. Windows guarda el modo de la barra aparte del de las apps.
function taskbarIsLight() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(!nativeTheme.shouldUseDarkColors);
    execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', 'SystemUsesLightTheme'], { windowsHide: true }, (err, out) => {
      if (err) return resolve(false);
      const m = /SystemUsesLightTheme\s+REG_DWORD\s+0x(\d+)/i.exec(out);
      resolve(m ? m[1] !== '0' : false);
    });
  });
}

function trayImage(light) {
  const variant = light ? 'dark' : 'light';
  const img = nativeImage.createEmpty();
  for (const [size, scale] of [[16, 1], [20, 1.25], [24, 1.5], [32, 2], [48, 3]]) {
    const p = path.join(__dirname, `../build/tray-${variant}-${size}.png`);
    const one = nativeImage.createFromPath(p);
    if (!one.isEmpty()) img.addRepresentation({ scaleFactor: scale, width: size, height: size, buffer: one.toPNG() });
  }
  return img.isEmpty() ? nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }) : img;
}

async function refreshTrayIcon() {
  if (!tray) return;
  tray.setImage(trayImage(await taskbarIsLight()));
}

async function createTray() {
  tray = new Tray(trayImage(await taskbarIsLight()));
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
  // Botón cerrar: por omisión minimiza a la barra de tareas (la música sigue).
  // Opciones: seguir en la bandeja (se oculta) o salir. Para salir siempre: «Salir» en la bandeja.
  win.on('close', (e) => {
    if (quitting) return;
    const action = closeAction();
    if (action === 'quit') return;
    e.preventDefault();
    if (action === 'tray') {
      // Solo queda el ícono de la bandeja (al ocultarla, Windows quita su botón).
      win.hide();
    } else win.minimize();
  });
  // Al apagar o cerrar sesión en Windows no se debe frenar el cierre.
  win.on('session-end', () => {
    quitting = true;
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
// Si se abre con archivos de audio (Explorador), la instancia que ya corre los recibe.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else
  app.on('second-instance', (_e, argv) => {
    const files = audioArgs(argv.slice(1), isAudio);
    if (!files.length || !miniWin) showMain(); // con el mini abierto, solo se reproduce
    queueOpen(files);
  });

function takePending() {
  const p = pendingOpen;
  pendingOpen = null;
  return p;
}


app.whenReady().then(async () => {
  if (!gotLock) return;
  const dataDir = app.getPath('userData');
  const backupsDir = path.join(dataDir, 'backups');
  log = new Logger(path.join(dataDir, 'logs'));
  log.info(`Surco ${app.getVersion()} iniciando (Electron ${process.versions.electron}, ${process.platform})`);
  process.on('uncaughtException', (e) => log.error('Excepción no controlada:', e));
  process.on('unhandledRejection', (e) => log.error('Promesa rechazada sin manejar:', e));
  settings = new Settings(path.join(dataDir, 'settings.json'), backupsDir);
  await settings.load();
  library = new Library(dataDir, { backupsDir });
  const src = await library.load();
  if (src === 'bak' || src === 'daily') log.warn(`La biblioteca se cargó desde la copia de respaldo (${src})`);
  log.info(`Biblioteca en caché: ${library.tracks.size} pistas (${Math.round(process.uptime() * 1000)} ms desde el inicio)`);
  thumbs = new Thumbs(path.join(dataDir, 'thumbs'), library);
  reindex();
  organizer = new Organizer(dataDir);
  tagUndo = await new TagUndo(path.join(dataDir, 'tag-undo')).load();
  plays = new Plays(path.join(dataDir, 'plays.json'));
  await plays.load();
  playlists = await new Playlists(path.join(dataDir, 'playlists.json')).load();
  session = (await readJsonSafe(sessionFile(), null)).data;
  dailyBackup(['library.json', 'plays.json', 'settings.json', 'playlists.json'].map((f) => path.join(dataDir, f)), backupsDir).catch((e) => log.warn('respaldo diario', e));
  fpCache = new FingerprintCache(path.join(dataDir, 'fingerprints'));
  mb = new MusicBrainz({ fetchImpl: (url, opts) => net.fetch(url, opts), cacheFile: path.join(dataDir, 'musicbrainz-cache.json') });
  transcoder = new Transcoder(path.join(app.getPath('temp'), 'surco-transcode'));
  registerProtocol();
  registerIpc();
  // Archivos con los que se abrió Surco (doble clic en el Explorador).
  const startFiles = audioArgs(process.argv.slice(app.isPackaged ? 1 : 2), isAudio);
  if (startFiles.length) pendingOpen = await resolveOpen(startFiles);
  // Si Surco está registrado para abrir audio, se actualiza la ruta del programa
  // (por si se movió o se reinstaló en otra carpeta).
  if (app.isPackaged && settings.data.defaultRegistered) registerDefaults(process.execPath).catch((e) => log.warn('re-registro', e));
  await createWindow();
  await createTray();
  updater = startUpdater({ app, log, send: broadcast, enabled: settings.data.autoUpdate !== false });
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
  // La ventana ya muestra la biblioteca en caché; la revisión de cambios va en segundo plano.
  if (settings.data.folders.length) {
    if (process.env.SURCO_SNAPSHOT) await scanAll();
    else setTimeout(() => scanAll(), 1500);
  } else thumbs.backfill().catch(() => {});

  // Captura de pantalla automática para pruebas: SURCO_SNAPSHOT=archivo.png
  if (process.env.SURCO_SNAPSHOT) {
    win.webContents.on('console-message', (e) => log.info('[consola]', e.message || ''));
    for (const [i, js] of (process.env.SURCO_SNAPSHOT_STEPS || '').split('|||').filter(Boolean).entries()) {
      await new Promise((r) => setTimeout(r, 1200));
      // Un paso que empieza con «mini:» se ejecuta en la ventana mini.
      const target = js.startsWith('mini:') && miniWin ? miniWin : win;
      await target.webContents.executeJavaScript(js.replace(/^mini:/, '')).catch((e) => console.error('paso', i, e));
    }
    await new Promise((r) => setTimeout(r, 1500));
    const which = process.env.SURCO_SNAPSHOT_WINDOW;
    const target = which === 'mini' ? miniWin : which === 'tray' ? trayWin : win;
    const img = await target.webContents.capturePage();
    fs.writeFileSync(process.env.SURCO_SNAPSHOT, img.toPNG());
    app.quit();
  }

  systemPreferences.on?.('accent-color-changed', () => broadcast('system:accent', accentColor()));
  nativeTheme.on('updated', () => {
    broadcast('system:accent', accentColor());
    refreshTrayIcon();
  });
});

app.on('before-quit', () => {
  quitting = true;
});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  // Ningún ffmpeg debe quedar vivo (y con archivos abiertos) después de cerrar.
  for (const d of decoders.values()) d.close();
  decoders.clear();
  try {
    plays?.saveNow();
    library?.saveSync();
    saveSessionSync();
  } catch (e) {
    log.error('al guardar al cerrar', e);
  }
  log.info('Surco cerrado');
});

app.on('window-all-closed', () => {
  stopWatcher();
  app.quit();
});
