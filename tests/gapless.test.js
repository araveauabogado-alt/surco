import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DecodeStream } from '../electron/decoder.js';

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const RATE = 48000;

function decode(file, start = 0) {
  return new Promise((resolve, reject) => {
    const parts = [];
    const s = new DecodeStream({
      file,
      start,
      rate: RATE,
      onChunk: (ab) => {
        parts.push(new Float32Array(ab));
        s.more(8192); // la "ventana" pide más a medida que recibe
      },
      onEnd: () => {
        const n = parts.reduce((a, p) => a + p.length, 0);
        const out = new Float32Array(n);
        let o = 0;
        for (const p of parts) {
          out.set(p, o);
          o += p.length;
        }
        resolve(out);
      },
      onError: reject
    });
    s.open().then(() => s.more(RATE));
  });
}

// Un tono continuo partido en dos archivos: al unir lo decodificado no debe haber
// silencio ni salto en el empalme (como dos pistas seguidas de un disco en vivo).
for (const [ext, codec] of [['flac', ['-c:a', 'flac']], ['mp3', ['-c:a', 'libmp3lame', '-b:a', '256k']], ['m4a', ['-c:a', 'aac', '-b:a', '256k']]]) {
  test(`empalme sin silencio entre pistas (${ext})`, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-gap-'));
    const full = path.join(dir, 'full.wav');
    ff(['-f', 'lavfi', '-i', "aevalsrc='0.5*sin(2*PI*440*t)|0.5*sin(2*PI*440*t)':s=44100:d=6", '-c:a', 'pcm_s16le', full]);
    ff(['-i', full, '-t', '3', ...codec, path.join(dir, `a.${ext}`)]);
    ff(['-ss', '3', '-i', full, ...codec, path.join(dir, `b.${ext}`)]);
    const a = await decode(path.join(dir, `a.${ext}`));
    const b = await decode(path.join(dir, `b.${ext}`));
    const framesA = a.length / 2;
    const framesB = b.length / 2;
    // Cada mitad dura exactamente 3 s (± 1 ms): sin relleno agregado ni recortes.
    assert.ok(Math.abs(framesA - 3 * RATE) <= 48, `${ext}: primera mitad ${framesA} cuadros`);
    assert.ok(Math.abs(framesB - 3 * RATE) <= 48, `${ext}: segunda mitad ${framesB} cuadros`);
    // Alrededor del empalme no hay hueco: la señal sigue con su amplitud normal.
    const L = (arr, i) => arr[i * 2];
    let minPeak = 1;
    for (let w = -10; w < 10; w++) {
      let peak = 0;
      for (let k = 0; k < 120; k++) {
        const i = w * 120 + k;
        const v = i < 0 ? L(a, framesA + i) : L(b, i);
        peak = Math.max(peak, Math.abs(v));
      }
      minPeak = Math.min(minPeak, peak);
    }
    assert.ok(minPeak > 0.4, `${ext}: hueco en el empalme (pico mínimo ${minPeak.toFixed(3)})`);
  });
}

test('adelantar: empieza en el punto pedido', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-seek-'));
  const f = path.join(dir, 'a.flac');
  ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-c:a', 'flac', f]);
  const pcm = await decode(f, 2);
  assert.ok(Math.abs(pcm.length / 2 - 3 * RATE) <= 48);
});

test('archivo dañado: un solo aviso de error y ningún «fin»', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-bad-'));
  const f = path.join(dir, 'roto.flac');
  await fs.writeFile(f, 'esto no es audio');
  const events = [];
  await new Promise((resolve) => {
    const s = new DecodeStream({ file: f, rate: RATE, onChunk: () => events.push('pcm'), onEnd: () => events.push('end'), onError: () => events.push('error') });
    s.more(RATE);
    s.open();
    setTimeout(resolve, 1500);
  });
  assert.deepEqual(events, ['error']);
});

test('closeAndWait: ffmpeg suelta el archivo antes de continuar', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-free-'));
  const f = path.join(dir, 'a.flac');
  ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=120', '-c:a', 'flac', f]);
  let ended = false;
  const s = new DecodeStream({ file: f, rate: RATE, onChunk: () => {}, onEnd: () => (ended = true), onError: () => {} });
  s.more(RATE); // pide solo 1 s: ffmpeg queda vivo, en pausa, con el archivo abierto
  await s.open();
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(s.exited, undefined);
  await s.closeAndWait();
  assert.equal(s.exited, true);
  assert.equal(ended, false, 'cerrar no cuenta como fin de pista');
});
