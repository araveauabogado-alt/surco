// Texto en japonés: normalización, Organizar, artistas, duplicados, autocompletar y orden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fold, NON_WORD } from '../electron/textkey.js';
import { folderMatches, planFolders } from '../electron/organize.js';
import { byTags } from '../electron/duplicates.js';
import { norm as mbNorm } from '../electron/autofill.js';
import { splitArtists, joinArtists } from '../electron/reader.js';
import { artistKey, compareText, matches, groupAlbums } from '../src/util.js';

test('fold conserva kanji y kana, unifica anchos y no rompe el dakuten', () => {
  assert.equal(fold('米津玄師'), '米津玄師');
  assert.equal(fold('ＢＡＤモード'), 'badモード');
  assert.equal(fold('ｶﾞｲｺﾂ'), 'ガイコツ'); // medio ancho con dakuten → ancho completo compuesto
  assert.equal(fold('がぎぐげご ぱぴぷぺぽ'), 'がぎぐげご ぱぴぷぺぽ');
  assert.equal(fold('Canción Ñandú'), 'cancion nandu');
  assert.equal('ザ・ブルーハーツ'.normalize('NFC'), fold('ザ・ブルーハーツ'));
  assert.equal(fold('宇多田ヒカル　（Live）').replace(NON_WORD, ' ').trim(), '宇多田ヒカル live');
});

test('Organizar: las carpetas en japonés que ya cumplen no se renombran', () => {
  const t = { artist: '米津玄師', albumArtist: '米津玄師', album: 'STRAY SHEEP' };
  assert.equal(folderMatches('米津玄師 - STRAY SHEEP', t), true);
  assert.equal(folderMatches('米津玄師 - STRAY SHEEP (2020)', t), true);
  assert.equal(folderMatches('米津玄師 - ＳＴＲＡＹ　ＳＨＥＥＰ', t), true);
  const t2 = { artist: '藤井 風', albumArtist: '藤井 風', album: 'HELP EVER HURT NEVER' };
  assert.equal(folderMatches('藤井風 - HELP EVER HURT NEVER', t2), true);
  // Un álbum distinto no cumple (antes la clave quedaba vacía y todo "coincidía").
  assert.equal(folderMatches('米津玄師 - 馬と鹿', t), false);
  assert.equal(folderMatches('宇多田ヒカル - 初恋', { artist: '宇多田ヒカル', album: 'BADモード' }), false);
});

test('Organizar: dos álbumes japoneses en una carpeta no se confunden', () => {
  const root = 'D:\\Música';
  const a = { id: '1', path: 'D:/Música/mezcla/01.flac', artist: '米津玄師', albumArtist: '米津玄師', album: '馬と鹿', title: '馬と鹿', trackNo: 1 };
  const b = { id: '2', path: 'D:/Música/mezcla/02.flac', artist: '米津玄師', albumArtist: '米津玄師', album: 'Lemon', title: 'Lemon', trackNo: 1 };
  const { moves } = planFolders([a, b], () => root);
  // La carpeta mezcla dos álbumes: no se renombra entera, cada álbum va a su carpeta.
  assert.ok(!moves.some((m) => m.kind === 'dir'), 'no debe renombrar la carpeta mezclada');
  const dests = new Set(moves.map((m) => m.to.split(/[\\/]/).at(-2)));
  assert.deepEqual([...dests].sort(), ['米津玄師 - Lemon', '米津玄師 - 馬と鹿'].sort());
});

test('Artista: artistas japoneses distintos no comparten clave', () => {
  assert.notEqual(artistKey('米津玄師'), artistKey('宇多田ヒカル'));
  assert.notEqual(artistKey('米津玄師'), '');
  assert.equal(artistKey('ＹＯＡＳＯＢＩ'), artistKey('YOASOBI'));
  assert.equal(artistKey('Los Faros del Sur'), artistKey('FAROS DEL SUR.'));
});

test('Duplicados por etiquetas con títulos en japonés', () => {
  const mk = (id, title, artist) => ({ id, title, artist, duration: 200, size: 1000 + Number(id) });
  const groups = byTags([mk('1', '馬と鹿', '米津玄師'), mk('2', '馬と鹿', '米津玄師'), mk('3', 'Lemon', '米津玄師'), mk('4', '初恋', '宇多田ヒカル'), mk('5', '初恋', '米津玄師')]);
  const flat = groups.map((g) => [...g].sort().join(','));
  assert.ok(flat.includes('1,2'), `debe agrupar 1 y 2: ${JSON.stringify(flat)}`);
  assert.ok(!flat.some((g) => g.includes('4') && g.includes('5')), 'mismo título, distinto artista: no son duplicados');
});

