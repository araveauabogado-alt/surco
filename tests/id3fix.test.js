// MP3 con textos ID3v2 en UTF-16 de largo impar (caso real: «Can’t Hold Us», Nu Zamrock).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { repairOddUtf16 } from '../electron/id3fix.js';
import { readTrack } from '../electron/reader.js';

const utf16 = (s, bigEndian) => {
  const b = Buffer.from(`\uFEFF${s}`, 'utf16le');
  return bigEndian ? b.swap16() : b;
};
const syncsafe = (n) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const AUDIO = Buffer.concat(Array.from({ length: 40 }, () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)])));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// tail: bytes nulos al final de cada texto (1 = defecto, 2 = correcto).
function mp3({ major = 3, tail = 1, bigEndian = true, padding = 64 } = {}, texts, v1) {
  const frame = (id, data) => {
    const h = major === 2 ? Buffer.alloc(6) : Buffer.alloc(10);
    h.write(id, 'latin1');
    if (major === 2) h.writeUIntBE(data.length, 3, 3);
    else if (major === 4) Buffer.from(syncsafe(data.length)).copy(h, 4);
    else h.writeUInt32BE(data.length, 4);
    return Buffer.concat([h, data]);
  };
  const frames = Object.entries(texts).map(([id, s]) => frame(id, Buffer.concat([Buffer.from([1]), utf16(s, bigEndian), Buffer.alloc(tail)])));
  if (major !== 2) frames.push(frame('APIC', Buffer.concat([Buffer.from('\0image/png\0\x03\0', 'latin1'), PNG])));
  const body = Buffer.concat([...frames, Buffer.alloc(padding)]);
  const old = Buffer.alloc(128);
  old.write('TAG', 'latin1');
  old.write(v1.title, 3, 30, 'latin1');
  old.write(v1.artist, 33, 30, 'latin1');
  old.write(v1.album, 63, 30, 'latin1');
  return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, major, 0, 0, ...syncsafe(body.length)]), body, AUDIO, old]);
}

const V1 = { title: 'Can\u001at Hold Us', artist: 'Sampa the Great', album: 'Nu Zamrock' };
const read = async (buf) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-id3-'));
  try {
    const file = path.join(dir, '曲.mp3');
    await fs.writeFile(file, buf);
    const t = await readTrack(file, await fs.stat(file), null, { covers: {}, coverRev: {}, coverDir: path.join(dir, 'covers') });
    assert.ok(buf.equals(await fs.readFile(file)), 'el archivo no se modifica');
    return t;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
};

for (const major of [2, 3, 4]) {
  for (const bigEndian of [true, false]) {
    for (const padding of [0, 64]) {
      test(`ID3v2.${major} ${bigEndian ? 'BE' : 'LE'}, relleno ${padding}: usa la etiqueta moderna`, async () => {
        const [T, A, L, N] = major === 2 ? ['TT2', 'TP1', 'TAL', 'TRK'] : ['TIT2', 'TPE1', 'TALB', 'TRCK'];
        const texts = { [T]: 'Can’t Hold Us', [A]: '宇多田ヒカル', [L]: 'Un álbum con un nombre de más de treinta caracteres', [N]: '6/16' };
        const t = await read(mp3({ major, bigEndian, padding }, texts, V1));
        assert.deepEqual([t.title, t.artist, t.album, t.trackNo], [texts[T], texts[A], texts[L], 6]);
        const ok = await read(mp3({ major, bigEndian, padding, tail: 2 }, texts, V1));
        assert.equal(t.duration, ok.duration);
        assert.equal(t.hasEmbeddedCover, ok.hasEmbeddedCover);
        assert.equal(t.format, ok.format);
      });
    }
  }
}

test('No toca etiquetas correctas, dañadas ni archivos sin ID3v2', () => {
  const good = mp3({ tail: 2 }, { TIT2: 'Bien' }, V1);
  assert.equal(repairOddUtf16(good), null);
  assert.equal(repairOddUtf16(AUDIO), null);
  assert.equal(repairOddUtf16(Buffer.alloc(0)), null);
  const bad = mp3({}, { TIT2: 'Mal' }, V1);
  bad.writeUInt32BE(0x7fffffff, 14); // tamaño imposible
  assert.equal(repairOddUtf16(bad), null);
});
