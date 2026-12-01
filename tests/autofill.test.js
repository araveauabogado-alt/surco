import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Library } from '../electron/library.js';
import { writeMany } from '../electron/tags.js';
import { MusicBrainz, changesFor, groupAlbums, localGuess, missingOf, needsRemote, proposeFor, proposeLocal, scoreCandidate } from '../electron/autofill.js';

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

// Respuestas con la forma de la API de MusicBrainz (ws/2, JSON).
const SEARCH = {
  releases: [
    { id: 'rel-otro', score: 100, title: 'Costa interior (Live)', status: 'Official', date: '2021', 'track-count': 14, 'artist-credit': [{ name: 'Los Faros del Sur' }] },
    { id: 'rel-1', score: 100, title: 'Costa interior', status: 'Official', date: '2019-05-03', country: 'CL', 'track-count': 3, 'artist-credit': [{ name: 'Los Faros del Sur' }] }
  ]
};
const RELEASE = {
  id: 'rel-1',
  title: 'Costa interior',
  date: '2019-05-03',
  'artist-credit': [{ name: 'Los Faros del Sur', joinphrase: '' }],
  'release-group': { 'secondary-types': [], genres: [{ name: 'indie rock', count: 4 }, { name: 'pop', count: 1 }] },
  'cover-art-archive': { front: true },
  media: [
    {
      position: 1,
      'track-count': 3,
      tracks: [
        { position: 1, number: '1', title: 'Marea baja', length: 2000 },
        { position: 2, number: '2', title: 'Faro apagado', length: 2000 },
        { position: 3, number: '3', title: 'Costa interior', length: 2000 }
      ]
    }
  ]
};

function fakeFetch(calls) {
  return async (url) => {
    calls.push(url);
    const body = url.includes('/release/?query=') ? SEARCH : url.includes('/release/rel-1') ? RELEASE : null;
    return { ok: !!body, status: body ? 200 : 404, json: async () => body };
  };
}

test('autocompletar: propone lo que falta, empareja pistas y se aplica', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-af-'));
  const dir = path.join(base, 'm', 'Los Faros del Sur - Costa interior (2019)');
  await fs.mkdir(dir, { recursive: true });
  const titles = ['Marea baja', 'Faro apagado', 'Costa interior'];
  for (let i = 0; i < 3; i++) {
    // Sin año, género, artista del álbum ni número de pista (pero el archivo empieza con número).
    ff(['-f', 'lavfi', '-i', 'sine=duration=2', '-c:a', 'flac', '-metadata', `title=${titles[i]}`, '-metadata', 'artist=Los Faros del Sur', '-metadata', 'album=Costa interior', path.join(dir, `0${i + 1} ${titles[i]}.flac`)]);
  }
  const lib = new Library(path.join(base, 'data'));
  await lib.scan([path.join(base, 'm')]);
  const [album] = groupAlbums(lib.snapshot());
  assert.deepEqual(missingOf(album).sort(), ['albumArtist', 'cover', 'genre', 'trackNo', 'trackTotal', 'year']);
  assert.equal(localGuess(album).year, 2019);

  const calls = [];
  const mb = new MusicBrainz({ fetchImpl: fakeFetch(calls), minInterval: 0 });
  const p = await proposeFor(album, mb);
  assert.equal(p.releaseId, 'rel-1', 'elige la versión de estudio, no la en vivo');
  assert.ok(p.score >= 90, `puntaje ${p.score}`);
  assert.ok(p.candidates.length === 2 && p.candidates[0].id === 'rel-1');
  const byKey = Object.fromEntries(p.fields.map((f) => [f.key, f]));
  assert.equal(byKey.year.proposed, '2019');
  assert.equal(byKey.genre.proposed, 'Indie rock');
  assert.equal(byKey.albumArtist.proposed, 'Los Faros del Sur');
  assert.ok(byKey.trackNo && byKey.trackTotal && byKey.cover);
  assert.equal(byKey.trackTotal.proposed, '3');
  assert.equal(Object.keys(p.trackChanges).length, 3);

  // La segunda vez sale de la caché: no hay consultas nuevas.
  const before = calls.length;
  await proposeFor(album, mb);
  assert.equal(calls.length, before);

  // Se aplican solo los campos aprobados (sin género).
  const byId = new Map(lib.snapshot().map((t) => [t.id, t]));
  const items = changesFor(p, byId, ['year', 'albumArtist', 'trackNo', 'trackTotal']);
  assert.equal(items.length, 3);
  assert.ok(items.every((it) => !('genre' in it.changes)));
  const w = writeMany(items.map((it) => ({ path: it.path, changes: it.changes })));
  assert.equal(w.failed.length, 0);
  await lib.refresh(w.ok);
  const after = lib.snapshot().sort((a, b) => a.trackNo - b.trackNo);
  assert.deepEqual(after.map((t) => [t.title, t.trackNo, t.trackTotal, t.year, t.albumArtist, t.genre]), [
    ['Marea baja', 1, 3, 2019, 'Los Faros del Sur', ''],
    ['Faro apagado', 2, 3, 2019, 'Los Faros del Sur', ''],
    ['Costa interior', 3, 3, 2019, 'Los Faros del Sur', '']
  ]);

  // Deshacer: se escriben los valores anteriores.
  const undo = writeMany(items.map((it) => ({ path: it.path, changes: it.before })));
  await lib.refresh(undo.ok);
  assert.ok(lib.snapshot().every((t) => !t.year && !t.trackNo && !t.albumArtist));
});

