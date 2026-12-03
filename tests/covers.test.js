import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Library } from '../electron/library.js';
import { forgetFolderCover } from '../electron/reader.js';
import { writeMany } from './helpers/tags.js';

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-cover-'));
  const music = path.join(base, 'Música', 'Pacific Breeze');
  await fs.mkdir(music, { recursive: true });
  const red = path.join(base, 'red.png');
  const blue = path.join(base, 'blue.png');
  ff(['-f', 'lavfi', '-i', 'color=c=red:s=200x200', '-frames:v', '1', red]);
  ff(['-f', 'lavfi', '-i', 'color=c=blue:s=200x200', '-frames:v', '1', blue]);
  const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'];
  const files = [];
  for (const n of [1, 2]) {
    const f = path.join(music, `0${n} 夜の海.flac`);
    ff([...tone, '-c:a', 'flac', '-metadata', `title=Tema ${n}`, '-metadata', 'artist=Varios', '-metadata', 'album=Pacific Breeze', '-metadata', `track=${n}`, f]);
    files.push(f);
  }
  return { base, root: path.dirname(music), music, red, blue, files };
}

test('carátula incrustada cambiada por fuera (Mp3tag): se reemplaza y sube la revisión', async () => {
  const { base, root, red, blue, files } = await setup();
  writeMany(files.map((path) => ({ path, changes: {} })), red);
  const lib = new Library(path.join(base, 'data'));
  await lib.load();
  await lib.scan([root]);
  const t = [...lib.tracks.values()][0];
  const id = t.coverId;
  assert.ok(id, 'tiene carátula');
  const rev1 = lib.coverRev[id];
  const before = await fs.readFile(lib.coverPath(id));

  await wait(30);
  writeMany(files.map((path) => ({ path, changes: {} })), blue);
  await lib.refresh(files);
  const after = await fs.readFile(lib.coverPath(id));
  assert.notEqual(Buffer.compare(before, after), 0, 'la imagen guardada cambió');
  assert.ok(lib.coverRev[id] > rev1, 'la revisión subió');

  // Releer sin cambios no vuelve a tocar la carátula.
  const rev2 = lib.coverRev[id];
  await lib.refresh(files);
  assert.equal(lib.coverRev[id], rev2);
});

test('carátula de la carpeta (cover.jpg) agregada o reemplazada: se toma la nueva', async () => {
  const { base, root, music, red, blue, files } = await setup();
  const lib = new Library(path.join(base, 'data'));
  await lib.load();
  await lib.scan([root]);
  assert.equal([...lib.tracks.values()][0].coverId, null, 'sin carátula al principio');

  await fs.copyFile(red, path.join(music, 'cover.png'));
  forgetFolderCover(music);
  await lib.refresh(lib.pathsInDir(music));
  const id = [...lib.tracks.values()][0].coverId;
  assert.ok(id, 'tomó cover.png');
  const rev1 = lib.coverRev[id];

  await wait(30);
  await fs.copyFile(blue, path.join(music, 'cover.png'));
  forgetFolderCover(music);
  await lib.refresh(lib.pathsInDir(music));
  assert.ok(lib.coverRev[id] > rev1, 'la revisión subió al reemplazar la imagen');
  assert.equal(lib.pathsInDir(music).length, files.length);
});
