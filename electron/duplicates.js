import fs from 'node:fs';
import crypto from 'node:crypto';
import { compare, MATCH_THRESHOLD } from './fingerprint.js';

const DURATION_TOLERANCE = 3; // segundos

const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\((feat|ft|with)[^)]*\)|\[[^\]]*\]/g, '')
    .replace(/\b(remaster(ed)?|\d{4} remaster|version|versión)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

class UnionFind {
  constructor() {
    this.p = new Map();
  }
  find(x) {
    if (!this.p.has(x)) this.p.set(x, x);
    let r = x;
    while (this.p.get(r) !== r) r = this.p.get(r);
    this.p.set(x, r);
    return r;
  }
  union(a, b) {
    this.p.set(this.find(a), this.find(b));
  }
  groups() {
    const m = new Map();
    for (const x of this.p.keys()) {
      const r = this.find(x);
      if (!m.has(r)) m.set(r, []);
      m.get(r).push(x);
    }
    return [...m.values()].filter((g) => g.length > 1);
  }
}

// Pares de pistas con duración parecida: solo esas se comparan entre sí.
function candidatePairs(tracks) {
  const sorted = [...tracks].filter((t) => t.duration > 0).sort((a, b) => a.duration - b.duration);
  const pairs = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].duration - sorted[i].duration <= DURATION_TOLERANCE; j++) pairs.push([sorted[i], sorted[j]]);
  }
  return pairs;
}

export function byTags(tracks) {
  const uf = new UnionFind();
  for (const [a, b] of candidatePairs(tracks)) {
    const ta = norm(a.title), tb = norm(b.title);
    if (ta && ta === tb && norm(a.artist) === norm(b.artist)) uf.union(a.id, b.id);
  }
  return uf.groups();
}

function hashFile(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(p).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

export async function byHash(tracks, onProgress = () => {}) {
  const bySize = new Map();
  for (const t of tracks) {
    if (!bySize.has(t.size)) bySize.set(t.size, []);
    bySize.get(t.size).push(t);
  }
  const same = [...bySize.values()].filter((g) => g.length > 1).flat();
  const uf = new UnionFind();
  const byHashMap = new Map();
  for (let i = 0; i < same.length; i++) {
    const t = same[i];
    try {
      const h = `${t.size}:${await hashFile(t.path)}`;
      if (byHashMap.has(h)) uf.union(t.id, byHashMap.get(h));
      else byHashMap.set(h, t.id);
    } catch {}
    onProgress({ done: i + 1, total: same.length });
  }
  return uf.groups();
}

// Compara por sonido. `getFp` devuelve la huella de una pista (con caché).
export async function byAudio(tracks, getFp, onProgress = () => {}, isCancelled = () => false) {
  const pairs = candidatePairs(tracks);
  const needed = new Map();
  for (const [a, b] of pairs) {
    needed.set(a.id, a);
    needed.set(b.id, b);
  }
  const fps = new Map();
  const errors = [];
  const list = [...needed.values()];
  for (let i = 0; i < list.length; i++) {
    if (isCancelled()) return { groups: [], errors, cancelled: true };
    const t = list[i];
    try {
      fps.set(t.id, await getFp(t));
    } catch (e) {
      errors.push({ path: t.path, error: String(e.message || e) });
    }
    onProgress({ done: i + 1, total: list.length });
  }
  const uf = new UnionFind();
  const scores = new Map();
  for (const [a, b] of pairs) {
    const fa = fps.get(a.id), fb = fps.get(b.id);
    if (!fa || !fb) continue;
    const ber = compare(fa, fb);
    if (ber < MATCH_THRESHOLD) {
      uf.union(a.id, b.id);
      scores.set(a.id, Math.min(scores.get(a.id) ?? 1, ber));
      scores.set(b.id, Math.min(scores.get(b.id) ?? 1, ber));
    }
  }
  return { groups: uf.groups(), errors, scores };
}

// Puntaje para elegir automáticamente qué copia conservar.
export function quality(t) {
  let s = 0;
  if (t.lossless) s += 1e6;
  s += (t.bitsPerSample || 16) * 1e4;
  s += (t.sampleRate || 44100) / 10;
  s += (t.bitrate || 0) / 1000;
  if (t.coverId) s += 50;
  for (const k of ['year', 'genre', 'album', 'artist', 'trackNo']) if (t[k]) s += 10;
  // A igual calidad: evita nombres de copia ("(1)", "copia") y prefiere el archivo más antiguo.
  if (/(\bcopia\b|\bcopy\b|\(\d+\)|duplicad)/i.test(t.path.split(/[\\/]/).pop())) s -= 5;
  s -= (t.mtime || 0) / 1e15;
  return s;
}
