import path from 'node:path';
import { File, Picture, PictureType, TagTypes } from 'node-taglib-sharp';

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
