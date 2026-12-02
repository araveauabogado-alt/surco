import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { readJsonSafe } from './store.js';
import { READ_VERSION, joinArtists, scanFiles, readTrack, isAudio as _isAudio, albumKey as _albumKey, albumArtistOf as _albumArtistOf, VARIOUS as _VARIOUS, sha1 as _sha1, AUDIO_EXT as _AUDIO_EXT } from './reader.js';

export const isAudio = _isAudio;
export const albumKey = _albumKey;
export const albumArtistOf = _albumArtistOf;
export const VARIOUS = _VARIOUS;
export const sha1 = _sha1;
export const AUDIO_EXT = _AUDIO_EXT;

const CACHE_VERSION = 3;
const SAVE_EVERY_MS = 8000;

// Lectura en el mismo proceso (pruebas, o si el proceso aparte no está disponible).
export async function inProcessRunner(job, { onBatch, onProgress }) {
  const ctx = { covers: job.covers, coverRev: job.coverRev, coverDir: job.coverDir };
  const res = await scanFiles({
    roots: job.roots,
    known: new Map(job.known.map(([p, mtime, size, id, coverId]) => [p, { mtime, size, id, coverId }])),
    prevIds: new Map(job.prevIds),
    ctx,
    onBatch,
    onProgress
  });
  return { files: res.files, errors: res.errors, changed: res.changed };
}

export class Library {
  constructor(dataDir, { backupsDir } = {}) {
    this.dataDir = dataDir;
    this.backupsDir = backupsDir;
    this.cacheFile = path.join(dataDir, 'library.json');
    this.coverDir = path.join(dataDir, 'covers');
    this.tracks = new Map(); // ruta → pista
    this.covers = {}; // coverId → archivo de imagen
    this.coverRev = {}; // coverId → número de revisión (cambia si cambia la imagen)
    this.coverColor = {}; // coverId → color promedio (para el relleno mientras carga)
    this.prevIds = new Map();
    this.loadSource = 'empty';
    this.saveTimer = null;
    this.lastSave = 0;
    this.saving = null;
  }

  async load() {
    const { data, source } = await readJsonSafe(this.cacheFile, { tracks: [], covers: {} }, this.backupsDir);
    this.loadSource = source;
    let d = data;
    if (d.version !== CACHE_VERSION) {
      // Cambió el formato: se vuelve a leer todo, pero se conservan los ids (y las reproducciones).
      this.prevIds = new Map((d.tracks || []).map((t) => [t.path, t.id]));
      d = { tracks: [], covers: d.covers || {}, coverRev: d.coverRev, coverColor: d.coverColor };
    }
    this.tracks = new Map((d.tracks || []).map((t) => [t.path, t]));
    this.covers = d.covers || {};
    this.coverRev = d.coverRev || {};
    this.coverColor = d.coverColor || {};
    this.annotate();
    return source;
  }

