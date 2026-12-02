import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { TagUndo } from '../electron/tagundo.js';
import { readRaw, writeMany } from '../electron/tags.js';

test('deshacer etiquetas: valores múltiples, japonés y carátula', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-undo-'));
  const file = path.join(dir, '米津玄師 - 馬と鹿', '01.flac');
  await fs.mkdir(path.dirname(file), { recursive: true });
  const cover = path.join(dir, 'c.png');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1', cover]);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1', '-i', cover, '-map', '0', '-map', '1', '-c:a', 'flac', '-c:v', 'png', '-disposition:v', 'attached_pic',
    '-metadata', 'title=馬と鹿', '-metadata', 'artist=米津玄師', '-metadata', 'album=馬と鹿', '-metadata', 'date=2019', file]);
  // Segundo artista como valor aparte (como lo dejan Mp3tag o MusicBrainz Picard).
  const { File } = await import('node-taglib-sharp');
  const f = File.createFromPath(file);
  f.tag.performers = ['米津玄師', '菅田将暉'];
  f.save();
  f.dispose();

  const before = readRaw(file, ['title', 'artist', 'year'], true);
  assert.deepEqual(before.fields.artist, ['米津玄師', '菅田将暉']);
  assert.equal(before.pictures.length, 1);

  const undo = await new TagUndo(path.join(dir, 'undo')).load();
  const items = [{ id: 'A', path: file, changes: { title: 'Uma to Shika', artist: 'Kenshi Yonezu', year: '2020' } }];
  const id = await undo.capture(items, true, 'prueba');
  const blue = path.join(dir, 'b.png');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=blue:s=32x32', '-frames:v', '1', blue]);
  const res = writeMany(items, blue);
  assert.equal(res.ok.length, 1);
  const mid = readRaw(file, ['title', 'artist', 'year'], true);
  assert.equal(mid.fields.title, 'Uma to Shika');
  assert.deepEqual(mid.fields.artist, ['Kenshi Yonezu']);
  assert.notDeepEqual(mid.pictures[0].data, before.pictures[0].data);

  // Se restaura aunque la pista se haya movido (ruta nueva por id).
  const moved = path.join(dir, 'movido.flac');
  await fs.rename(file, moved);
  const r = await undo.undo(id, (tid) => (tid === 'A' ? moved : null), async () => {});
  assert.equal(r.ok.length, 1);
  const after = readRaw(moved, ['title', 'artist', 'year'], true);
  assert.deepEqual(after.fields, before.fields);
  assert.deepEqual(after.pictures[0].data, before.pictures[0].data);
  assert.equal(undo.history()[0].undone, true);
  await assert.rejects(() => undo.undo(id, () => moved, async () => {}), /ya se deshizo/);
});