test('Autocompletar: la clave de búsqueda conserva el japonés', () => {
  assert.equal(mbNorm('BADモード'), 'badモード');
  assert.equal(mbNorm('米津玄師 - 馬と鹿'), '米津玄師 馬と鹿');
  assert.notEqual(mbNorm('初恋'), mbNorm('Lemon'));
});

test('Artistas múltiples en japonés', () => {
  assert.deepEqual(splitArtists('米津玄師；宇多田ヒカル'), ['米津玄師', '宇多田ヒカル']);
  assert.deepEqual(splitArtists('米津玄師 ／ 菅田将暉'), ['米津玄師', '菅田将暉']);
  assert.deepEqual(splitArtists('ザ・ブルーハーツ'), ['ザ・ブルーハーツ']);
  assert.deepEqual(splitArtists('YOASOBI×Ado'), ['YOASOBI×Ado']);
  assert.deepEqual(splitArtists('AC/DC'), ['AC/DC']);
  assert.equal(joinArtists(splitArtists('米津玄師；宇多田ヒカル；Ado')), '米津玄師, 宇多田ヒカル & Ado');
});

test('Orden alfabético con japonés y etiquetas de orden', () => {
  const names = ['わ', 'あ', 'か', 'Zeta', 'alfa', 'Ñu', 'Nube', 'ア'];
  const sorted = [...names].sort(compareText);
  assert.ok(sorted.indexOf('alfa') < sorted.indexOf('あ'), 'latín antes que kana');
  assert.ok(sorted.indexOf('あ') < sorted.indexOf('か') && sorted.indexOf('か') < sorted.indexOf('わ'), 'gojūon');
  assert.ok(sorted.indexOf('Nube') < sorted.indexOf('Ñu') && sorted.indexOf('Ñu') < sorted.indexOf('Zeta'));
  assert.equal(compareText('ＡＢＣ', 'abc'), 0);
  assert.ok(compareText('Disco 2', 'Disco 10') < 0);
  const albums = groupAlbums([
    { id: '1', path: 'a', album: '初恋', albumArtist: '宇多田ヒカル', albumSort: 'はつこい', albumArtistSort: 'うただひかる', trackNo: 1, format: 'FLAC' },
    { id: '2', path: 'b', album: 'STRAY SHEEP', albumArtist: '米津玄師', albumArtistSort: 'よねづけんし', trackNo: 1, format: 'FLAC' }
  ]);
  const byArtist = [...albums].sort((a, b) => compareText(a.sortArtist || a.artist, b.sortArtist || b.artist));
  assert.deepEqual(byArtist.map((a) => a.artist), ['宇多田ヒカル', '米津玄師']); // う antes que よ
});

test('Búsqueda: ancho completo y sin tildes', () => {
  const t = { title: '馬と鹿', artist: '米津玄師', albumArtist: '', album: 'ＳＴＲＡＹ ＳＨＥＥＰ', genre: 'J-Pop', path: 'D:/Música/x.flac' };
  assert.ok(matches(t, 'stray'));
  assert.ok(matches(t, '米津'));
  assert.ok(matches(t, 'musica'));
  assert.ok(!matches(t, '宇多田'));
});

test('Lectura real: ruta en japonés, etiquetas de orden y artistas con «；»', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const { readTrack } = await import('../electron/reader.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surco-ja-'));
  const file = path.join(dir, '米津玄師 - 馬と鹿', '01 馬と鹿.flac');
  await fs.mkdir(path.dirname(file), { recursive: true });
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'flac',
    '-metadata', 'title=馬と鹿', '-metadata', 'artist=米津玄師；菅田将暉', '-metadata', 'album=馬と鹿',
    '-metadata', 'ALBUMSORT=うまとしか', '-metadata', 'ARTISTSORT=よねづけんし', file]);
  const t = await readTrack(file, await fs.stat(file), null, { covers: {}, coverRev: {}, coverDir: dir });
  assert.equal(t.album, '馬と鹿');
  assert.equal(t.artist, '米津玄師 & 菅田将暉');
  assert.equal(t.albumSort, 'うまとしか');
  assert.equal(t.artistSort, 'よねづけんし');
});
