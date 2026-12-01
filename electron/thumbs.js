import fs from 'node:fs/promises';
import path from 'node:path';
import { nativeImage } from 'electron';

const SIZE = 320;

// Miniaturas de carátulas (unos 300 px, pocos KB) para cuadrículas y listas, y el
// color promedio de cada una para mostrarlo mientras la imagen carga.
export class Thumbs {
  constructor(dir, library) {
    this.dir = dir;
    this.library = library;
    this.pending = new Map();
    this.running = false;
  }

  file(id) {
    return path.join(this.dir, `${id}-${this.library.coverRev[id] || 0}.jpg`);
  }

  async exists(p) {
    try {
      await fs.access(p);
      return true;
    } catch {
      return false;
    }
  }

  // Devuelve la ruta de la miniatura, creándola si hace falta.
  async ensure(id) {
    const out = this.file(id);
    if (await this.exists(out)) return out;
    if (this.pending.has(out)) return this.pending.get(out);
    const job = this.make(id, out).finally(() => this.pending.delete(out));
    this.pending.set(out, job);
    return job;
  }

  async make(id, out) {
    const src = this.library.coverPath(id);
    if (!src) return null;
    const img = nativeImage.createFromBuffer(await fs.readFile(src));
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const small = width > SIZE || height > SIZE ? img.resize(width >= height ? { width: SIZE, quality: 'good' } : { height: SIZE, quality: 'good' }) : img;
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(out, small.toJPEG(82));
    // Color promedio: se reduce a 1×1 píxel (BGRA).
    const px = small.resize({ width: 1, height: 1, quality: 'good' }).toBitmap();
    if (px.length >= 3) {
      const hex = (v) => v.toString(16).padStart(2, '0');
      this.library.coverColor[id] = `#${hex(px[2])}${hex(px[1])}${hex(px[0])}`;
    }
    return out;
  }

  // Crea en segundo plano las miniaturas que falten, de a una, cediendo el turno
  // entre cada una para que la app siga respondiendo.
  async backfill(onDone = () => {}) {
    if (this.running) return;
    this.running = true;
    let made = 0;
    try {
      for (const id of Object.keys(this.library.covers)) {
        if (!(await this.exists(this.file(id))) || !this.library.coverColor[id]) {
          try {
            await fs.rm(this.file(id), { force: true });
            if (await this.make(id, this.file(id))) made++;
          } catch {}
          await new Promise((r) => setImmediate(r));
        }
      }
    } finally {
      this.running = false;
    }
    if (made) {
      this.library.saveSoon();
      onDone(made);
    }
    await this.prune();
  }

  // Borra miniaturas de revisiones viejas o de álbumes que ya no existen.
  async prune() {
    let names = [];
    try {
      names = await fs.readdir(this.dir);
    } catch {
      return;
    }
    const keep = new Set(Object.keys(this.library.covers).map((id) => path.basename(this.file(id))));
    for (const n of names) if (!keep.has(n)) await fs.rm(path.join(this.dir, n), { force: true });
  }
}
