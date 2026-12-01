import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Library, albumKey } from '../electron/library.js';
import { writeMany } from '../electron/tags.js';
import { plan } from '../electron/organize.js';

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

test('compilaciones: se deducen, se etiquetan y se organizan bajo «Varios artistas»', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-va-'));
  const m = path.join(base, 'm');
  const dir = path.join(m, 'Exitos 2020');
  await fs.mkdir(dir, { recursive: true });
  const mk = (file, artist, n, ext, codec) =>
    ff(['-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', codec, '-metadata', `title=Tema ${n}`, '-metadata', `artist=${artist}`, '-metadata', 'album=Éxitos 2020', '-metadata', `track=${n}`, path.join(dir, `${file}.${ext}`)]);
  mk('1', 'Vera Molina', 1, 'flac', 'flac');
  mk('2', 'Club Atacama', 2, 'mp3', 'libmp3lame');
  mk('3', 'Tomás Ibar', 3, 'm4a', 'aac');

  const lib = new Library(path.join(base, 'data'));
  await lib.scan([m]);
  let tracks = lib.snapshot();
  assert.ok(tracks.every((t) => t.inferredVA && !t.compilation));
  assert.equal(new Set(tracks.map(albumKey)).size, 1, 'un solo álbum aunque no tenga artista del álbum');

  const w = writeMany(tracks.map((t) => ({ path: t.path, changes: { albumArtist: 'Varios artistas', compilation: '1' } })));
  assert.equal(w.failed.length, 0, JSON.stringify(w.failed));
  await lib.refresh(w.ok);
  tracks = lib.snapshot();
  for (const t of tracks) {
    assert.equal(t.albumArtist, 'Varios artistas', path.basename(t.path));
    assert.equal(t.compilation, true, `compilación en ${path.basename(t.path)}`);
    assert.equal(t.inferredVA, false);
  }

  const moves = plan(tracks, '{artista_album}/{album}/{n} {artista} - {titulo}', (p) => lib.rootOf(p, [m]));
  for (const mv of moves) assert.ok(path.relative(m, mv.to).startsWith(path.join('Varios artistas', 'Éxitos 2020')), mv.to);

  // Quitar la marca de compilación también funciona.
  const w2 = writeMany([{ path: tracks[0].path, changes: { compilation: '0' } }]);
  await lib.refresh(w2.ok);
  assert.equal(lib.snapshot().find((t) => t.path === tracks[0].path).compilation, false);
});