test('autocompletar: puntaje bajo para resultados que no coinciden', () => {
  const album = { title: 'Costa interior', artist: 'Los Faros del Sur', tracks: new Array(10).fill({}) };
  assert.ok(scoreCandidate(album, { score: 100, title: 'Costa interior', 'artist-credit': [{ name: 'Otro Artista' }], 'track-count': 10 }) < 75);
  assert.ok(scoreCandidate(album, { score: 100, title: 'Costa interior', 'artist-credit': [{ name: 'Los Faros del Sur' }], 'track-count': 4 }) < 65);
  assert.equal(scoreCandidate(album, { score: 100, title: 'Costa Interior', 'artist-credit': [{ name: 'los faros del sur' }], 'track-count': 10, status: 'Official' }), 100);
});

test('autocompletar sin internet: deduce de la carpeta y de los nombres de archivo', async () => {
  const album = {
    id: 'x',
    title: 'Éxitos',
    artist: 'Varios artistas',
    dir: '/m/Varios - Éxitos [2020] CD2',
    coverId: 'c',
    tracks: [
      { id: 'a', path: '/m/x/01 Uno.flac', artist: 'A', title: 'Uno' },
      { id: 'b', path: '/m/x/02 Dos.flac', artist: 'B', title: 'Dos' }
    ]
  };
  const mb = { searchReleases: async () => { throw new Error('sin conexión'); } };
  const p = await proposeFor(album, mb);
  assert.ok(p.error);
  const keys = p.fields.map((f) => f.key);
  assert.ok(keys.includes('year') && keys.includes('albumArtist') && keys.includes('compilation') && keys.includes('trackNo') && keys.includes('trackTotal'));
  assert.equal(p.fields.find((f) => f.key === 'trackTotal').proposed, '2');
  assert.equal(p.fields.find((f) => f.key === 'year').proposed, '2020');
  assert.equal(p.trackChanges.a.trackNo, '1');
});

test('autocompletar: si solo falta el total de pistas, no se consulta internet', () => {
  const tracks = [1, 2, 3, 4].map((n) => ({ id: `t${n}`, path: `/m/A - B/${n} x.flac`, artist: 'A', albumArtist: 'A', album: 'B', year: 2001, genre: 'Rock', trackNo: n, coverId: 'c' }));
  const album = { id: 'a', title: 'B', artist: 'A', dir: '/m/A - B', coverId: 'c', tracks };
  assert.deepEqual(missingOf(album), ['trackTotal']);
  assert.equal(needsRemote(album), false);
  const p = proposeLocal(album);
  assert.equal(p.remote, 'none');
  assert.deepEqual(p.fields.map((f) => [f.key, f.proposed, f.source]), [['trackTotal', '4', 'Pistas en la carpeta']]);
  const items = changesFor(p, new Map(tracks.map((t) => [t.id, t])), ['trackTotal']);
  assert.ok(items.length === 4 && items.every((i) => i.changes.trackTotal === '4' && Object.keys(i.changes).length === 1));
});
