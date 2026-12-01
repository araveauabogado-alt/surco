import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ffmpegPath } from './transcode.js';

// Huella acústica al estilo Haitsma–Kalker (huella "robusta" de Philips):
// por cada cuadro se comparan las energías de 33 bandas de frecuencia con las del
// cuadro anterior y se obtienen 32 bits. Dos codificaciones distintas de la misma
// grabación (FLAC, MP3, AAC…) dan huellas casi iguales; canciones distintas, no.

const SR = 5512;
const N = 2048; // ~0,37 s por cuadro
const HOP = 256; // ~46 ms entre cuadros
const SECONDS = 120;
const BANDS = 33;

const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
const edges = Array.from({ length: BANDS + 1 }, (_, i) => {
  const f = 300 * Math.pow(2000 / 300, i / BANDS);
  return Math.round((f * N) / SR);
});

// FFT radix-2 en el sitio.
const rev = new Uint32Array(N);
for (let i = 0, bits = Math.log2(N); i < N; i++) {
  let r = 0;
  for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
  rev[i] = r;
}
const cosT = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / N));
const sinT = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / N));
function fft(re, im) {
  for (let i = 0; i < N; i++) {
    const j = rev[i];
    if (j > i) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1;
    const step = N / size;
    for (let i = 0; i < N; i += size) {
      for (let k = 0; k < half; k++) {
        const c = cosT[k * step], s = sinT[k * step];
        const a = i + k, b = a + half;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

export function decode(file, seconds = SECONDS) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', file, '-t', String(seconds), '-map', '0:a:0', '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { windowsHide: true });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => reject(e.code === 'ENOENT' ? new Error('Falta ffmpeg para calcular huellas acústicas.') : e));
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(err.trim() || `ffmpeg terminó con código ${code}`));
      const buf = Buffer.concat(chunks);
      const pcm = new Float32Array(buf.length >> 1);
      for (let i = 0; i < pcm.length; i++) pcm[i] = buf.readInt16LE(i * 2) / 32768;
      resolve(pcm);
    });
  });
}

export function fingerprintPcm(pcm) {
  const frames = Math.max(0, Math.floor((pcm.length - N) / HOP));
  const out = new Uint32Array(Math.max(0, frames - 1));
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  let prev = null;
  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    for (let i = 0; i < N; i++) {
      re[i] = pcm[off + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    const e = new Float64Array(BANDS);
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++) sum += re[k] * re[k] + im[k] * im[k];
      e[b] = sum;
    }
    if (prev) {
      let bits = 0;
      for (let b = 0; b < 32; b++) {
        const d = e[b] - e[b + 1] - (prev[b] - prev[b + 1]);
        if (d > 0) bits |= 1 << b;
      }
      out[f - 1] = bits >>> 0;
    }
    prev = e;
  }
  return out;
}

function popcount(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Proporción de bits distintos en el mejor desfase (0 = idénticas, ~0,5 = sin relación).
export function compare(a, b, maxOffset = 22, maxFrames = 1300) {
  let best = 1;
  for (let off = -maxOffset; off <= maxOffset; off++) {
    const startA = Math.max(0, off);
    const startB = Math.max(0, -off);
    const len = Math.min(a.length - startA, b.length - startB, maxFrames);
    if (len < 100) continue;
    let diff = 0;
    for (let i = 0; i < len; i++) diff += popcount(a[startA + i] ^ b[startB + i]);
    const ber = diff / (len * 32);
    if (ber < best) best = ber;
  }
  return best;
}

export const MATCH_THRESHOLD = 0.3;

export class FingerprintCache {
  constructor(dir) {
    this.dir = dir;
  }
  file(t) {
    return path.join(this.dir, `${t.id}-${Math.round(t.mtime)}.fp`);
  }
  async get(t) {
    const f = this.file(t);
    try {
      const buf = await fs.readFile(f);
      return new Uint32Array(buf.buffer, buf.byteOffset, buf.length >> 2);
    } catch {}
    const fp = fingerprintPcm(await decode(t.path));
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(f, Buffer.from(fp.buffer, fp.byteOffset, fp.byteLength));
    return fp;
  }
}
