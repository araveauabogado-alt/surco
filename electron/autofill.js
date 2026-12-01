// Autocompletado de datos de álbumes: detecta lo que falta, busca en MusicBrainz
// (y la carátula en Cover Art Archive), deduce lo que puede de la carpeta y arma
// propuestas. Nada se escribe en los archivos hasta que el usuario las aprueba.
import fs from 'node:fs/promises';
import path from 'node:path';
import { albumKey, albumArtistOf, VARIOUS } from './reader.js';
import { readJson, writeJson } from './store.js';

const MB = 'https://musicbrainz.org/ws/2';
const CAA = 'https://coverartarchive.org';
const USER_AGENT = 'Surco/0.4 ( https://github.com/araveauabogado-alt/surco )';

export const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/^(the|los|las|el|la)\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const luceneEscape = (s) => String(s).replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1');
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const isVA = (name) => /^(various artists|varios artistas|va|various)$/i.test(String(name || '').trim());

// Cliente de MusicBrainz: como mucho una consulta por segundo (lo exige su servicio)
// y caché en disco para no repetir consultas entre sesiones.
export class MusicBrainz {
  constructor({ fetchImpl = fetch, cacheFile, minInterval = 1100 } = {}) {
    this.fetch = fetchImpl;
    this.cacheFile = cacheFile;
    this.minInterval = minInterval;
    this.last = 0;
    this.queue = Promise.resolve();
    this.cache = null;
    this.dirty = false;
  }
  async loadCache() {
    if (this.cache) return;
    this.cache = this.cacheFile ? await readJson(this.cacheFile, {}) : {};
  }
  async saveCache() {
    if (this.cacheFile && this.dirty) {
      this.dirty = false;
      await writeJson(this.cacheFile, this.cache);
    }
  }
  async get(url) {
    await this.loadCache();
    if (this.cache[url]) return this.cache[url];
    const run = async () => {
      const wait = this.last + this.minInterval - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.last = Date.now();
      let res;
      for (let attempt = 0; attempt < 3; attempt++) {
        res = await this.fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
        if (res.status !== 503 && res.status !== 429) break;
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); // servicio ocupado: se reintenta
        this.last = Date.now();
      }
      if (!res.ok) throw new Error(`MusicBrainz respondió ${res.status}`);
      const data = await res.json();
      this.cache[url] = data;
      this.dirty = true;
      return data;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }
  searchReleases(artist, album) {
    const q = [`release:"${luceneEscape(album)}"`, isVA(artist) ? 'artist:"Various Artists"' : `artist:"${luceneEscape(artist)}"`].join(' AND ');
    return this.get(`${MB}/release/?query=${encodeURIComponent(q)}&fmt=json&limit=5`);
  }
  release(id) {
    return this.get(`${MB}/release/${id}?inc=recordings+artist-credits+release-groups+genres+tags&fmt=json`);
  }
}

export const coverArtUrl = (releaseId, size = 1200) => `${CAA}/release/${releaseId}/front-${size}`;

// ---------------------------------------------------------------------------
// Qué falta en cada álbum.

const FIELD_LABELS = {
  albumArtist: 'Artista del álbum',
  compilation: 'Compilación',
  year: 'Año',
  genre: 'Género',
  trackNo: 'N.º de pista',
  trackTotal: 'Total de pistas',
  discNo: 'Disco',
  cover: 'Carátula'
};

export function groupAlbums(tracks) {
  const map = new Map();
  for (const t of tracks) {
    if (!t.album) continue;
    const k = `${path.dirname(t.path).toLowerCase()}\u0000${albumKey(t)}`;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(t);
  }
  return [...map.entries()].map(([key, ts]) => {
    ts.sort((a, b) => (a.discNo || 1) - (b.discNo || 1) || (a.trackNo || 999) - (b.trackNo || 999) || a.path.localeCompare(b.path));
    const t0 = ts[0];
    return { id: key, title: t0.album, artist: albumArtistOf(t0) || 'Artista desconocido', dir: path.dirname(t0.path), coverId: ts.find((t) => t.coverId)?.coverId || null, tracks: ts };
  });
}

export function missingOf(album) {
  const ts = album.tracks;
  const miss = [];
  const some = (fn) => ts.some(fn);
  if (some((t) => !t.year)) miss.push('year');
  if (some((t) => !t.genre)) miss.push('genre');
  if (some((t) => !t.albumArtist)) miss.push('albumArtist');
  if (some((t) => !t.trackNo)) miss.push('trackNo');
  if (some((t) => !t.trackTotal)) miss.push('trackTotal');
  if (!album.coverId) miss.push('cover');
  return miss;
}

// ---------------------------------------------------------------------------
// Deducciones locales (sin internet).

