import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { scanFiles } from '../electron/reader.js';
import { Library } from '../electron/library.js';
import { readJsonSafe, writeJson, dailyBackup } from '../electron/store.js';

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

test('lectura por lotes: no se pierde ninguna pista aunque los lotes sean chicos', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-rb-'));
  const m = path.join(base, 'm');
  await fs.mkdir(m, { recursive: true });
  ff(['-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', 'flac', path.join(m, 'base.flac')]);
  for (let i = 0; i < 40; i++) await fs.copyFile(path.join(m, 'base.flac'), path.join(m, `t${i}.flac`));
  const got = [];
  const res = await scanFiles({
    roots: [m],
    known: new Map(),
    ctx: { covers: {}, coverRev: {}, coverDir: path.join(base, 'covers') },
    batchSize: 3,
    concurrency: 8,
    onBatch: async (b) => {
      await new Promise((r) => setTimeout(r, 5)); // un lote lento, como al guardar
      got.push(...b.tracks);
    },
    onProgress: () => {}
  });
  assert.equal(res.files.length, 41);
  assert.equal(got.length, 41);
  assert.equal(new Set(got.map((t) => t.path)).size, 41);
});

test('guardado seguro: si el archivo principal se daña, se usa la copia', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-store-'));
  const f = path.join(dir, 'library.json');
  await writeJson(f, { v: 1 });
  await writeJson(f, { v: 2 });
  assert.deepEqual((await readJsonSafe(f, null)).data, { v: 2 });
  await fs.writeFile(f, '{"v": 3, roto'); // archivo a medio escribir
  const r = await readJsonSafe(f, null);
  assert.equal(r.source, 'bak');
  assert.deepEqual(r.data, { v: 1 });
  // Respaldo diario: solo de archivos sanos.
  await writeJson(f, { v: 4 });
  const backups = path.join(dir, 'backups');
  await dailyBackup([f], backups);
  const list = await fs.readdir(backups);
  assert.equal(list.length, 1);
  await fs.rm(f);
  await fs.rm(f + '.bak');
  const r2 = await readJsonSafe(f, null, backups);
  assert.equal(r2.source, 'daily');
  assert.deepEqual(r2.data, { v: 4 });
});

test('una lectura interrumpida conserva lo ya leído', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-int-'));
  const m = path.join(base, 'm');
  await fs.mkdir(m, { recursive: true });
  ff(['-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', 'flac', path.join(m, 'base.flac')]);
  for (let i = 0; i < 10; i++) await fs.copyFile(path.join(m, 'base.flac'), path.join(m, `t${i}.flac`));
  const lib = new Library(path.join(base, 'data'));
  await lib.load();
  lib.lastSave = 0; // que el primer lote se guarde de inmediato
  // Proceso de lectura que entrega un lote y luego "se cae".
  const crashing = async (job, { onBatch }) => {
    const fake = (await fs.readdir(m)).slice(0, 4).map((n, i) => ({ id: `x${i}`, path: path.join(m, n), mtime: 1, size: 1, title: n, coverId: null }));
    await onBatch({ tracks: fake, covers: {}, coverRev: {} });
    throw new Error('se cayó');
  };
  await assert.rejects(lib.scan([m], () => {}, crashing));
  const again = new Library(path.join(base, 'data'));
  await again.load();
  assert.equal(again.tracks.size, 4, 'lo leído antes de la caída quedó guardado');
});

test('al cerrar se guarda aunque haya un guardado a medias', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-quit-'));
  const lib = new Library(dir);
  await lib.load();
  lib.tracks.set('/m/a.flac', { id: 'a', path: '/m/a.flac', title: 'A' });
  const pending = lib.save(); // guardado asíncrono en curso…
  lib.tracks.set('/m/b.flac', { id: 'b', path: '/m/b.flac', title: 'B' });
  lib.saveSoon(); // …y un cambio posterior todavía sin guardar
  lib.saveSync(); // cierre de la app
  await pending.catch(() => {});
  const again = new Library(dir);
  await again.load();
  assert.equal(again.tracks.size, 2);
});
