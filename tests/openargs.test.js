import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, sortByAlbum, expandPaths } from '../electron/openargs.js';
import { walk } from '../electron/reader.js';
import { readM3u } from '../electron/playlists.js';
import { isAudio } from '../electron/library.js';
import { regFile } from '../electron/defaults.js';

test('parseArgs: modo y rutas', () => {
  assert.deepEqual(parseArgs(['--enqueue', '/m/a.mp3']), { mode: 'enqueue', paths: ['/m/a.mp3'] });
  assert.deepEqual(parseArgs(['--play', 'C:\\Música\\宇多田ヒカル']), { mode: 'play', paths: ['C:\\Música\\宇多田ヒカル'] });
  assert.equal(parseArgs(['--allow-file-access', 'relativo.mp3']).paths.length, 0);
});

test('sortByAlbum: disco, pista y nombre (números naturales)', () => {
  const meta = { '/a/x.mp3': { discNo: 2, trackNo: 1 }, '/a/y.mp3': { discNo: 1, trackNo: 2 }, '/a/z.mp3': { discNo: 1, trackNo: 1 } };
  assert.deepEqual(sortByAlbum(['/a/x.mp3', '/a/y.mp3', '/a/z.mp3'], (p) => meta[p]), ['/a/z.mp3', '/a/y.mp3', '/a/x.mp3']);
  assert.deepEqual(sortByAlbum(['/b/10 c.mp3', '/b/2 b.mp3', '/b/1 a.mp3']), ['/b/1 a.mp3', '/b/2 b.mp3', '/b/10 c.mp3']);
});

test('expandPaths: carpetas (con punto y japonés), listas y archivos sueltos', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-open-'));
  const album = path.join(root, '宇多田ヒカル', 'Vol. 2');
  await fs.mkdir(path.join(album, 'CD2'), { recursive: true });
  for (const f of ['02 二.mp3', '10 十.mp3', '01 一.flac', 'cover.jpg', 'CD2/01 x.mp3']) await fs.writeFile(path.join(album, f), '');
  const list = path.join(root, 'lista.m3u8');
  await fs.writeFile(list, `#EXTM3U\n${path.join(album, '10 十.mp3')}\nVol/nada.txt\n${path.join(album, '01 一.flac')}\n`);
  const deps = { isAudio, walk, readM3u, trackOf: () => null };
  const dir = await expandPaths([album], deps);
  assert.deepEqual(dir.map((p) => path.relative(album, p)), ['01 一.flac', '02 二.mp3', '10 十.mp3', path.join('CD2', '01 x.mp3')]);
  const fromList = await expandPaths([list], deps);
  assert.deepEqual(fromList.map((p) => path.basename(p)), ['10 十.mp3', '01 一.flac']); // la lista conserva su orden
  const loose = await expandPaths([path.join(album, '10 十.mp3'), path.join(album, '02 二.mp3'), path.join(root, 'no-existe.mp3')], deps);
  assert.deepEqual(loose.map((p) => path.basename(p)), ['02 二.mp3', '10 十.mp3']);
  await fs.rm(root, { recursive: true, force: true });
});

test('regFile: menú del botón derecho en audio, listas y carpetas; se quita al quitar el registro', () => {
  const exe = 'C:\\Users\\a\\AppData\\Local\\Programs\\Surco\\Surco.exe';
  const add = regFile(exe);
  for (const k of ['SystemFileAssociations\\.mp3\\shell\\Surco.Play', 'SystemFileAssociations\\.m3u8\\shell\\Surco.Enqueue', 'Directory\\shell\\Surco.Play\\command']) assert.ok(add.includes(k), k);
  assert.ok(add.includes('"MultiSelectModel"="Player"'));
  assert.ok(add.includes('--enqueue \\"%1\\"'));
  const rm = regFile(exe, { remove: true });
  assert.ok(rm.includes('[-HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\Surco.Play]'));
  assert.ok(!rm.includes('Reproducir en Surco'));
});
