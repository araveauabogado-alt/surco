// Duración exacta de un archivo MP4/M4A según su "edit list" (elst).
// Los codificadores AAC agregan relleno al final de la última trama; la edit list
// dice cuánto audio real hay. ffmpeg recorta el inicio, pero no ese relleno final.
import fs from 'node:fs/promises';

async function readAt(fh, pos, len) {
  const buf = Buffer.alloc(len);
  const { bytesRead } = await fh.read(buf, 0, len, pos);
  return buf.subarray(0, bytesRead);
}

function* boxes(buf, start = 0, end = buf.length) {
  let p = start;
  while (p + 8 <= end) {
    let size = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    let header = 8;
    if (size === 1) {
      size = Number(buf.readBigUInt64BE(p + 8));
      header = 16;
    } else if (size === 0) size = end - p;
    if (size < header || p + size > end) return;
    yield { type, start: p + header, end: p + size };
    p += size;
  }
}

const find = (buf, start, end, type) => {
  for (const b of boxes(buf, start, end)) if (b.type === type) return b;
  return null;
};

// Devuelve la duración en segundos o null si no se puede determinar.
export async function mp4ExactDuration(file) {
  let fh;
  try {
    fh = await fs.open(file, 'r');
    const { size } = await fh.stat();
    // Ubica "moov" recorriendo solo las cabeceras de primer nivel.
    let pos = 0;
    let moov = null;
    while (pos + 8 <= size) {
      const h = await readAt(fh, pos, 16);
      if (h.length < 8) break;
      let bsize = h.readUInt32BE(0);
      const type = h.toString('latin1', 4, 8);
      if (bsize === 1) bsize = Number(h.readBigUInt64BE(8));
      else if (bsize === 0) bsize = size - pos;
      if (bsize < 8) break;
      if (type === 'moov') {
        if (bsize > 64 * 1024 * 1024) return null;
        moov = await readAt(fh, pos, bsize);
        break;
      }
      pos += bsize;
    }
    if (!moov) return null;
    const mv = { start: 8, end: moov.length };
    const mvhd = find(moov, mv.start, mv.end, 'mvhd');
    if (!mvhd) return null;
    const v = moov[mvhd.start];
    const movieScale = v === 1 ? moov.readUInt32BE(mvhd.start + 20) : moov.readUInt32BE(mvhd.start + 12);
    for (const trak of boxes(moov, mv.start, mv.end)) {
      if (trak.type !== 'trak') continue;
      const mdia = find(moov, trak.start, trak.end, 'mdia');
      const hdlr = mdia && find(moov, mdia.start, mdia.end, 'hdlr');
      if (!hdlr || moov.toString('latin1', hdlr.start + 8, hdlr.start + 12) !== 'soun') continue;
      const edts = find(moov, trak.start, trak.end, 'edts');
      const elst = edts && find(moov, edts.start, edts.end, 'elst');
      if (!elst) return null;
      const ev = moov[elst.start];
      const count = moov.readUInt32BE(elst.start + 4);
      let p = elst.start + 8;
      let total = 0;
      for (let i = 0; i < count; i++) {
        let dur, mediaTime;
        if (ev === 1) {
          dur = Number(moov.readBigUInt64BE(p));
          mediaTime = Number(moov.readBigInt64BE(p + 8));
          p += 20;
        } else {
          dur = moov.readUInt32BE(p);
          mediaTime = moov.readInt32BE(p + 4);
          p += 12;
        }
        if (mediaTime !== -1) total += dur; // -1 = tramo vacío
      }
      return total > 0 && movieScale ? total / movieScale : null;
    }
    return null;
  } catch {
    return null;
  } finally {
    await fh?.close();
  }
}
