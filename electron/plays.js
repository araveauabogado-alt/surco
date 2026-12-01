import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from './store.js';

// Conteo de reproducciones por id de pista (los ids no cambian al mover o editar).
export class Plays {
  constructor(file) {
    this.file = file;
    this.data = {};
    this.timer = null;
  }
  async load() {
    this.data = await readJson(this.file, {});
  }
  add(id) {
    const e = this.data[id] || { count: 0, last: 0 };
    e.count++;
    e.last = Date.now();
    this.data[id] = e;
    this.saveSoon();
    return e;
  }
  // Al borrar un duplicado, sus reproducciones pasan a la copia que se conserva.
  merge(fromId, toId) {
    const a = this.data[fromId];
    if (!a) return;
    const b = this.data[toId] || { count: 0, last: 0 };
    this.data[toId] = { count: a.count + b.count, last: Math.max(a.last, b.last) };
    delete this.data[fromId];
    this.saveSoon();
  }
  // Guardado inmediato al cerrar la app, para no perder la última reproducción.
  saveNow() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data));
  }
  saveSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      writeJson(this.file, this.data).catch(() => {});
    }, 1500);
  }
}
