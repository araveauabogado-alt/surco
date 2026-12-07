// Archivos, carpetas y listas que llegan por la línea de comandos: doble clic en el
// Explorador o el menú del botón derecho («Reproducir en Surco» / «Agregar a la cola de Surco»).
import fs from 'node:fs/promises';
import path from 'node:path';

export const LIST_EXT = new Set(['.m3u8', '.m3u']);
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

// --enqueue agrega al final de la cola; sin bandera (o con --play) se reproduce en una cola nueva.
export function parseArgs(argv) {
  const args = argv.filter(Boolean);
  const mode = args.includes('--enqueue') ? 'enqueue' : 'play';
  const paths = args.filter((a) => !a.startsWith('-') && (path.isAbsolute(a) || /^[a-z]:[\\/]/i.test(a)));
  return { mode, paths };
}

// Orden dentro de una carpeta: por subcarpeta, disco, n.º de pista y nombre de archivo.
export function sortByAlbum(paths, trackOf = () => null) {
  const key = (p) => {
    const t = trackOf(p) || {};
    return { dir: path.dirname(p), disc: t.discNo || 0, no: t.trackNo || 1e6, name: path.basename(p) };
  };
  return paths
    .map((p) => [p, key(p)])
    .sort(([, a], [, b]) => collator.compare(a.dir, b.dir) || a.disc - b.disc || a.no - b.no || collator.compare(a.name, b.name))
    .map(([p]) => p);
}

// Convierte la selección en rutas de audio, en orden de reproducción.
// Windows abre una instancia por archivo y en cualquier orden: la selección se ordena por ruta.
export async function expandPaths(paths, { isAudio, walk, readM3u, trackOf }) {
  const out = [];
  for (const p of [...new Set(paths)].sort(collator.compare)) {
    let st;
    try {
      st = await fs.stat(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) out.push(...sortByAlbum(await walk(p), trackOf));
    else if (LIST_EXT.has(path.extname(p).toLowerCase())) {
      try {
        const { paths: items } = await readM3u(p);
        out.push(...items.filter((x) => isAudio(x)));
      } catch {
        /* lista ilegible */
      }
    } else if (isAudio(p)) out.push(p);
  }
  // Una sola selección de archivos sueltos de varias carpetas también va en orden de álbum.
  const onlyFiles = paths.every((p) => isAudio(p));
  return onlyFiles ? sortByAlbum([...new Set(out)], trackOf) : out;
}
