import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseFile } from 'music-metadata';
import { readJson, writeJson } from './store.js';

export const AUDIO_EXT = new Set(['.flac', '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.aiff', '.aif', '.wma', '.ape', '.wv', '.alac']);
const FOLDER_COVERS = ['cover', 'folder', 'front', 'album', 'albumart'];
const IMG_EXT = ['.jpg', '.jpeg', '.png', '.webp'];

export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 20);
// Id estable: se asigna al leer el archivo por primera vez y se conserva aunque se
// mueva o se editen sus etiquetas, para que la cola de reproducción no se pierda.
const CACHE_VERSION = 3;
const newId = () => crypto.randomBytes(10).toString('hex');

export const isAudio = (p) => AUDIO_EXT.has(path.extname(p).toLowerCase());

async function walk(dir, out) {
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

function first(v) {
  return Array.isArray(v) ? v[0] : v;
}

function fmtLabel(t) {
  const raw = (t.codec || path.extname(t.path).slice(1)).toUpperCase();
  const codec = /LAYER 3|MP3/.test(raw) ? 'MP3' : /ALAC/.test(raw) ? 'ALAC' : /AAC/.test(raw) ? 'AAC' : /VORBIS/.test(raw) ? 'OGG' : /OPUS/.test(raw) ? 'OPUS' : /PCM/.test(raw) ? (path.extname(t.path).slice(1).toUpperCase() || 'PCM') : raw.split(/[\s/]/)[0];
  if (t.lossless && t.sampleRate) {
    const khz = t.sampleRate / 1000;
    return `${codec} ${t.bitsPerSample || 16}/${Number.isInteger(khz) ? khz : khz.toFixed(1)}`;
  }
  if (t.bitrate) return `${codec} ${Math.round(t.bitrate / 1000)}`; // kbps
  return codec;
}

export const VARIOUS = 'Varios artistas';
export const albumArtistOf = (t) => t.albumArtist || (t.compilation || t.inferredVA ? VARIOUS : t.artist) || '';

export function albumKey(t) {
  return `${(albumArtistOf(t) || 'Desconocido').toLowerCase()}\u0000${(t.album || 'Sin álbum').toLowerCase()}`;
}

export class Library {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.cacheFile = path.join(dataDir, 'library.json');
    this.coverDir = path.join(dataDir, 'covers');
    this.tracks = new Map(); // path -> track
    this.covers = {}; // coverId -> archivo de imagen en caché
  }

  async load() {
    let data = await readJson(this.cacheFile, { tracks: [], covers: {} });
    // Si cambia el formato de la caché, se vuelve a leer todo (conservando los ids).
    if (data.version !== CACHE_VERSION) {
      // Se conservan los ids (y con ellos las reproducciones) aunque se vuelva a leer todo.
      this.prevIds = new Map((data.tracks || []).map((t) => [t.path, t.id]));
      data = { tracks: [], covers: data.covers || {} };
    }
    this.tracks = new Map(data.tracks.map((t) => [t.path, t]));
    this.covers = data.covers || {};
  }

  async save() {
    await writeJson(this.cacheFile, { version: CACHE_VERSION, tracks: [...this.tracks.values()], covers: this.covers });
  }

  rootOf(p, roots) {
    const norm = path.resolve(p);
    return roots.map((r) => path.resolve(r)).filter((r) => norm === r || norm.startsWith(r + path.sep)).sort((a, b) => b.length - a.length)[0];
  }

  // Lee un archivo y devuelve el registro de pista. Extrae la carátula incrustada
  // solo si el álbum todavía no tiene una en caché.
  async readTrack(file, stat, prevId) {
    const meta = await parseFile(file, { duration: true, skipCovers: false });
    const c = meta.common;
    const f = meta.format;
    const t = {
      id: prevId || newId(),
      path: file,
      size: stat.size,
      mtime: stat.mtimeMs,
      title: c.title || path.basename(file, path.extname(file)),
      artist: c.artist || first(c.artists) || '',
      albumArtist: c.albumartist || '',
      album: c.album || '',
      year: c.year || null,
      genre: first(c.genre) || '',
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
      replayGainTrack: c.replaygain_track_gain?.dB ?? null,
      replayGainAlbum: c.replaygain_album_gain?.dB ?? null
    };
    t.codecLabel = fmtLabel(t).split(' ')[0];
    t.format = fmtLabel(t);
    const coverId = sha1(albumKey(t));
    if (!this.covers[coverId] || !(await exists(this.covers[coverId]))) {
      const pic = c.picture && c.picture.length ? c.picture[0] : null;
      if (pic) {
        const ext = /png/i.test(pic.format) ? '.png' : '.jpg';
        const out = path.join(this.coverDir, coverId + ext);
        await fs.mkdir(this.coverDir, { recursive: true });
        await fs.writeFile(out, pic.data);
        this.covers[coverId] = out;
      } else {
        const folderImg = await findFolderCover(path.dirname(file));
        if (folderImg) this.covers[coverId] = folderImg;
      }
    }
    t.coverId = this.covers[coverId] ? coverId : null;
    return t;
  }

  // Escaneo incremental: solo vuelve a leer archivos nuevos o modificados.
  async scan(roots, onProgress = () => {}) {
    const files = [];
    for (const r of roots) await walk(r, files);
    const seen = new Set(files);
    let removed = 0;
    for (const p of [...this.tracks.keys()]) {
      if (!seen.has(p)) {
        this.tracks.delete(p);
        removed++;
      }
    }
    let done = 0;
    let changed = 0;
    const errors = [];
    const queue = [...files];
    const worker = async () => {
      while (queue.length) {
        const file = queue.shift();
        try {
          const stat = await fs.stat(file);
          const old = this.tracks.get(file);
          if (!old || old.mtime !== stat.mtimeMs || old.size !== stat.size || (old.coverId && !this.covers[old.coverId])) {
            this.tracks.set(file, await this.readTrack(file, stat, old?.id || this.prevIds?.get(file)));
            changed++;
          }
        } catch (e) {
          errors.push({ path: file, error: String(e.message || e) });
        }
        done++;
        if (done % 25 === 0 || done === files.length) onProgress({ done, total: files.length });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    this.annotate();
    await this.save();
    return { total: files.length, changed, removed, errors };
  }

  // Vuelve a leer una lista concreta de archivos (tras editar etiquetas o detectar cambios).
  async refresh(paths, { coverChanged = false } = {}) {
    for (const p of paths) {
      try {
        const stat = await fs.stat(p);
        if (!isAudio(p)) continue;
        // Si la edición cambió la carátula, se descarta la caché de ese álbum para extraer la nueva.
        const old = this.tracks.get(p);
        if (coverChanged && old?.coverId && this.covers[old.coverId]?.startsWith(this.coverDir)) {
          await fs.rm(this.covers[old.coverId], { force: true });
          delete this.covers[old.coverId];
        }
        this.tracks.set(p, await this.readTrack(p, stat, old?.id));
      } catch {
        this.tracks.delete(p);
      }
    }
    this.annotate();
    await this.save();
  }

  // Tras mover archivos se actualiza la ruta en la caché sin volver a leerlos.
  async movePaths(moves) {
    for (const { from, to } of moves) {
      const t = this.tracks.get(from);
      if (!t) continue;
      this.tracks.delete(from);
      this.tracks.set(to, { ...t, path: to });
    }
    this.annotate();
    await this.save();
  }

  // Marca como compilación ("Varios artistas") los álbumes sin "Artista del álbum"
  // cuyas pistas están en la misma carpeta, con el mismo álbum y distintos artistas.
  annotate() {
    const groups = new Map();
    for (const t of this.tracks.values()) {
      t.inferredVA = false;
      if (t.albumArtist || t.compilation || !t.album) continue;
      const k = `${path.dirname(t.path).toLowerCase()}\u0000${t.album.toLowerCase()}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    }
    for (const g of groups.values()) {
      if (new Set(g.map((t) => (t.artist || '').toLowerCase())).size > 1) for (const t of g) t.inferredVA = true;
    }
  }

  snapshot() {
    return [...this.tracks.values()];
  }

  coverPath(id) {
    return this.covers[id] || null;
  }

  has(p) {
    return this.tracks.has(p);
  }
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
