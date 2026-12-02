import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fss from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Library } from '../electron/library.js';
import { Organizer, folderMatches, planFolders } from '../electron/organize.js';

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

async function tree(dir) {
  const out = [];
  const walk = async (d) => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else out.push(path.relative(dir, p).split(path.sep).join('/'));
    }
  };
  await walk(dir);
  return out.sort();
}

test('carpetas «Artista del álbum - Álbum»: solo se renombra lo que no cumple', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-fold-'));
  const m = path.join(base, 'Musica');
  const mk = async (rel, artist, album, n, extra = []) => {
    await fs.mkdir(path.dirname(path.join(m, rel)), { recursive: true });
    ff(['-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', rel.endsWith('.mp3') ? 'libmp3lame' : 'flac', '-metadata', `title=Tema ${n}`, '-metadata', `artist=${artist}`, '-metadata', `album=${album}`, '-metadata', `track=${n}`, ...extra, path.join(m, rel)]);
  };
  // Ya cumple (con sufijo de año): no se toca.
  await mk('Vera Molina - Hora azul (2021)/1 - Primer aviso.flac', 'Vera Molina', 'Hora azul', 1);
  // Cumple salvo mayúsculas y tildes: no se toca.
  await mk('los faros del sur - mas alla/01.flac', 'Los Faros del Sur', 'Más allá', 1);
  // No cumple: se renombra en su lugar, con carátula y subcarpeta de escaneos.
  await mk('descargas/costa_int/01 track.flac', 'Los Faros del Sur', 'Costa interior', 1);
  await mk('descargas/costa_int/02 track.flac', 'Los Faros del Sur', 'Costa interior', 2);
  await fs.writeFile(path.join(m, 'descargas/costa_int/cover.jpg'), 'x');
  await fs.mkdir(path.join(m, 'descargas/costa_int/Scans'));
  await fs.writeFile(path.join(m, 'descargas/costa_int/Scans/back.jpg'), 'x');
  // Archivo suelto en la raíz.
  await mk('Track01.mp3', 'Tomás Ibar', 'Sal y cobre', 1);
  // Carpeta que mezcla dos álbumes.
  await mk('mix/a.flac', 'Club Atacama', 'Ruido blanco', 5);
  await mk('mix/b.flac', 'Lumbre', 'Distancias', 2);
  // Disco múltiple que ya cumple (CD1/CD2 dentro).
  await mk('Ensamble Norte - Cartografía/CD1/01.flac', 'Ensamble Norte', 'Cartografía', 1, ['-metadata', 'disc=1']);
  await mk('Ensamble Norte - Cartografía/CD2/01.flac', 'Ensamble Norte', 'Cartografía', 1, ['-metadata', 'disc=2']);
  // Compilación sin artista del álbum en carpeta mal nombrada.
  await mk('exitos/1.flac', 'Vera Molina', 'Éxitos 2020', 1);
  await mk('exitos/2.flac', 'Club Atacama', 'Éxitos 2020', 2);
  const before = await tree(m);

  const lib = new Library(path.join(base, 'data'));
  await lib.scan([m]);
  const tracks = lib.snapshot();
  assert.ok(folderMatches('Vera Molina - Hora azul [FLAC 24-96]', tracks.find((t) => t.album === 'Hora azul')));

  const rootOf = (p) => lib.rootOf(p, [m]);
  const { moves } = planFolders(tracks, rootOf, { exists: fss.existsSync });
  const dirs = moves.filter((x) => x.kind === 'dir').map((x) => path.relative(m, x.from) + ' → ' + path.relative(m, x.to)).sort();
  assert.deepEqual(dirs, [
    path.join('descargas', 'costa_int') + ' → ' + path.join('descargas', 'Los Faros del Sur - Costa interior'),
    'exitos → Vera Molina & Club Atacama - Éxitos 2020'
  ]);

  const org = new Organizer(path.join(base, 'data'));
  const res = await org.apply(moves, { moveSidecars: true });
  assert.equal(res.failed.length, 0, JSON.stringify(res.failed));
  await lib.movePaths(res.moved);
  assert.deepEqual(await tree(m), [
    'Club Atacama - Ruido blanco/a.flac',
    'Ensamble Norte - Cartografía/CD1/01.flac',
    'Ensamble Norte - Cartografía/CD2/01.flac',
    'Lumbre - Distancias/b.flac',
    'Tomás Ibar - Sal y cobre/Track01.mp3',
    'Vera Molina & Club Atacama - Éxitos 2020/1.flac',
    'Vera Molina & Club Atacama - Éxitos 2020/2.flac',
    'Vera Molina - Hora azul (2021)/1 - Primer aviso.flac',
    'descargas/Los Faros del Sur - Costa interior/01 track.flac',
    'descargas/Los Faros del Sur - Costa interior/02 track.flac',
    'descargas/Los Faros del Sur - Costa interior/Scans/back.jpg',
    'descargas/Los Faros del Sur - Costa interior/cover.jpg',
    'los faros del sur - mas alla/01.flac'
  ]);
  // La biblioteca sigue válida: un nuevo escaneo no relee nada.
  assert.equal((await lib.scan([m])).changed, 0);
  // Volver a planificar no propone nada.
  assert.equal(planFolders(lib.snapshot(), rootOf, { exists: fss.existsSync }).moves.length, 0);

  // Renombrar archivos (opcional).
  const withFiles = planFolders(lib.snapshot(), rootOf, { renameFiles: true, exists: fss.existsSync }).moves;
  assert.ok(withFiles.every((x) => x.kind === 'track'));
  assert.ok(withFiles.some((x) => path.basename(x.to) === '01 Tema 1.flac'));

  // Deshacer deja todo como estaba.
  const hist = await org.history();
  const u = await org.undo(hist[0].id);
  assert.equal(u.failed.length, 0, JSON.stringify(u.failed));
  assert.deepEqual(await tree(m), before);
});
