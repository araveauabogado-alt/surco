import { fold, NON_WORD } from '../electron/textkey.js';
export const VARIOUS = 'Varios artistas';
// Artista del álbum efectivo: la etiqueta, o "Varios artistas" si es compilación
// (marcada o deducida porque la carpeta mezcla artistas en un mismo álbum).
export const albumArtistOf = (t) => t.albumArtist || (t.compilation ? VARIOUS : t.inferredVA ? t.inferredArtist || VARIOUS : t.artist) || '';

export function albumKey(t) {
  return `${(albumArtistOf(t) || 'Desconocido').toLowerCase()}\u0000${(t.album || 'Sin álbum').toLowerCase()}`;
}

const trackSort = (a, b) => (a.discNo || 1) - (b.discNo || 1) || (a.trackNo || 999) - (b.trackNo || 999) || a.path.localeCompare(b.path);

// Orden alfabético para español y japonés (la intercalación «es» trae la ñ y el kana en orden gojūon;
// ancho completo = medio ancho, hiragana = katakana, sin mayúsculas ni tildes, números naturales).
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
export const compareText = (a, b) => collator.compare(a || '', b || '');

export function groupAlbums(tracks) {
  const map = new Map();
  for (const t of tracks) {
    const k = albumKey(t);
    let a = map.get(k);
    if (!a) {
      a = { key: k, title: t.album || 'Sin álbum', artist: albumArtistOf(t) || 'Artista desconocido', year: null, coverId: null, tracks: [], added: 0, hires: false, formats: new Set() };
      map.set(k, a);
    }
    a.tracks.push(t);
    a.year = a.year || t.year;
    a.sortTitle = a.sortTitle || t.albumSort || '';
    a.sortArtist = a.sortArtist || (t.albumArtist ? t.albumArtistSort : !t.compilation && !t.inferredVA ? t.artistSort || t.albumArtistSort : '') || '';
    a.coverId = a.coverId || t.coverId;
    a.added = Math.max(a.added, t.mtime || 0);
    a.formats.add(t.format);
    if (t.lossless && ((t.bitsPerSample || 16) > 16 || (t.sampleRate || 44100) > 48000)) a.hires = true;
  }
  for (const a of map.values()) {
    a.tracks.sort(trackSort);
    // Un álbum lossy con bitrate variable no debe listar cada valor: se muestra solo el códec.
    a.format = a.formats.size === 1 ? [...a.formats][0] : [...new Set(a.tracks.map((t) => (t.lossless ? t.format : t.codecLabel || t.format.split(' ')[0])))].join(' · ');
    a.duration = a.tracks.reduce((s, t) => s + (t.duration || 0), 0);
  }
  return [...map.values()];
}

export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export function fmtLong(sec) {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

export function fmtBytes(n) {
  if (n > 1e9) return (n / 1e9).toFixed(1).replace('.', ',') + ' GB';
  if (n >= 1e6) return Math.round(n / 1e6) + ' MB';
  return Math.max(1, Math.round(n / 1e3)) + ' KB';
}

export const nf = new Intl.NumberFormat('es-CL');

// Texto de búsqueda normalizado por pista (se calcula una vez por objeto de pista:
// al editar etiquetas la pista es un objeto nuevo y se recalcula sola).
const hayCache = new WeakMap();
const hayOf = (t) => {
  let h = hayCache.get(t);
  if (h === undefined) {
    h = fold(`${t.title} ${t.artist} ${t.albumArtist} ${t.album} ${t.genre} ${t.year || ''} ${t.path}`);
    hayCache.set(t, h);
  }
  return h;
};
// Las palabras buscadas se normalizan una vez por búsqueda, no una vez por pista.
let lastQ = null;
let lastWords = [];
export function matches(t, q) {
  if (!q) return true;
  if (q !== lastQ) {
    lastQ = q;
    lastWords = fold(q).split(/\s+/).filter(Boolean);
  }
  const hay = hayOf(t);
  return lastWords.every((w) => hay.includes(w));
}

export const isIncomplete = (t) => !t.year || !t.genre || !t.artist || !t.album || !t.trackNo;


export const coverUrl = (id, rev = 0, thumb = false) => (id ? `surco://${thumb ? 'thumb' : 'cover'}/${encodeURIComponent(id)}?r=${rev || 0}` : null);

export function wheelVolume(e, volume) {
  const d = e.deltaY || e.deltaX;
  if (!d) return volume;
  const step = e.shiftKey ? 0.01 : 0.05;
  const v = Math.round((volume + (d < 0 ? step : -step)) * 100) / 100;
  return Math.max(0, Math.min(1, v));
}

// Clave para detectar el mismo artista escrito de otra forma:
// "LOS FAROS DEL SUR", "Faros del Sur", "Los  Faros del Sur." → "faros del sur"
export const artistKey = (s) =>
  fold(s)
    .replace(/^(the|los|las|la|el|les|le|die)\s+/, '')
    .replace(NON_WORD, ' ')
    .trim();
