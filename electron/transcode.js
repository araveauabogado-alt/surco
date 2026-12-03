import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Chromium no reproduce ALAC, WMA, APE ni WavPack. Esas pistas se convierten una
// vez a FLAC (sin pérdida) en una caché local y se sirven desde ahí.
const NEEDS = new Set(['ALAC', 'WMA', 'APE', 'WV', 'WAVPACK', 'MONKEY', 'TTA']);
const EXT_NEEDS = new Set(['.wma', '.ape', '.wv', '.tta']);
const KEEP = 40; // pistas convertidas que se conservan en caché

// ffmpeg propio, solo de audio (scripts/ffmpeg/build.sh): instalado, va en
// resources/ffmpeg; en desarrollo se busca en vendor/ y, si no está, el del sistema.
function findFfmpeg() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.resourcesPath && path.join(process.resourcesPath, 'ffmpeg', exe),
    path.join(here, '..', 'vendor', 'ffmpeg', `${process.platform}-${process.arch}`, exe)
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  return 'ffmpeg';
}
export const ffmpegPath = findFfmpeg();

export function needsTranscode(t) {
  return NEEDS.has((t.codecLabel || '').toUpperCase()) || EXT_NEEDS.has(path.extname(t.path).toLowerCase());
}

export class Transcoder {
  constructor(dir) {
    this.dir = dir;
    this.jobs = new Map();
  }

  async get(t) {
    const out = path.join(this.dir, `${t.id}-${Math.round(t.mtime)}.flac`);
    try {
      await fs.access(out);
      return out;
    } catch {}
    if (!this.jobs.has(out)) {
      const job = this.run(t.path, out).finally(() => this.jobs.delete(out));
      this.jobs.set(out, job);
    }
    return this.jobs.get(out);
  }

  async run(input, out) {
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = out + '.part';
    await new Promise((resolve, reject) => {
      const p = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-map', '0:a:0', '-c:a', 'flac', '-f', 'flac', tmp], { windowsHide: true });
      let err = '';
      p.stderr.on('data', (d) => (err += d));
      p.on('error', (e) => reject(e.code === 'ENOENT' ? new Error('Falta ffmpeg para reproducir este formato.') : e));
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || `ffmpeg terminó con código ${code}`))));
    });
    await fs.rename(tmp, out);
    this.prune().catch(() => {});
    return out;
  }

  async prune() {
    const files = await fs.readdir(this.dir);
    const stats = await Promise.all(files.filter((f) => f.endsWith('.flac')).map(async (f) => ({ f, t: (await fs.stat(path.join(this.dir, f))).mtimeMs })));
    stats.sort((a, b) => b.t - a.t);
    for (const { f } of stats.slice(KEEP)) await fs.rm(path.join(this.dir, f), { force: true });
  }
}
