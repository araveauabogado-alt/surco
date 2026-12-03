import path from 'node:path';
import { ByteVector, File, Picture, PictureType, TagTypes } from 'node-taglib-sharp';

// Qué tipo de etiqueta crear si el archivo no tiene ninguna.
function preferredTagType(file) {
  const ext = path.extname(file).toLowerCase();
  if (['.flac', '.ogg', '.opus'].includes(ext)) return TagTypes.Xiph;
  if (['.m4a', '.mp4', '.aac', '.alac'].includes(ext)) return TagTypes.Apple;
  if (ext === '.wma') return TagTypes.Asf;
  if (['.ape', '.wv'].includes(ext)) return TagTypes.Ape;
  return TagTypes.Id3v2;
}

const num = (v) => {
  if (v === '' || v === null || v === undefined) return 0;
  const n = parseInt(String(v), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const list = (v) => (v ? [String(v)] : []);

// Aplica cambios a un archivo. `changes` solo trae los campos que el usuario tocó;
// un string vacío borra el campo.
export function writeTags(file, changes, coverPath) {
  const f = File.createFromPath(file);
  try {
    f.getTag(preferredTagType(file), true);
    const tag = f.tag;
    if ('title' in changes) tag.title = changes.title || undefined;
    if ('artist' in changes) tag.performers = list(changes.artist);
    if ('albumArtist' in changes) tag.albumArtists = list(changes.albumArtist);
    if ('album' in changes) tag.album = changes.album || undefined;
    if ('year' in changes) tag.year = num(changes.year);
    if ('genre' in changes) tag.genres = list(changes.genre);
    if ('trackNo' in changes) tag.track = num(changes.trackNo);
    if ('trackTotal' in changes) tag.trackCount = num(changes.trackTotal);
    if ('discNo' in changes) tag.disc = num(changes.discNo);
    if ('compilation' in changes) tag.isCompilation = changes.compilation === true || changes.compilation === '1';
    if (coverPath) {
      const pic = Picture.fromPath(coverPath);
      pic.type = PictureType.FrontCover;
      tag.pictures = [pic];
    } else if (coverPath === null) {
      tag.pictures = [];
    }
    f.save();
  } finally {
    f.dispose();
  }
}

// Escribe varios archivos y devuelve qué salió bien y qué falló, sin detenerse
// en el primer error (por ejemplo, un archivo bloqueado por otro programa).
export function writeMany(items, coverPath, onProgress = () => {}) {
  const ok = [];
  const failed = [];
  items.forEach(({ path: p, changes }, i) => {
    try {
      writeTags(p, changes || {}, coverPath);
      ok.push(p);
    } catch (e) {
      failed.push({ path: p, error: friendlyError(e) });
    }
    onProgress({ done: i + 1, total: items.length });
  });
  return { ok, failed };
}

function friendlyError(e) {
  const msg = String(e?.message || e);
  if (/EBUSY|EPERM|locked/i.test(msg)) return 'El archivo está en uso por otro programa.';
  if (/EACCES|read-only/i.test(msg)) return 'Sin permiso de escritura (¿archivo de solo lectura?).';
  return msg;
}

// --- Deshacer: lectura exacta de los campos que se van a cambiar (con varios valores
// tal cual estaban) y restauración posterior.
const FIELDS = {
  title: (t) => t.title ?? null,
  artist: (t) => [...(t.performers || [])],
  albumArtist: (t) => [...(t.albumArtists || [])],
  album: (t) => t.album ?? null,
  year: (t) => t.year || 0,
  genre: (t) => [...(t.genres || [])],
  trackNo: (t) => t.track || 0,
  trackTotal: (t) => t.trackCount || 0,
  discNo: (t) => t.disc || 0,
  compilation: (t) => !!t.isCompilation
};

// Devuelve { fields, pictures? } con el valor actual de cada campo pedido.
export function readRaw(file, keys, withPictures) {
  const f = File.createFromPath(file);
  try {
    const t = f.tag;
    const fields = {};
    for (const k of keys) if (FIELDS[k]) fields[k] = FIELDS[k](t);
    const out = { fields };
    if (withPictures) out.pictures = (t.pictures || []).map((p) => ({ data: Buffer.from(p.data.toByteArray()), mime: p.mimeType, type: p.type, description: p.description || '' }));
    return out;
  } finally {
    f.dispose();
  }
}

export function restoreRaw(file, raw) {
  const f = File.createFromPath(file);
  try {
    f.getTag(preferredTagType(file), true);
    const t = f.tag;
    const v = raw.fields || {};
    if ('title' in v) t.title = v.title || undefined;
    if ('artist' in v) t.performers = v.artist;
    if ('albumArtist' in v) t.albumArtists = v.albumArtist;
    if ('album' in v) t.album = v.album || undefined;
    if ('year' in v) t.year = v.year;
    if ('genre' in v) t.genres = v.genre;
    if ('trackNo' in v) t.track = v.trackNo;
    if ('trackTotal' in v) t.trackCount = v.trackTotal;
    if ('discNo' in v) t.disc = v.discNo;
    if ('compilation' in v) t.isCompilation = v.compilation;
    if (raw.pictures) {
      t.pictures = raw.pictures.map((p) => {
        const pic = Picture.fromData(ByteVector.fromByteArray(p.data));
        pic.type = p.type;
        if (p.mime) pic.mimeType = p.mime;
        if (p.description) pic.description = p.description;
        return pic;
      });
    }
    f.save();
  } finally {
    f.dispose();
  }
}
