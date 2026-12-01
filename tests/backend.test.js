import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Library } from '../electron/library.js';
import { writeMany } from '../electron/tags.js';
import { Organizer, plan, renderPattern, sanitize } from '../electron/organize.js';

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

async function fixtures() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-'));
  const music = path.join(base, 'Musica');
  const data = path.join(base, 'data');
  await fs.mkdir(path.join(music, 'descargas', 'faros'), { recursive: true });
  await fs.mkdir(path.join(music, 'rips'), { recursive: true });
  const cover = path.join(base, 'cover.png');
  ff(['-f', 'lavfi', '-i', 'color=c=0x2E4A63:s=300x300', '-frames:v', '1', cover]);
  const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2'];
  const meta = (o) => Object.entries(o).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
  ff([...tone, '-i', cover, '-map', '0:a', '-map', '1:v', '-c:v', 'png', '-disposition:v', 'attached_pic', '-ar', '96000', '-sample_fmt', 's32', '-c:a', 'flac',
    ...meta({ title: 'Marea baja', artist: 'Los Faros del Sur', album: 'Costa interior', date: '2019', track: '1', genre: 'Indie' }),
    path.join(music, 'descargas', 'faros', '01 track.flac')]);
  ff([...tone, '-c:a', 'flac', ...meta({ title: 'Faro apagado', artist: 'Los Faros del Sur', album: 'Costa interior', track: '2' }),
    path.join(music, 'descargas', 'faros', '02 track.flac')]);
  await fs.writeFile(path.join(music, 'descargas', 'faros', 'folder.jpg'), 'x');
  ff([...tone, '-c:a', 'libmp3lame', '-b:a', '320k', ...meta({ title: 'Cobre', artist: 'AC/DC: Tributo', album: 'Sal y cobre', date: '2015', track: '12' }),
    path.join(music, 'rips', 'Track12.mp3')]);
  ff([...tone, '-c:a', 'aac', '-b:a', '256k', ...meta({ title: 'Estática', artist: 'Club Atacama', album: 'Ruido blanco', track: '5' }),
    path.join(music, 'rips', '5-estatica.m4a')]);
  await fs.writeFile(path.join(music, 'rips', 'notas.txt'), 'hola');
  return { base, music, data };
}

test('escaneo, edición masiva, organización y deshacer', async () => {
  const { music, data } = await fixtures();
  const lib = new Library(data);
  await lib.load();
  const res = await lib.scan([music]);
  assert.equal(res.total, 4);
  assert.equal(res.errors.length, 0, JSON.stringify(res.errors));
  const tracks = lib.snapshot();
  const marea = tracks.find((t) => t.title === 'Marea baja');
  assert.equal(marea.format, 'FLAC 24/96');
  assert.equal(marea.year, 2019);
  assert.ok(marea.coverId && lib.coverPath(marea.coverId), 'carátula extraída');
  const mp3 = tracks.find((t) => t.path.endsWith('.mp3'));
  assert.equal(mp3.format, 'MP3 320');

  // Segundo escaneo: nada cambió.
  const again = await lib.scan([music]);
  assert.equal(again.changed, 0);

  // Edición masiva: año y género a los dos FLAC, más carátula nueva.
  const flacs = tracks.filter((t) => t.path.endsWith('.flac'));
  const w = writeMany(flacs.map((t) => ({ path: t.path, changes: { year: '2019', genre: 'Indie', albumArtist: 'Los Faros del Sur' } })), undefined);
  assert.equal(w.failed.length, 0, JSON.stringify(w.failed));
  const w2 = writeMany([{ path: mp3.path, changes: { title: 'Cobre (remaster)', trackNo: '3', artist: '' } }], undefined);
  assert.equal(w2.failed.length, 0, JSON.stringify(w2.failed));
  await lib.refresh([...w.ok, ...w2.ok]);
  const after = lib.snapshot();
  for (const t of after.filter((t) => t.path.endsWith('.flac'))) {
    assert.equal(t.year, 2019);
    assert.equal(t.genre, 'Indie');
    assert.equal(t.albumArtist, 'Los Faros del Sur');
  }
  const mp3b = after.find((t) => t.path.endsWith('.mp3'));
  assert.equal(mp3b.title, 'Cobre (remaster)');
  assert.equal(mp3b.trackNo, 3);
  assert.equal(mp3b.artist, '');
  assert.equal(after.find((t) => t.title === 'Marea baja').format, 'FLAC 24/96', 'el audio no se toca');

  // Patrón y saneamiento para Windows.
  assert.equal(sanitize('AC/DC: Tributo.'), 'AC_DC_ Tributo');
  assert.equal(sanitize('con'), '_con');
  assert.equal(renderPattern('{artista}/{año} - {album}/{n} {titulo}', { path: 'x.flac', artist: 'A', year: 2001, album: 'B', trackNo: 3, title: 'C?' }), path.join('A', '2001 - B', '03 C_.flac'));

  // Organizar.
  const rootOf = (p) => lib.rootOf(p, [music]);
  const pattern = '{artista_album}/{año} - {album}/{n} {titulo}';
  const moves = plan(lib.snapshot(), pattern, rootOf);
  assert.equal(moves.length, 4);
  const org = new Organizer(data);
  const applied = await org.apply(moves, { moveSidecars: true });
  assert.equal(applied.failed.length, 0, JSON.stringify(applied.failed));
  await lib.movePaths(applied.moved);
  const target = path.join(music, 'Los Faros del Sur', '2019 - Costa interior');
  const names = (await fs.readdir(target)).sort();
  assert.deepEqual(names, ['01 Marea baja.flac', '02 Faro apagado.flac', 'folder.jpg']);
  await assert.rejects(fs.access(path.join(music, 'descargas')), 'carpeta vacía eliminada');
  assert.ok((await fs.readdir(path.join(music, 'Artista desconocido', '2015 - Sal y cobre'))).includes('03 Cobre (remaster).mp3'));
  // notas.txt se fue con la última pista de rips
  const rest = await fs.readdir(path.join(music, 'Club Atacama', 'Sin año - Ruido blanco')).catch(() => []);
  const rest2 = await fs.readdir(path.join(music, 'Artista desconocido', '2015 - Sal y cobre'));
  assert.ok([...rest, ...rest2].includes('notas.txt'));
  // Reorganizar con el mismo patrón no mueve nada.
  assert.equal(plan(lib.snapshot(), pattern, rootOf).length, 0);

  // Deshacer.
  const hist = await org.history();
  assert.equal(hist[0].count, 4);
  const undone = await org.undo(hist[0].id);
  assert.equal(undone.failed.length, 0, JSON.stringify(undone.failed));
  await lib.movePaths(undone.reverted);
  assert.ok((await fs.readdir(path.join(music, 'descargas', 'faros'))).includes('01 track.flac'));
  assert.ok((await fs.readdir(path.join(music, 'rips'))).includes('notas.txt'));
  await assert.rejects(fs.access(path.join(music, 'Los Faros del Sur')));
  const final = await lib.scan([music]);
  assert.equal(final.total, 4);
  assert.equal(final.changed, 0, 'la caché sigue válida tras mover y deshacer');
});
