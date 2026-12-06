import fs from 'node:fs/promises';
import path from 'node:path';

// Escritura segura de JSON:
// 1) se escribe en un archivo temporal;
// 2) la versión actual pasa a ser la copia ".bak";
// 3) el temporal ocupa su lugar.
// Si la app se cierra en cualquier punto, queda o la versión nueva o la anterior.
export async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data));
  try {
    await fs.rm(`${file}.bak`, { force: true });
    await fs.rename(file, `${file}.bak`);
  } catch {}
  await fs.rename(tmp, file);
}

async function tryRead(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

// Lee un JSON; si falta o está dañado usa la copia ".bak" y, si tampoco sirve,
// el respaldo diario más reciente. `source` indica de dónde salió.
export async function readJsonSafe(file, fallback, backupsDir) {
  try {
    return { data: await tryRead(file), source: 'main' };
  } catch {}
  try {
    return { data: await tryRead(`${file}.bak`), source: 'bak' };
  } catch {}
  if (backupsDir) {
    try {
      const base = path.basename(file, '.json');
      const list = (await fs.readdir(backupsDir)).filter((f) => f.startsWith(base + '-') && f.endsWith('.json')).sort().reverse();
      for (const f of list) {
        try {
          return { data: await tryRead(path.join(backupsDir, f)), source: 'daily' };
        } catch {}
      }
    } catch {}
  }
  return { data: fallback, source: 'empty' };
}

export async function readJson(file, fallback) {
  return (await readJsonSafe(file, fallback)).data;
}

// Copia diaria de los archivos importantes; se conservan las últimas `keep`.
export async function dailyBackup(files, backupsDir, keep = 5) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  await fs.mkdir(backupsDir, { recursive: true });
  for (const file of files) {
    const base = path.basename(file, '.json');
    const target = path.join(backupsDir, `${base}-${day}.json`);
    try {
      await fs.access(target);
      continue; // ya hay respaldo de hoy
    } catch {}
    try {
      JSON.parse(await fs.readFile(file, 'utf8')); // solo se respalda lo que está sano
      await fs.copyFile(file, target);
    } catch {
      continue;
    }
    const old = (await fs.readdir(backupsDir)).filter((f) => f.startsWith(base + '-') && f.endsWith('.json')).sort().reverse();
    for (const f of old.slice(keep)) await fs.rm(path.join(backupsDir, f), { force: true });
  }
}

export const DEFAULT_SETTINGS = {
  folders: [],
  theme: 'dark',
  accentMode: 'auto', // auto (énfasis de Windows) | menta | ambar | lavanda | cielo | custom
  accentHex: '',
  volume: 0.8,
  replayGain: 'off',
  crossfade: false, // fundido automático entre temas (antes: segundos; > 0 = encendido)
  fadeAlwaysLists: [], // listas que funden siempre, aunque las pistas sean del mismo álbum
  genreRules: { canon: {}, detach: {}, merge: {}, ok: {} }, // Análisis › Géneros: decisiones (nunca se escriben en los archivos)
  closeToTray: false,
  closeAction: null, // 'minimize' | 'tray' | 'quit' (null: según closeToTray, o minimizar)
  miniPinned: false,
  miniLayout: 'card', // card | bar
  miniBounds: null,
  miniWidth: 320,
  miniTimeMode: 'elapsed', // elapsed | remaining
  eq: { on: false, preset: 'flat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, custom: {} }
};

const OBSOLETE = ['pattern', 'moveSidecars', 'organizeMode', 'renameFiles'];

export class Settings {
  constructor(file, backupsDir) {
    this.file = file;
    this.backupsDir = backupsDir;
    this.data = { ...DEFAULT_SETTINGS };
  }
  async load() {
    const { data } = await readJsonSafe(this.file, {}, this.backupsDir);
    this.data = { ...DEFAULT_SETTINGS, ...data };
    // Ajustes de las herramientas de edición quitadas en la 0.11.0.
    for (const k of OBSOLETE) delete this.data[k];
    return this.data;
  }
  // Las escrituras van en fila: dos cambios seguidos (p. ej. ubicación del mini y vista)
  // usaban el mismo archivo temporal y el segundo fallaba.
  async update(patch) {
    this.data = { ...this.data, ...patch };
    const write = () => writeJson(this.file, this.data);
    this.writing = (this.writing || Promise.resolve()).then(write, write);
    await this.writing;
    return this.data;
  }
}
