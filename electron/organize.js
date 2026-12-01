import fs from 'node:fs/promises';
import path from 'node:path';
import { isAudio } from './library.js';
import { readJson, writeJson } from './store.js';

const SIDECAR_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.cue', '.log', '.txt', '.nfo', '.m3u', '.m3u8', '.accurip', '.pdf']);
const PER_TRACK_EXT = ['.lrc']; // archivos que acompañan a una pista concreta (mismo nombre)
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export const TOKENS = ['artista', 'artista_album', 'album', 'año', 'n', 'disco', 'titulo', 'genero', 'formato'];

// Limpia un segmento de ruta para que sea válido en Windows (y en cualquier sistema).
export function sanitize(seg) {
  let s = String(seg)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  if (!s) s = '_';
  if (RESERVED.test(s)) s = `_${s}`;
  return s.slice(0, 120);
}

function tokenValues(t) {
  const artist = t.artist || 'Artista desconocido';
  return {
    artista: artist,
    artista_album: t.albumArtist || artist,
    album: t.album || 'Sin álbum',
    año: t.year ? String(t.year) : 'Sin año',
    n: t.trackNo ? String(t.trackNo).padStart(2, '0') : '00',
    disco: t.discNo ? String(t.discNo) : '1',
    titulo: t.title || path.basename(t.path, path.extname(t.path)),
    genero: t.genre || 'Sin género',
    formato: (t.codec || path.extname(t.path).slice(1)).toUpperCase()
  };
}

// Convierte el patrón en una ruta relativa. Cada "/" del patrón es una carpeta;
// las "/" dentro de un valor (p. ej. "AC/DC") se reemplazan para no crear carpetas extra.
export function renderPattern(pattern, t) {
  const vals = tokenValues(t);
  const segments = pattern.split(/[\\/]/).filter(Boolean).map((seg) =>
    sanitize(seg.replace(/\{([a-zñ_]+)\}/gi, (m, k) => (k.toLowerCase() in vals ? vals[k.toLowerCase()] : m)))
  );
  return path.join(...segments) + path.extname(t.path).toLowerCase();
}

// Calcula los movimientos sin tocar nada. `rootOf` indica en qué carpeta vigilada
// vive cada pista: los archivos se reorganizan dentro de su propia carpeta raíz.
export function plan(tracks, pattern, rootOf) {
  const moves = [];
  const taken = new Map();
  for (const t of tracks) {
    const root = rootOf(t.path);
    if (!root) continue;
    let rel = renderPattern(pattern, t);
    let target = path.join(root, rel);
    let key = target.toLowerCase(); // Windows no distingue mayúsculas
    let i = 2;
    while (taken.has(key) && taken.get(key) !== t.path) {
      const ext = path.extname(rel);
      target = path.join(root, rel.slice(0, -ext.length) + ` (${i++})` + ext);
      key = target.toLowerCase();
    }
    taken.set(key, t.path);
    if (path.resolve(target) !== path.resolve(t.path)) moves.push({ from: t.path, to: target, root });
  }
  return moves;
}

