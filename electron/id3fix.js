// Etiquetas ID3v2 con textos UTF-16 de largo impar: algunos programas los terminan con un
// solo byte nulo en vez de dos. music-metadata descarta esos textos y queda la ID3v1, que
// corta a 30 caracteres y no tiene ’ ni japonés. Aquí se corrige la copia en memoria
// quitando el byte sobrante; el archivo no se toca.
import fs from 'node:fs/promises';
import { parseBuffer } from 'music-metadata';

const ODD_TEXT = /Expected even number of octets/;

const be = (b, o, n) => b.readUIntBE(o, n);
const syncsafe = (b, o) => ((b[o] & 127) << 21) | ((b[o + 1] & 127) << 14) | ((b[o + 2] & 127) << 7) | (b[o + 3] & 127);
const toSyncsafe = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);

// Recibe el archivo completo y devuelve una copia corregida, o null si no hay nada que
// corregir (o la etiqueta usa opciones poco comunes que es mejor no tocar).
export function repairOddUtf16(buf) {
  if (buf.length < 10 || buf.toString('latin1', 0, 3) !== 'ID3') return null;
  const major = buf[3];
  if (major < 2 || major > 4 || buf[5] & 0xc0) return null; // desincronizada, comprimida o con cabecera extendida
  const end = 10 + syncsafe(buf, 6);
  if (end > buf.length) return null;
  const v2 = major === 2;
  const head = v2 ? 6 : 10;
  const out = [];
  let removed = 0;
  let at = 10;
  while (at + head <= end) {
    const id = buf.toString('latin1', at, at + (v2 ? 3 : 4));
    if (!/^[A-Z0-9]+$/.test(id)) break; // relleno
    const size = v2 ? be(buf, at + 3, 3) : major === 4 ? syncsafe(buf, at + 4) : be(buf, at + 4, 4);
    const next = at + head + size;
    if (next > end) return null;
    const enc = buf[at + head];
    const odd = id[0] === 'T' && size > 1 && (enc === 1 || enc === 2) && size % 2 === 0; // 1 byte de codificación + texto impar
    if (odd && (v2 || buf[at + 9] === 0)) {
      const h = Buffer.from(buf.subarray(at, at + head));
      if (v2) h.writeUIntBE(size - 1, 3, 3);
      else if (major === 4) toSyncsafe(size - 1).copy(h, 4);
      else h.writeUInt32BE(size - 1, 4);
      out.push(h, buf.subarray(at + head, next - 1));
      removed++;
    } else out.push(buf.subarray(at, next));
    at = next;
  }
  if (!removed) return null;
  return Buffer.concat([buf.subarray(0, 6), toSyncsafe(end - 10 - removed), ...out, buf.subarray(at)]);
}

// En big-endian el texto se descarta con un aviso; en little-endian queda con un «�» al final.
const looksOdd = (meta) =>
  meta.quality?.warnings?.some((w) => ODD_TEXT.test(w.message)) ||
  Object.entries(meta.native || {}).some(([type, tags]) => type.startsWith('ID3v2') && tags.some((t) => typeof t.value === 'string' && t.value.endsWith('\uFFFD')));

// Vuelve a interpretar el archivo solo si la primera lectura muestra este defecto.
export async function repairMeta(file, meta, options) {
  if (!looksOdd(meta)) return meta;
  const fixed = repairOddUtf16(await fs.readFile(file));
  return fixed ? parseBuffer(fixed, { path: file, size: fixed.length }, options) : meta;
}
