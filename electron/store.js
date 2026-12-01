import fs from 'node:fs/promises';
import path from 'node:path';

// Escritura atómica de JSON: escribe a un temporal y renombra, para no corromper
// el archivo si la app se cierra a mitad de camino.
export async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data));
  await fs.rename(tmp, file);
}

export async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export const DEFAULT_SETTINGS = {
  folders: [],
  theme: 'dark',
  pattern: '{artista_album}/{año} - {album}/{n} {titulo}',
  moveSidecars: true,
  volume: 0.8,
  replayGain: 'off',
  organizeMode: 'folders', // folders | pattern
  renameFiles: false,
  closeToTray: false,
  miniPinned: false,
  miniLayout: 'card', // card | bar
  miniBounds: null
};

export class Settings {
  constructor(file) {
    this.file = file;
    this.data = { ...DEFAULT_SETTINGS };
  }
  async load() {
    this.data = { ...DEFAULT_SETTINGS, ...(await readJson(this.file, {})) };
    return this.data;
  }
  async update(patch) {
    this.data = { ...this.data, ...patch };
    await writeJson(this.file, this.data);
    return this.data;
  }
}
