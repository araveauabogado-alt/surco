// Historial para deshacer cambios de etiquetas (Edición masiva, por carpeta, artista).
// Antes de escribir se guarda el valor exacto de cada campo que se va a tocar (y las
// carátulas, si cambian). Las carátulas se guardan una sola vez por contenido.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { readJsonSafe, writeJson } from './store.js';
import { readRaw, restoreRaw } from './tags.js';

const KEEP = 20;

export class TagUndo {
  constructor(dir) {
    this.dir = dir;
    this.pics = path.join(dir, 'pics');
    this.file = path.join(dir, 'history.json');
    this.items = [];
  }

  async load() {
    await fs.mkdir(this.pics, { recursive: true });
    const { data } = await readJsonSafe(this.file, { batches: [] });
    this.items = Array.isArray(data?.batches) ? data.batches : [];
    return this;
  }

  history() {
    return this.items.map(({ id, at, label, count, undone }) => ({ id, at, label, count, undone: !!undone }));
  }

  // Guarda el estado previo de cada archivo. items: [{ id, path, changes }]. Devuelve el id.
  async capture(items, coverChanging, label) {
    const keys = [...new Set(items.flatMap((it) => Object.keys(it.changes || {})))];
    const files = [];
    for (const it of items) {
      try {
        const raw = readRaw(it.path, keys, coverChanging);
        const entry = { id: it.id, path: it.path, fields: raw.fields };
        if (raw.pictures) {
          entry.pictures = [];
          for (const p of raw.pictures) {
            const h = crypto.createHash('sha1').update(p.data).digest('hex');
            const f = path.join(this.pics, h + '.bin');
            await fs.writeFile(f, p.data, { flag: 'wx' }).catch((e) => (e.code === 'EEXIST' ? null : Promise.reject(e)));
            entry.pictures.push({ hash: h, mime: p.mime, type: p.type, description: p.description });
          }
        }
        files.push(entry);
      } catch {
        // Si no se puede leer, ese archivo no se podrá deshacer (y probablemente tampoco escribir).
      }
    }
    if (!files.length) return null;
    const batch = { id: crypto.randomBytes(6).toString('hex'), at: new Date().toISOString(), label, count: files.length, files };
    this.items.unshift(batch);
    await this.prune();
    await writeJson(this.file, { batches: this.items });
    return batch.id;
  }

  // Restaura un cambio. resolvePath(id, path) da la ruta actual (por si se movió).
  async undo(id, resolvePath, beforeWrite) {
    const b = this.items.find((x) => x.id === id);
    if (!b) throw new Error('Ese cambio ya no está en el historial.');
    if (b.undone) throw new Error('Ese cambio ya se deshizo.');
    const targets = b.files.map((f) => ({ ...f, now: resolvePath(f.id, f.path) })).filter((f) => f.now);
    await beforeWrite(targets.map((f) => f.now));
    const ok = [];
    const failed = [];
    for (const f of targets) {
      try {
        const raw = { fields: f.fields };
        if (f.pictures) raw.pictures = await Promise.all(f.pictures.map(async (p) => ({ ...p, data: await fs.readFile(path.join(this.pics, p.hash + '.bin')) })));
        restoreRaw(f.now, raw);
        ok.push(f.now);
      } catch (e) {
        failed.push({ path: f.now, error: String(e?.message || e) });
      }
    }
    b.undone = new Date().toISOString();
    await writeJson(this.file, { batches: this.items });
    return { ok, failed, missing: b.files.length - targets.length };
  }

  // Conserva los últimos KEEP cambios y borra las carátulas que ya nadie usa.
  async prune() {
    this.items = this.items.slice(0, KEEP);
    const used = new Set(this.items.flatMap((b) => b.files.flatMap((f) => (f.pictures || []).map((p) => p.hash))));
    for (const name of await fs.readdir(this.pics).catch(() => [])) {
      if (!used.has(name.replace(/\.bin$/, ''))) await fs.rm(path.join(this.pics, name), { force: true });
    }
  }
}
