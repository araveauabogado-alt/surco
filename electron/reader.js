// Lectura de archivos de audio: recorrido de carpetas, etiquetas y carátulas.
// Se usa tanto desde el proceso principal (refrescos puntuales) como desde el
// proceso de lectura en segundo plano (scan-worker.js), así que no depende de Electron.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseFile } from 'music-metadata';
import { fixControls } from './textkey.js';

export const AUDIO_EXT = new Set(['.flac', '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.aiff', '.aif', '.wma', '.ape', '.wv', '.alac']);
const FOLDER_COVERS = ['cover', 'folder', 'front', 'album', 'albumart'];
const IMG_EXT = ['.jpg', '.jpeg', '.png'];

export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 20);
// Id estable: se asigna al leer el archivo por primera vez y se conserva aunque se
// mueva o se editen sus etiquetas, para que la cola y las reproducciones no se pierdan.
export const newId = () => crypto.randomBytes(10).toString('hex');
export const isAudio = (p) => AUDIO_EXT.has(path.extname(p).toLowerCase());

export const VARIOUS = 'Varios artistas';
// Versión de lectura: las pistas leídas con una versión anterior se vuelven a leer
// en el próximo escaneo (sin vaciar la biblioteca mientras tanto).
export const READ_VERSION = 5; // 3: etiquetas de orden. 4: revisar carátulas cambiadas por fuera (Mp3tag, cover.jpg). 5: todos los géneros, no solo el primero

// Une artistas según la norma: "A", "A & B", "A, B & C".
export function joinArtists(list) {
  const seen = new Set();
  const names = [];
  for (const n of list) {
    const v = String(n || '').trim();
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase());
      names.push(v);
    }
  }
  if (names.length <= 2) return names.join(' & ');
  return `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`;
}

// Separa valores múltiples guardados en un solo texto ("A; B", "A / B", y en japonés
// "A；B", "A ／ B"). No se separa por "/" sin espacios (AC/DC), ni por "&" o ","
// (nombres de grupos), ni por "・", "×" o "、" (son parte de nombres japoneses).
export const splitArtists = (s) => String(s || '').split(/\s*[;\uFF1B]\s*|\s+[\/\uFF0F]\s+|\u0000/).map((x) => x.trim()).filter(Boolean);

const artistsOf = (single, plural) => joinArtists((plural?.length ? plural : [single]).flatMap(splitArtists));

// Artista del álbum efectivo: la etiqueta; si es compilación, "Varios artistas"; si se
// dedujo que el álbum tiene varios artistas, sus nombres unidos (hasta 3) o "Varios artistas".
export const albumArtistOf = (t) => t.albumArtist || (t.compilation ? VARIOUS : t.inferredVA ? t.inferredArtist || VARIOUS : t.artist) || '';
export function albumKey(t) {
  return `${(albumArtistOf(t) || 'Desconocido').toLowerCase()}\u0000${(t.album || 'Sin álbum').toLowerCase()}`;
}

export async function walk(dir, out = []) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === '$RECYCLE.BIN' || e.name === 'System Volume Information') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, out);
    else if (e.isFile() && isAudio(full)) out.push(full);
  }
  return out;
}

const first = (v) => (Array.isArray(v) ? v[0] : v);