export function localGuess(album) {
  const name = path.basename(album.dir);
  const out = {};
  const y = /(?:^|[^\d])((?:19|20)\d{2})(?:[^\d]|$)/.exec(name);
  if (y) out.year = Number(y[1]);
  const artists = new Set(album.tracks.map((t) => t.artist).filter(Boolean));
  if (artists.size === 1) out.albumArtist = [...artists][0];
  else if (artists.size > 1) {
    out.albumArtist = VARIOUS;
    out.compilation = true;
  }
  const disc = /(?:cd|disc|disco)\s*[-_.]?\s*(\d{1,2})/i.exec(name);
  if (disc) out.discNo = Number(disc[1]);
  // Total de pistas por disco: las pistas del álbum en la carpeta (o el número de
  // pista más alto, si es mayor, por si falta algún archivo).
  out.totals = {};
  const byDisc = new Map();
  for (const t of album.tracks) {
    const d = t.discNo || 1;
    if (!byDisc.has(d)) byDisc.set(d, []);
    byDisc.get(d).push(t);
  }
  for (const [d, ts] of byDisc) out.totals[d] = Math.max(ts.length, ...ts.map((t) => t.trackNo || 0));
  // Número de pista desde el nombre del archivo ("03 Título.flac", "3-03 Título").
  out.trackNos = {};
  for (const t of album.tracks) {
    const m = /^\s*(?:(\d)[-.])?(\d{1,3})[\s._-]/.exec(path.basename(t.path));
    if (m) out.trackNos[t.id] = { trackNo: Number(m[2]), discNo: m[1] ? Number(m[1]) : undefined };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Resultados de MusicBrainz.

const creditName = (ac) => (ac || []).map((c) => (c.name || c.artist?.name || '') + (c.joinphrase || '')).join('').trim();

// Qué tan probable es que el resultado sea este álbum (0–100).
export function scoreCandidate(album, r) {
  let s = Number(r.score ?? 80);
  const mbArtist = creditName(r['artist-credit']);
  const vaLocal = album.artist === VARIOUS || isVA(album.artist);
  if (!(vaLocal && isVA(mbArtist)) && norm(mbArtist) !== norm(album.artist)) s *= 0.7;
  if (norm(r.title) !== norm(album.title)) s *= 0.75;
  const mbCount = r['track-count'] ?? (r.media || []).reduce((n, m) => n + (m['track-count'] || 0), 0);
  const local = album.tracks.length;
  if (mbCount && local > mbCount) s *= 0.6;
  else if (mbCount && local < mbCount) s *= 0.9;
  if (r.status && r.status !== 'Official') s *= 0.95;
  return Math.max(0, Math.min(100, Math.round(s)));
}

export function describeCandidate(r) {
  const year = (r.date || '').slice(0, 4);
  const count = r['track-count'] ?? (r.media || []).reduce((n, m) => n + (m['track-count'] || 0), 0);
  return [r.title, '—', creditName(r['artist-credit']), year && `· ${year}`, r.country && `· ${r.country}`, count && `· ${count} pistas`].filter(Boolean).join(' ');
}

function topGenre(rel) {
  const pool = [...(rel.genres || []), ...(rel['release-group']?.genres || [])];
  const tags = [...(rel.tags || []), ...(rel['release-group']?.tags || [])];
  const list = pool.length ? pool : tags;
  if (!list.length) return null;
  const best = [...list].sort((a, b) => (b.count || 0) - (a.count || 0))[0];
  return capitalize(best.name);
}

// Empareja cada pista local con una pista del lanzamiento de MusicBrainz:
// por número (y disco), por título o por duración.
export function matchTracks(album, rel) {
  const mbTracks = [];
  for (const m of rel.media || []) {
    const total = m['track-count'] || (m.tracks || []).length;
    for (const t of m.tracks || []) mbTracks.push({ disc: m.position || 1, no: Number(t.position || t.number), title: t.title || t.recording?.title, length: (t.length || t.recording?.length || 0) / 1000, total, discs: (rel.media || []).length });
  }
  const used = new Set();
  const out = {};
  const take = (t, mt) => {
    used.add(mt);
    out[t.id] = mt;
  };
  for (const t of album.tracks) {
    let mt = null;
    if (t.trackNo) mt = mbTracks.find((x) => !used.has(x) && x.no === t.trackNo && (!t.discNo || x.disc === t.discNo) && (!t.duration || !x.length || Math.abs(x.length - t.duration) < 8));
    if (!mt) mt = mbTracks.find((x) => !used.has(x) && norm(x.title) && norm(x.title) === norm(t.title));
    if (!mt && t.duration) {
      const near = mbTracks.filter((x) => !used.has(x) && x.length && Math.abs(x.length - t.duration) < 2);
      if (near.length === 1) mt = near[0];
    }
    if (mt) take(t, mt);
  }
  return out;
}

// Arma la propuesta de un álbum. `rel` es el lanzamiento elegido (o null si no hubo resultado).
export function buildProposal(album, { rel = null, score = 0, candidates = [], local = localGuess(album) } = {}) {
  const ts = album.tracks;
  const fields = [];
  const commonVal = (k) => {
    const vals = new Set(ts.map((t) => t[k] || ''));
    return vals.size === 1 ? [...vals][0] : null;
  };
  const add = (key, proposed, source, currentOverride) => {
    if (proposed === null || proposed === undefined || proposed === '') return;
    const cur = commonVal(key);
    const missing = ts.some((t) => !t[key]);
    if (!missing && String(cur) === String(proposed)) return; // ya está así
    if (!missing) return; // solo se completan datos faltantes, no se reemplaza lo que hay
    fields.push({ key, label: FIELD_LABELS[key], current: currentOverride ?? (cur ? String(cur) : ts.some((t) => t[key]) ? 'varios valores' : '—'), proposed: String(proposed), source });
  };

  let trackChanges = {};
  if (rel) {
    const mbArtist = creditName(rel['artist-credit']);
    const comp = (rel['release-group']?.['secondary-types'] || []).includes('Compilation') || isVA(mbArtist);
    add('albumArtist', isVA(mbArtist) ? VARIOUS : mbArtist, 'MusicBrainz');
    if (comp && ts.some((t) => !t.compilation) && isVA(mbArtist)) fields.push({ key: 'compilation', label: FIELD_LABELS.compilation, current: 'No', proposed: 'Sí', source: 'MusicBrainz' });
    const year = Number((rel.date || '').slice(0, 4)) || null;
    add('year', year || local.year, year ? 'MusicBrainz' : 'Nombre de carpeta');
    add('genre', topGenre(rel), 'MusicBrainz');
    const matched = matchTracks(album, rel);
    for (const t of ts) {
      const mt = matched[t.id];
      if (!mt) continue;
      const ch = {};
      if (!t.trackNo) ch.trackNo = String(mt.no);
      if (!t.trackTotal) ch.trackTotal = String(mt.total);
      if (!t.discNo && mt.discs > 1) ch.discNo = String(mt.disc);
      if (Object.keys(ch).length) trackChanges[t.id] = ch;
    }
  } else {
    add('albumArtist', local.albumArtist, 'Etiquetas de las pistas');
    if (local.compilation && ts.some((t) => !t.compilation) && local.albumArtist === VARIOUS) fields.push({ key: 'compilation', label: FIELD_LABELS.compilation, current: 'No', proposed: 'Sí', source: 'Etiquetas de las pistas' });
    add('year', local.year, 'Nombre de carpeta');
  }
  // Números de pista desde el nombre del archivo, si MusicBrainz no los dio.
  for (const t of ts) {
    const g = local.trackNos?.[t.id];
    if (!t.trackNo && g && !trackChanges[t.id]?.trackNo) trackChanges[t.id] = { ...(trackChanges[t.id] || {}), trackNo: String(g.trackNo), _noLocal: true, ...(g.discNo && !t.discNo ? { discNo: String(g.discNo) } : {}) };
  }
  if (!rel && local.discNo && ts.some((t) => !t.discNo)) add('discNo', local.discNo, 'Nombre de carpeta');
  // Total de pistas calculado con las pistas de la carpeta, si MusicBrainz no lo dio.
  for (const t of ts) {
    if (t.trackTotal || trackChanges[t.id]?.trackTotal) continue;
    const disc = Number(trackChanges[t.id]?.discNo || t.discNo || 1);
    const total = local.totals?.[disc];
    if (total) trackChanges[t.id] = { ...(trackChanges[t.id] || {}), trackTotal: String(total), _totalLocal: true };
  }
  const withNo = Object.values(trackChanges).filter((c) => c.trackNo);
  if (withNo.length) {
    const nos = withNo.map((c) => Number(c.trackNo)).sort((a, b) => a - b);
    const missingNos = ts.filter((t) => !t.trackNo).length;
    fields.push({
      key: 'trackNo',
      label: 'N.º de pista',
      current: `${missingNos} de ${ts.length} sin número`,
      proposed: `${String(nos[0]).padStart(2, '0')} al ${String(nos[nos.length - 1]).padStart(2, '0')} (${withNo.length} ${withNo.length === 1 ? 'pista' : 'pistas'})`,
      source: rel && withNo.some((c) => !c._noLocal) ? 'MusicBrainz' : 'Nombre de archivo'
    });
  }
  const withTotal = Object.values(trackChanges).filter((c) => c.trackTotal);
  if (withTotal.length) {
    const totals = [...new Set(withTotal.map((c) => c.trackTotal))];
    fields.push({
      key: 'trackTotal',
      label: 'Total de pistas',
      current: '—',
      proposed: totals.length === 1 ? totals[0] : totals.join(' / ') + ' (por disco)',
      source: withTotal.every((c) => c._totalLocal) ? 'Pistas en la carpeta' : 'MusicBrainz'
    });
  }
  for (const c of Object.values(trackChanges)) {
    delete c._totalLocal;
    delete c._noLocal;
  }
  let cover = null;
  if (!album.coverId && rel && rel['cover-art-archive']?.front !== false) {
    cover = { url: coverArtUrl(rel.id, 500), downloadUrl: coverArtUrl(rel.id, 1200) };
    fields.push({ key: 'cover', label: FIELD_LABELS.cover, current: 'Sin carátula', proposed: 'Frontal de Cover Art Archive', source: 'Cover Art Archive' });
  }
  return {
    id: album.id,
    title: album.title,
    artist: album.artist,
    dir: album.dir,
    coverId: album.coverId,
    trackIds: ts.map((t) => t.id),
    score: rel ? score : 0,
    releaseId: rel?.id || null,
    match: rel ? describeCandidate(rel) : 'Sin resultados en MusicBrainz',
    candidates,
    fields,
    trackChanges,
    cover
  };
}

// ¿Hace falta consultar internet? Solo si falta algo que no se puede deducir localmente:
// año (si la carpeta no lo dice), género, carátula o un artista del álbum dudoso.
export function needsRemote(album, local = localGuess(album)) {
  const miss = new Set(missingOf(album));
  if (miss.has('genre') || miss.has('cover')) return true;
  if (miss.has('year') && !local.year) return true;
  if (miss.has('albumArtist') && !local.albumArtist) return true;
  return false;
}

// Propuesta solo con deducciones locales (instantánea).
export function proposeLocal(album) {
  return { ...buildProposal(album, { local: localGuess(album) }), remote: needsRemote(album) ? 'pending' : 'none' };
}

// Busca un álbum en MusicBrainz y devuelve la propuesta.
export async function proposeFor(album, mb, { releaseId } = {}) {
  const local = localGuess(album);
  let candidates = [];
  let rel = null;
  let score = 0;
  try {
    const res = await mb.searchReleases(album.artist, album.title);
    candidates = (res.releases || [])
      .map((r) => ({ id: r.id, score: scoreCandidate(album, r), label: describeCandidate(r) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
    const chosen = releaseId ? candidates.find((c) => c.id === releaseId) || { id: releaseId, score: 0 } : candidates[0];
    if (chosen && (releaseId || chosen.score >= 50)) {
      rel = await mb.release(chosen.id);
      score = chosen.score;
    }
  } catch (e) {
    return { ...buildProposal(album, { local }), error: String(e.message || e), remote: 'error' };
  }
  return { ...buildProposal(album, { rel, score, candidates, local }), remote: 'done' };
}

// Convierte una propuesta aprobada (con los campos elegidos) en cambios por pista.
export function changesFor(proposal, tracksById, selectedKeys) {
  const sel = new Set(selectedKeys);
  const items = [];
  for (const id of proposal.trackIds) {
    const t = tracksById.get(id);
    if (!t) continue;
    const ch = {};
    for (const f of proposal.fields) {
      if (!sel.has(f.key)) continue;
      if (['albumArtist', 'year', 'genre', 'discNo'].includes(f.key) && !t[f.key]) ch[f.key] = f.proposed;
      if (f.key === 'compilation') ch.compilation = '1';
    }
    const tc = proposal.trackChanges[id];
    if (tc) {
      if (sel.has('trackNo')) for (const k of ['trackNo', 'discNo']) if (tc[k] && !t[k]) ch[k] = tc[k];
      if (sel.has('trackTotal') && tc.trackTotal && !t.trackTotal) ch.trackTotal = tc.trackTotal;
    }
    if (Object.keys(ch).length) items.push({ id, path: t.path, changes: ch, before: Object.fromEntries(Object.keys(ch).map((k) => [k, k === 'compilation' ? (t.compilation ? '1' : '0') : t[k] ?? ''])) });
  }
  return items;
}

// Registro para deshacer: valores anteriores de cada campo tocado.
export async function saveUndo(dir, entry) {
  const file = path.join(dir, `${Date.now()}.json`);
  await writeJson(file, entry);
  return path.basename(file, '.json');
}

export async function listUndo(dir) {
  let files = [];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort().reverse();
  } catch {}
  const out = [];
  for (const f of files.slice(0, 20)) {
    const d = await readJson(path.join(dir, f), null);
    if (d) out.push({ id: f.replace('.json', ''), at: d.at, albums: d.albums, tracks: d.items.length });
  }
  return out;
}
