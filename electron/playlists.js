// Listas de reproducción guardadas (playlists.json en la carpeta de datos).
// Cada elemento guarda el id de la pista y su ruta: el id sigue a la pista aunque se
// mueva dentro de Surco, y la ruta sirve para recuperarla si el id se perdió y para
// emparejar la lista con Plex más adelante (Plex lee la misma carpeta).
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { readJsonSafe, writeJson } from './store.js';

const newId = () => crypto.randomBytes(8).toString('hex');
const now = () => new Date().toISOString();

export class Playlists {
  constructor(file) {
    this.file = file;
    this.lists = [];
    this.chain = Promise.resolve();
  }

  async load() {
    const { data } = await readJsonSafe(this.file, { version: 1, lists: [] });
    this.lists = Array.isArray(data?.lists) ? data.lists.filter((l) => l && l.id && Array.isArray(l.items)) : [];
    return this;
  }

  // Las escrituras van en fila para que dos cambios seguidos no se pisen.
  save() {
    const data = { version: 1, lists: this.lists };
    this.chain = this.chain.then(() => writeJson(this.file, data)).catch(() => {});
    return this.chain;
  }

  get(id) {
    return this.lists.find((l) => l.id === id) || null;
  }

  // Resumen para la interfaz: elementos con el id vigente (se repara por ruta si hace falta).
  summary(byId, byPath) {
    return this.lists.map((l) => ({
      id: l.id,
      name: l.name,
      updated: l.updated,
      ids: l.items.map((it) => resolveItem(it, byId, byPath)).filter(Boolean)
    }));
  }

  async create(name, items) {
    const l = { id: newId(), name: cleanName(name), created: now(), updated: now(), items: normItems(items) };
    this.lists.push(l);
    await this.save();
    return l;
  }

  async rename(id, name) {
    const l = this.get(id);
    if (!l) throw new Error('La lista no existe');
    l.name = cleanName(name);
    l.updated = now();
    await this.save();
    return l;
  }

  async remove(id) {
    const before = this.lists.length;
    this.lists = this.lists.filter((l) => l.id !== id);
    if (this.lists.length !== before) await this.save();
  }

  async add(id, items) {
    const l = this.get(id);
    if (!l) throw new Error('La lista no existe');
    l.items.push(...normItems(items));
    l.updated = now();
    await this.save();
    return l;
  }

  async setItems(id, items) {
    const l = this.get(id);
    if (!l) throw new Error('La lista no existe');
    l.items = normItems(items);
    l.updated = now();
    await this.save();
    return l;
  }

  // Cuando una pista cambia de ruta (Organizar), se actualiza en las listas.
  async updatePaths(byId) {
    let changed = false;
    for (const l of this.lists) {
      for (const it of l.items) {
        const p = byId.get(it.id);
        if (p && p !== it.path) {
          it.path = p;
          changed = true;
        }
      }
    }
    if (changed) await this.save();
  }
}

function cleanName(name) {
  const n = String(name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
  return n || 'Lista sin nombre';
}

function normItems(items) {
  return (items || []).filter((it) => it && (it.id || it.path)).map((it) => ({ id: it.id || null, path: it.path || null }));
}

function resolveItem(it, byId, byPath) {
  if (it.id && byId.has(it.id)) return it.id;
  if (it.path) {
    const id = byPath.get(pathKey(it.path));
    if (id) return id;
  }
  return null;
}

// Windows no distingue mayúsculas en las rutas.
export const pathKey = (p) => path.resolve(String(p)).normalize('NFC').toLowerCase();

// .m3u8 (UTF-8): nombres y rutas en japonés sin problemas. Rutas absolutas.
export function toM3u8(name, entries) {
  const lines = ['#EXTM3U', `#PLAYLIST:${name}`];
  for (const e of entries) {
    if (!e.path) continue;
    lines.push(`#EXTINF:${Math.round(e.duration || -1)},${[e.artist, e.title].filter(Boolean).join(' - ')}`);
    lines.push(e.path);
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

// Lee .m3u/.m3u8: devuelve el nombre (si lo trae) y las rutas, resueltas respecto del archivo.
export async function readM3u(file) {
  let text = await fs.readFile(file, 'utf8');
  text = text.replace(/^﻿/, '');
  const base = path.dirname(file);
  let name = path.basename(file, path.extname(file));
  const paths = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#PLAYLIST:')) {
      name = line.slice(10).trim() || name;
      continue;
    }
    if (line.startsWith('#')) continue;
    if (/^[a-z][a-z0-9+.-]+:\/\//i.test(line) && !line.startsWith('file://')) continue; // URLs: no se importan
    let p = line.startsWith('file://') ? decodeURIComponent(line.replace(/^file:\/\/\/?/, '')) : line;
    if (!path.isAbsolute(p) && !/^[a-z]:[\\/]/i.test(p)) p = path.join(base, p);
    paths.push(p);
  }
  return { name, paths };
}