function fmtLabel(t) {
  const raw = (t.codec || path.extname(t.path).slice(1)).toUpperCase();
  const codec = /LAYER 3|MP3/.test(raw) ? 'MP3' : /ALAC/.test(raw) ? 'ALAC' : /AAC/.test(raw) ? 'AAC' : /VORBIS/.test(raw) ? 'OGG' : /OPUS/.test(raw) ? 'OPUS' : /PCM/.test(raw) ? path.extname(t.path).slice(1).toUpperCase() || 'PCM' : raw.split(/[\s/]/)[0];
  if (t.lossless && t.sampleRate) {
    const khz = t.sampleRate / 1000;
    return `${codec} ${t.bitsPerSample || 16}/${Number.isInteger(khz) ? khz : khz.toFixed(1)}`;
  }
  if (t.bitrate) return `${codec} ${Math.round(t.bitrate / 1000)}`;
  return codec;
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

const folderCoverCache = new Map();
// Al cambiar una imagen de la carpeta (vigilancia) se olvida lo que se sabía de esa carpeta.
export const forgetFolderCover = (dir) => folderCoverCache.delete(dir);
export const isImage = (p) => IMG_EXT.includes(path.extname(p).toLowerCase());
async function findFolderCover(dir) {
  if (folderCoverCache.has(dir)) return folderCoverCache.get(dir);
  let found = null;
  try {
    const names = await fs.readdir(dir);
    const imgs = names.filter((n) => IMG_EXT.includes(path.extname(n).toLowerCase()));
    found = imgs.find((n) => FOLDER_COVERS.includes(path.basename(n, path.extname(n)).toLowerCase())) || imgs[0] || null;
    if (found) found = path.join(dir, found);
  } catch {}
  folderCoverCache.set(dir, found);
  return found;
}

// Carátula del álbum (una por álbum, en ctx.covers). Se extrae la incrustada o se usa la
// imagen de la carpeta. Si el archivo se modificó después de guardar la carátula (por
// ejemplo, Mp3tag cambió la imagen) y la imagen es distinta, se reemplaza y sube la
// revisión, así la interfaz y las miniaturas toman la nueva.
async function updateCover(coverId, file, stat, pic, ctx) {
  const cur = ctx.covers[coverId];
  const have = cur && (await exists(cur));
  const rev = ctx.coverRev[coverId] || 0;
  const newer = stat.mtimeMs > rev;
  if (pic) {
    const inCache = have && cur.startsWith(ctx.coverDir);
    if (have && inCache && !newer) return;
    if (have && inCache) {
      try {
        if (Buffer.compare(await fs.readFile(cur), Buffer.from(pic.data)) === 0) return;
      } catch {}
    }
    const ext = /png/i.test(pic.format) ? '.png' : '.jpg';
    const out = path.join(ctx.coverDir, coverId + ext);
    await fs.mkdir(ctx.coverDir, { recursive: true });
    await fs.writeFile(out, pic.data);
    if (inCache && cur !== out) await fs.rm(cur, { force: true }).catch(() => {});
    ctx.covers[coverId] = out;
    ctx.coverRev[coverId] = Date.now();
    return;
  }
  // Sin imagen incrustada: imagen de la carpeta (cover.jpg, folder.jpg…), salvo que el
  // álbum ya tenga una incrustada de otra de sus pistas.
  if (have && cur.startsWith(ctx.coverDir)) return;
  const folderImg = await findFolderCover(path.dirname(file));
  if (!folderImg) return;
  let imgTime = 0;
  try {
    imgTime = (await fs.stat(folderImg)).mtimeMs;
  } catch {}
  if (have && cur === folderImg && imgTime <= rev) return;
  ctx.covers[coverId] = folderImg;
  ctx.coverRev[coverId] = Math.max(Date.now(), rev + 1);
}

// Campos de texto que salen de las etiquetas.
const TEXT_FIELDS = ['title', 'artist', 'albumArtist', 'album', 'genre', 'albumSort', 'artistSort', 'albumArtistSort'];
// Pista leída antes de corregir los caracteres rotos: solo esas se vuelven a leer (sin
// subir READ_VERSION, que obligaría a releer toda la biblioteca).
export const needsTextFix = (t) => TEXT_FIELDS.some((k) => t[k] && fixControls(t[k]) !== t[k]);

// ctx: { covers: {id: ruta}, coverRev: {id: número}, coverDir }
export async function readTrack(file, stat, prevId, ctx) {
  const meta = await parseFile(file, { duration: true, skipCovers: false });
  const c = meta.common;
  const f = meta.format;
  const t = {
    id: prevId || newId(),
    path: file,
    size: stat.size,
    mtime: stat.mtimeMs,
    title: c.title || path.basename(file, path.extname(file)),
    artist: artistsOf(c.artist, c.artists),
    albumArtist: artistsOf(c.albumartist, c.albumartists),
    rv: READ_VERSION,
    album: c.album || '',
    year: c.year || null,
    // Todos los géneros (algunos formatos guardan varios valores), unidos con «; ».
    genre: [...new Set((Array.isArray(c.genre) ? c.genre : [c.genre]).filter(Boolean).map((g) => String(g).trim()).filter(Boolean))].join('; '),
    trackNo: c.track?.no || null,
    trackTotal: c.track?.of || null,
    discNo: c.disk?.no || null,
    duration: f.duration || 0,
    codec: f.codec || f.container || '',
    lossless: !!f.lossless,
    sampleRate: f.sampleRate || null,
    bitsPerSample: f.bitsPerSample || null,
    bitrate: f.bitrate || null,
    hasEmbeddedCover: !!(c.picture && c.picture.length),
    compilation: !!c.compilation,
    // Etiquetas de orden (lecturas en kana, "Beatles, The"): solo si existen.
    albumSort: c.albumsort || undefined,
    artistSort: c.artistsort || undefined,
    albumArtistSort: c.albumartistsort || undefined
  };
  for (const k of TEXT_FIELDS) t[k] = fixControls(t[k]);
  t.format = fmtLabel(t);
  t.codecLabel = t.format.split(' ')[0];
  const coverId = sha1(albumKey(t));
  await updateCover(coverId, file, stat, c.picture && c.picture.length ? c.picture[0] : null, ctx);
  t.coverId = ctx.covers[coverId] ? coverId : null;
  return t;
}

// Recorre las carpetas y lee solo lo nuevo o modificado.
// known: Map ruta → { mtime, size, id, coverId } de lo que ya está en caché.
// Entrega los resultados en lotes con onBatch para que se puedan ir guardando.
export async function scanFiles({ roots, known, prevIds, ctx, onBatch, onProgress, batchSize = 200, concurrency = 6 }) {
  const files = [];
  for (const r of roots) await walk(r, files);
  let done = 0;
  let changed = 0;
  const errors = [];
  let batch = [];
  let lastCovers = { ...ctx.covers };
  const flush = async () => {
    if (!batch.length) return;
    const newCovers = {};
    for (const [k, v] of Object.entries(ctx.covers)) if (lastCovers[k] !== v) newCovers[k] = v;
    lastCovers = { ...ctx.covers };
    const out = batch;
    batch = [];
    const revs = {};
    for (const k of Object.keys(newCovers)) revs[k] = ctx.coverRev[k];
    await onBatch({ tracks: out, covers: newCovers, coverRev: revs });
  };
  const queue = [...files];
  const work = async () => {
    while (queue.length) {
      const file = queue.shift();
      try {
        const stat = await fs.stat(file);
        const old = known.get(file);
        if (!old || old.mtime !== stat.mtimeMs || old.size !== stat.size || (old.coverId && !ctx.covers[old.coverId])) {
          // Primero se lee y después se agrega: "batch" puede haberse reemplazado mientras tanto.
          const t = await readTrack(file, stat, old?.id || prevIds?.get(file), ctx);
          batch.push(t);
          changed++;
          if (batch.length >= batchSize) await flush();
        }
      } catch (e) {
        errors.push({ path: file, error: String(e.message || e) });
      }
      done++;
      if (done % 50 === 0 || done === files.length) onProgress({ done, total: files.length });
    }
  };
  await Promise.all(Array.from({ length: concurrency }, work));
  await flush();
  return { files, changed, errors };
}
