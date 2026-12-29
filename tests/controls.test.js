// Etiquetas en Windows-1252 leídas como Latin-1 (’ “ ” – … vistos como un cuadro).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fixControls } from '../electron/textkey.js';
import { Library } from '../electron/library.js';

test('fixControls recupera los signos y no toca el resto', () => {
  assert.equal(fixControls('Can\u0092t Hold Us'), 'Can’t Hold Us');
  assert.equal(fixControls('\u0093Hola\u0094 \u0096 fin\u0085'), '“Hola” – fin…');
  for (const s of ['宇多田ヒカル　（Live）', 'ガギグ ｶﾞ ・×、', 'Canción Ñandú ¿¡', 'Can’t', "Can't", '', '\u0081']) assert.equal(fixControls(s), s);
  assert.equal(fixControls(undefined), undefined);
});

// MP3 mínimo: ID3v2.3 con los textos en Latin-1 (codificación 0) + cuadros MPEG en silencio.
function mp3(frames) {
  const body = Buffer.concat(Object.entries(frames).map(([id, text]) => {
    const data = Buffer.concat([Buffer.from([0]), Buffer.from(text, 'latin1')]);
    const head = Buffer.alloc(10);
    head.write(id, 'latin1');
    head.writeUInt32BE(data.length, 4);
    return Buffer.concat([head, data]);
  }));
  const n = body.length;
  const audio = Buffer.concat(Array.from({ length: 20 }, () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)])));
  return Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]), body, audio]);
}

test('Biblioteca: lee bien las etiquetas y relee lo guardado por una versión anterior', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-ctl-'));
  try {
    const music = path.join(dir, '音楽');
    await fs.mkdir(music);
    const bad = path.join(music, 'a.mp3');
    const good = path.join(music, 'b.mp3');
    await fs.writeFile(bad, mp3({ TIT2: 'Can\u0092t Hold Us', TPE1: 'Guns N\u0092 Roses', TPE2: 'D\u0092Angelo', TALB: '\u0093Disco\u0094', TCON: 'Rock \u0096 Pop' }));
    await fs.writeFile(good, mp3({ TIT2: 'Location', TPE1: 'Otro', TALB: 'B' }));
    const lib = new Library(path.join(dir, 'data'));
    await lib.load();
    await lib.scan([music]);
    const t = lib.tracks.get(bad);
    assert.deepEqual([t.title, t.artist, t.albumArtist, t.album, t.genre], ['Can’t Hold Us', 'Guns N’ Roses', 'D’Angelo', '“Disco”', 'Rock – Pop']);

    // Caché de una versión anterior, con el carácter roto.
    t.title = 'Can\u0092t Hold Us';
    t.rv = 5;
    const id = t.id;
    assert.equal((await lib.scan([music])).changed, 1);
    assert.equal(lib.tracks.get(bad).title, 'Can’t Hold Us');
    assert.equal(lib.tracks.get(bad).id, id, 'conserva el id (cola, listas y reproducciones)');
    assert.equal((await lib.scan([music])).changed, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
