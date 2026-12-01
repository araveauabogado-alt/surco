import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Library } from '../electron/library.js';
import { FingerprintCache, compare, decode, fingerprintPcm } from '../electron/fingerprint.js';
import { byAudio, byHash, byTags, quality } from '../electron/duplicates.js';

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

test('duplicados por sonido, etiquetas y archivo idéntico', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-dup-'));
  const m = path.join(base, 'm');
  await fs.mkdir(path.join(m, 'copias'), { recursive: true });
  const noise = (seed) => ['-f', 'lavfi', '-i', `anoisesrc=d=30:c=pink:seed=${seed}:a=0.3`, '-af', 'lowpass=3000'];
  // Misma grabación en tres formatos, uno con etiquetas distintas.
  ff([...noise(1), '-c:a', 'flac', '-metadata', 'title=Marea baja', '-metadata', 'artist=Los Faros', path.join(m, 'a.flac')]);
  ff(['-i', path.join(m, 'a.flac'), '-c:a', 'libmp3lame', '-b:a', '192k', '-metadata', 'title=Marea Baja (Remaster)', '-metadata', 'artist=Los Faros', path.join(m, 'copias', 'a.mp3')]);
  ff(['-i', path.join(m, 'a.flac'), '-c:a', 'aac', '-b:a', '128k', '-metadata', 'title=track 1', '-metadata', 'artist=Desconocido', path.join(m, 'copias', 'x.m4a')]);
  // Otra canción con la misma duración y etiquetas que no coinciden.
  ff([...noise(2), '-c:a', 'flac', '-metadata', 'title=Otra', '-metadata', 'artist=Los Faros', path.join(m, 'b.flac')]);
  // Copia byte a byte.
  await fs.copyFile(path.join(m, 'b.flac'), path.join(m, 'copias', 'b copia.flac'));

  const lib = new Library(path.join(base, 'data'));
  await lib.scan([m]);
  const tracks = lib.snapshot();
  const name = (id) => path.relative(m, tracks.find((t) => t.id === id).path);
  const sorted = (groups) => groups.map((g) => g.map(name).sort()).sort();

  const cache = new FingerprintCache(path.join(base, 'fp'));
  const audio = await byAudio(tracks, (t) => cache.get(t));
  assert.deepEqual(sorted(audio.groups), [['a.flac', 'copias/a.mp3', 'copias/x.m4a'].map((p) => p.replace('/', path.sep)), ['b.flac', 'copias/b copia.flac'].map((p) => p.replace('/', path.sep))]);
  // La caché evita recalcular: la segunda vez lee la huella guardada.
  const files = await fs.readdir(path.join(base, 'fp'));
  assert.equal(files.length, 5);

  // Etiquetas: "(Remaster)" se ignora, "track 1" no coincide.
  const tags = sorted(byTags(tracks));
  assert.ok(tags.some((g) => g.includes('a.flac') && g.includes(path.join('copias', 'a.mp3')) && !g.includes(path.join('copias', 'x.m4a'))));

  const hash = sorted(await byHash(tracks));
  assert.deepEqual(hash, [['b.flac', path.join('copias', 'b copia.flac')]]);

  // La mejor copia es la FLAC.
  const group = audio.groups.find((g) => g.some((id) => name(id) === 'a.flac')).map((id) => tracks.find((t) => t.id === id));
  assert.equal(path.basename([...group].sort((x, y) => quality(y) - quality(x))[0].path), 'a.flac');

  // Sanidad de la huella: una grabación consigo misma da 0.
  const fp = fingerprintPcm(await decode(path.join(m, 'a.flac')));
  assert.equal(compare(fp, fp), 0);
});