  async save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    // Nunca dos escrituras a la vez.
    while (this.saving) await this.saving;
    this.lastSave = Date.now();
    this.dirty = false;
    const data = JSON.stringify({
      version: CACHE_VERSION,
      savedAt: new Date().toISOString(),
      tracks: [...this.tracks.values()],
      covers: this.covers,
      coverRev: this.coverRev,
      coverColor: this.coverColor
    });
    this.saving = (async () => {
      const tmp = `${this.cacheFile}.${process.pid}.tmp`;
      await fs.mkdir(path.dirname(this.cacheFile), { recursive: true });
      await fs.writeFile(tmp, data);
      // Si mientras tanto la app guardó al cerrar, esta copia ya es vieja: se descarta.
      if (this.closedSync) return fs.rm(tmp, { force: true });
      try {
        await fs.rm(`${this.cacheFile}.bak`, { force: true });
        await fs.rename(this.cacheFile, `${this.cacheFile}.bak`);
      } catch {}
      if (this.closedSync) return fs.rm(tmp, { force: true });
      await fs.rename(tmp, this.cacheFile);
    })().finally(() => (this.saving = null));
    await this.saving;
  }

  // Guardado inmediato y síncrono al cerrar la app si quedó algo pendiente.
  // También cubre un guardado que quedó a medias al cerrar (si no, se perdería).
  saveSync() {
    if (!this.dirty && !this.saving) return;
    this.dirty = false;
    this.closedSync = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const tmp = `${this.cacheFile}.sync.tmp`;
    fss.writeFileSync(tmp, JSON.stringify({ version: CACHE_VERSION, savedAt: new Date().toISOString(), tracks: [...this.tracks.values()], covers: this.covers, coverRev: this.coverRev, coverColor: this.coverColor }));
    // El guardado asíncrono pudo dejar el principal ya movido a ".bak": solo se rota si existe.
    try {
      if (fss.existsSync(this.cacheFile)) {
        fss.rmSync(`${this.cacheFile}.bak`, { force: true });
        fss.renameSync(this.cacheFile, `${this.cacheFile}.bak`);
      }
    } catch {}
    fss.renameSync(tmp, this.cacheFile);
  }

  // Guarda pronto, pero como mucho una vez cada pocos segundos.
  saveSoon() {
    this.dirty = true;
    if (this.saveTimer) return;
    const wait = Math.max(0, SAVE_EVERY_MS - (Date.now() - this.lastSave));
    this.saveTimer = setTimeout(() => this.save().catch(() => {}), wait);
  }

  rootOf(p, roots) {
    const norm = path.resolve(p);
    return roots.map((r) => path.resolve(r)).filter((r) => norm === r || norm.startsWith(r + path.sep)).sort((a, b) => b.length - a.length)[0];
  }

  ctx() {
    return { covers: this.covers, coverRev: this.coverRev, coverDir: this.coverDir };
  }

  // Escaneo incremental. `runner` hace el trabajo pesado (en el proceso principal se
  // usa un proceso aparte). Los resultados llegan por lotes y se guardan a medida que
  // avanzan: si la app se cierra a mitad de camino, lo leído no se pierde.
  async scan(roots, onProgress = () => {}, runner = inProcessRunner) {
    const job = {
      roots,
      known: [...this.tracks.values()].map((t) => [t.path, t.rv === READ_VERSION ? t.mtime : -1, t.size, t.id, t.coverId]),
      prevIds: [...this.prevIds.entries()],
      covers: this.covers,
      coverRev: this.coverRev,
      coverDir: this.coverDir
    };
    const res = await runner(job, {
      onBatch: async ({ tracks, covers, coverRev }) => {
        Object.assign(this.covers, covers);
        Object.assign(this.coverRev, coverRev);
        for (const t of tracks) {
          // Hasta que termine el escaneo se conserva la deducción de "varios artistas"
          // (evita que un álbum se parta un momento en la biblioteca).
          const prev = this.tracks.get(t.path);
          if (prev?.inferredVA && !t.albumArtist && !t.compilation) {
            t.inferredVA = true;
            if (prev.inferredArtist) t.inferredArtist = prev.inferredArtist;
          }
          this.tracks.set(t.path, t);
        }
        // Guardado progresivo: como mucho cada pocos segundos, sin esperar al final.
        if (Date.now() - this.lastSave > SAVE_EVERY_MS) await this.save();
        else this.saveSoon();
      },
      onProgress
    });
    const seen = new Set(res.files);
    let removed = 0;
    for (const p of [...this.tracks.keys()]) {
      if (!seen.has(p)) {
        this.tracks.delete(p);
        removed++;
      }
    }
    this.prevIds = new Map();
    this.annotate();
    await this.save();
    return { total: res.files.length, changed: res.changed, removed, errors: res.errors };
  }

  // Vuelve a leer archivos concretos. Devuelve lo que cambió para avisar solo eso a la interfaz.
  async refresh(paths, { coverChanged = false } = {}) {
    const upserts = [];
    const removes = [];
    for (const p of paths) {
      const old = this.tracks.get(p);
      try {
        const stat = await fs.stat(p);
        if (!isAudio(p)) continue;
        // Si la edición cambió la carátula, se descarta la caché de ese álbum para extraer la nueva.
        if (coverChanged && old?.coverId && this.covers[old.coverId]?.startsWith(this.coverDir)) {
          await fs.rm(this.covers[old.coverId], { force: true });
          delete this.covers[old.coverId];
          delete this.coverColor[old.coverId];
        }
        const t = await readTrack(p, stat, old?.id, this.ctx());
        this.tracks.set(p, t);
        upserts.push(t);
      } catch {
        if (old) removes.push(old.id);
        this.tracks.delete(p);
      }
    }
    upserts.push(...this.annotate());
    this.saveSoon();
    return { upserts: dedupe(upserts), removes };
  }

  // Tras mover archivos se actualiza la ruta en la caché sin volver a leerlos.
  async movePaths(moves) {
    const upserts = [];
    for (const { from, to } of moves) {
      const t = this.tracks.get(from);
      if (!t) continue;
      this.tracks.delete(from);
      const n = { ...t, path: to };
      this.tracks.set(to, n);
      upserts.push(n);
    }
    upserts.push(...this.annotate());
    await this.save();
    return { upserts: dedupe(upserts), removes: [] };
  }

  // Marca como compilación ("Varios artistas") los álbumes sin "Artista del álbum"
  // cuyas pistas están en la misma carpeta, con el mismo álbum y distintos artistas.
  // Devuelve las pistas cuya marca cambió.
  annotate() {
    const sig = (t) => `${!!t.inferredVA}\u0000${t.inferredArtist || ''}`;
    const before = new Map([...this.tracks.values()].map((t) => [t.path, sig(t)]));
    const groups = new Map();
    for (const t of this.tracks.values()) {
      t.inferredVA = false;
      delete t.inferredArtist;
      if (t.albumArtist || t.compilation || !t.album) continue;
      const k = `${path.dirname(t.path).toLowerCase()}\u0000${t.album.toLowerCase()}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    }
    for (const g of groups.values()) {
      if (new Set(g.map((t) => (t.artist || '').toLowerCase())).size <= 1) continue;
      // Hasta 3 artistas: se nombran ("A & B", "A, B & C"); más, "Varios artistas".
      const ordered = [...g].sort((a, b) => (a.discNo || 1) - (b.discNo || 1) || (a.trackNo || 0) - (b.trackNo || 0));
      const names = joinArtists(ordered.map((t) => t.artist));
      const count = new Set(ordered.map((t) => (t.artist || '').trim().toLowerCase()).filter(Boolean)).size;
      for (const t of g) {
        t.inferredVA = true;
        if (count <= 3) t.inferredArtist = names;
      }
    }
    return [...this.tracks.values()].filter((t) => before.get(t.path) !== sig(t));
  }

  snapshot() {
    return [...this.tracks.values()];
  }

  coverPath(id) {
    return this.covers[id] || null;
  }

  // Revisión y color de cada carátula, para la interfaz.
  coverMeta() {
    const out = {};
    for (const id of Object.keys(this.covers)) out[id] = { rev: this.coverRev[id] || 0, color: this.coverColor[id] || null };
    return out;
  }

  has(p) {
    return this.tracks.has(p);
  }
}

function dedupe(list) {
  const m = new Map();
  for (const t of list) m.set(t.id, t);
  return [...m.values()];
}