async function moveFile(from, to) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rename(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    await fs.copyFile(from, to);
    await fs.unlink(from);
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

// Un cambio solo de mayúsculas en Windows ("abba" → "ABBA") necesita un paso intermedio.
async function safeMove(from, to) {
  if (from.toLowerCase() === to.toLowerCase() && from !== to) {
    const tmp = from + '.surco-tmp';
    await moveFile(from, tmp);
    await moveFile(tmp, to);
    return;
  }
  if (await exists(to)) throw new Error(`Ya existe: ${to}`);
  await moveFile(from, to);
}

async function removeEmptyDirs(dir, stopAt) {
  let cur = dir;
  while (cur.startsWith(stopAt) && path.resolve(cur) !== path.resolve(stopAt)) {
    try {
      const left = await fs.readdir(cur);
      if (left.length) return;
      await fs.rmdir(cur);
    } catch {
      return;
    }
    cur = path.dirname(cur);
  }
}

export class Organizer {
  constructor(dataDir) {
    this.undoDir = path.join(dataDir, 'undo');
  }

  // Ejecuta el plan. Registra cada movimiento hecho para poder deshacerlo,
  // incluso si la operación falla a mitad de camino.
  async apply(moves, { moveSidecars = true } = {}, onProgress = () => {}) {
    const done = [];
    const failed = [];
    const log = path.join(this.undoDir, `${Date.now()}.json`);
    const persist = () => writeJson(log, { at: new Date().toISOString(), ops: done });
    const lastTargetDir = new Map(); // carpeta origen → carpeta destino de su última pista

    for (let i = 0; i < moves.length; i++) {
      const { from, to, root } = moves[i];
      try {
        await safeMove(from, to);
        done.push({ from, to, kind: 'track', root });
        lastTargetDir.set(path.dirname(from), path.dirname(to));
        for (const ext of PER_TRACK_EXT) {
          const sideFrom = from.slice(0, -path.extname(from).length) + ext;
          if (await exists(sideFrom)) {
            const sideTo = to.slice(0, -path.extname(to).length) + ext;
            await safeMove(sideFrom, sideTo).then(() => done.push({ from: sideFrom, to: sideTo, kind: 'sidecar', root })).catch(() => {});
          }
        }
      } catch (e) {
        failed.push({ from, to, error: String(e.message || e) });
      }
      if (i % 20 === 0) await persist();
      onProgress({ done: i + 1, total: moves.length });
    }

    const roots = new Map(moves.map((m) => [path.dirname(m.from), m.root]));
    for (const [srcDir, dstDir] of lastTargetDir) {
      if (moveSidecars && srcDir !== dstDir) {
        let names = [];
        try {
          names = await fs.readdir(srcDir);
        } catch {}
        // Solo si en la carpeta de origen ya no queda audio: así no se separan
        // carátulas de un álbum que quedó repartido en varias carpetas.
        if (!names.some((n) => isAudio(n))) {
          for (const n of names) {
            if (!SIDECAR_EXT.has(path.extname(n).toLowerCase())) continue;
            const from = path.join(srcDir, n);
            const to = path.join(dstDir, n);
            try {
              await safeMove(from, to);
              done.push({ from, to, kind: 'sidecar', root: roots.get(srcDir) });
            } catch {}
          }
        }
      }
      await removeEmptyDirs(srcDir, roots.get(srcDir));
    }
    await persist();
    return { moved: done.filter((d) => d.kind === 'track'), failed, undoId: path.basename(log, '.json') };
  }

  async history() {
    let files = [];
    try {
      files = (await fs.readdir(this.undoDir)).filter((f) => f.endsWith('.json')).sort().reverse();
    } catch {}
    const out = [];
    for (const f of files.slice(0, 20)) {
      const data = await readJson(path.join(this.undoDir, f), null);
      if (data?.ops?.length) out.push({ id: f.replace('.json', ''), at: data.at, count: data.ops.filter((o) => o.kind === 'track').length });
    }
    return out;
  }

  // Revierte una operación en orden inverso. Devuelve los movimientos revertidos
  // para que la biblioteca actualice sus rutas.
  async undo(id) {
    const file = path.join(this.undoDir, `${id}.json`);
    const data = await readJson(file, null);
    if (!data) throw new Error('No se encontró esa operación.');
    const reverted = [];
    const failed = [];
    for (const op of [...data.ops].reverse()) {
      try {
        await safeMove(op.to, op.from);
        reverted.push({ from: op.to, to: op.from, kind: op.kind });
      } catch (e) {
        failed.push({ path: op.to, error: String(e.message || e) });
      }
    }
    for (const op of data.ops) if (op.root) await removeEmptyDirs(path.dirname(op.to), op.root);
    await fs.rm(file, { force: true });
    return { reverted: reverted.filter((r) => r.kind === 'track'), failed };
  }
}
