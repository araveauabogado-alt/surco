import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Playlists, pathKey, readM3u, toM3u8 } from '../electron/playlists.js';

test('listas: crear, agregar, reordenar, renombrar, borrar y reparar por ruta', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-pl-'));
  const file = path.join(dir, 'playlists.json');
  const pl = await new Playlists(file).load();
  const a = path.join(dir, '米津玄師 - 馬と鹿', '01 馬と鹿.flac');
  const b = path.join(dir, 'Vera Molina', '02 Paralelo.flac');
  const l = await pl.create('夜のドライブ', [{ id: 'A', path: a }]);
  await pl.add(l.id, [{ id: 'B', path: b }]);
  await pl.chain;

  // Se vuelve a leer del disco.
  const pl2 = await new Playlists(file).load();
  assert.equal(pl2.lists[0].name, '夜のドライブ');
  assert.deepEqual(pl2.lists[0].items.map((i) => i.id), ['A', 'B']);

  // La pista A perdió su id (biblioteca reconstruida): se recupera por ruta.
  const byId = new Map([['B', b], ['A2', a]]);
  const byPath = new Map([[pathKey(a), 'A2'], [pathKey(b), 'B']]);
  assert.deepEqual(pl2.summary(byId, byPath)[0].ids, ['A2', 'B']);

  // Organizar movió la pista B: la lista guarda la ruta nueva.
  const b2 = path.join(dir, 'Vera Molina - Cartografía', '02 Paralelo.flac');
  await pl2.updatePaths(new Map([['B', b2]]));
  assert.equal(pl2.lists[0].items[1].path, b2);

  await pl2.setItems(l.id, [{ id: 'B', path: b2 }, { id: 'A2', path: a }]);
  await pl2.rename(l.id, '  Ruta  ');
  assert.equal(pl2.get(l.id).name, 'Ruta');
  await pl2.remove(l.id);
  assert.equal(pl2.lists.length, 0);
});

test('.m3u8 en UTF-8 con japonés: exportar e importar', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-m3u-'));
  const a = path.join(dir, '宇多田ヒカル - 初恋', '01 初恋.flac');
  const text = toM3u8('初恋リスト', [{ path: a, title: '初恋', artist: '宇多田ヒカル', duration: 245.4 }]);
  assert.ok(text.startsWith('﻿#EXTM3U'));
  const f = path.join(dir, 'lista.m3u8');
  await fs.writeFile(f, text, 'utf8');
  const r = await readM3u(f);
  assert.equal(r.name, '初恋リスト');
  assert.deepEqual(r.paths, [a]);
  // Rutas relativas y comentarios de otros programas.
  await fs.writeFile(path.join(dir, 'rel.m3u'), '#EXTM3U\n#EXTINF:10,x\nsub/米津玄師.mp3\nhttp://radio/x\n', 'utf8');
  const r2 = await readM3u(path.join(dir, 'rel.m3u'));
  assert.equal(r2.name, 'rel');
  assert.deepEqual(r2.paths, [path.join(dir, 'sub', '米津玄師.mp3')]);
});
