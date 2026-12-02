import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinArtists, splitArtists, albumArtistOf } from '../electron/reader.js';
import { Library } from '../electron/library.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('unión de artistas según la norma', () => {
  assert.equal(joinArtists(['A']), 'A');
  assert.equal(joinArtists(['A', 'B']), 'A & B');
  assert.equal(joinArtists(['A', 'B', 'C']), 'A, B & C');
  assert.equal(joinArtists(['A', 'B', 'C', 'D']), 'A, B, C & D');
  assert.equal(joinArtists(['A', 'a', '', 'B']), 'A & B');
  assert.deepEqual(splitArtists('Bonobo; Totally Enormous Extinct Dinosaurs'), ['Bonobo', 'Totally Enormous Extinct Dinosaurs']);
  assert.deepEqual(splitArtists('AC/DC'), ['AC/DC']);
  assert.deepEqual(splitArtists('Simon & Garfunkel'), ['Simon & Garfunkel']);
  assert.deepEqual(splitArtists('A / B'), ['A', 'B']);
});

test('álbum con 2–3 artistas se nombra; con más, Varios artistas', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surco-art-'));
  const lib = new Library(dir);
  const mk = (p, artist, album, trackNo, extra = {}) => ({ path: p, artist, album, trackNo, albumArtist: '', ...extra });
  const tracks = [
    mk('/m/split/1.flac', 'Burial', 'Split', 1),
    mk('/m/split/2.flac', 'Four Tet', 'Split', 2),
    mk('/m/trio/1.flac', 'A', 'Trio', 1),
    mk('/m/trio/2.flac', 'B', 'Trio', 2),
    mk('/m/trio/3.flac', 'C', 'Trio', 3),
    ...['W', 'X', 'Y', 'Z'].map((a, i) => mk(`/m/va/${i}.flac`, a, 'Mix', i + 1)),
    mk('/m/comp/1.flac', 'Q', 'Comp', 1, { compilation: true }),
    mk('/m/comp/2.flac', 'R', 'Comp', 2, { compilation: true })
  ];
  for (const t of tracks) lib.tracks.set(t.path, t);
  lib.annotate();
  const aa = (p) => albumArtistOf(lib.tracks.get(p));
  assert.equal(aa('/m/split/2.flac'), 'Burial & Four Tet');
  assert.equal(aa('/m/trio/1.flac'), 'A, B & C');
  assert.equal(aa('/m/va/0.flac'), 'Varios artistas');
  assert.equal(aa('/m/comp/1.flac'), 'Varios artistas');
});
