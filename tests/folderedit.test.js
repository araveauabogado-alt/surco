import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commonFolder, dirOf, folderList, inFolder } from '../src/util.js';

const mk = (p) => ({ id: p, path: p });

test('carpetas: lista con subcarpetas y conteos, relativa a la carpeta vigilada', () => {
  const tracks = [
    'C:\\Música\\Faros\\Costa\\01.flac',
    'C:\\Música\\Faros\\Costa\\02.flac',
    'C:\\Música\\Faros\\Costa\\CD2\\01.flac',
    'C:\\Música\\Faros\\Otro\\01.flac',
    'C:\\Música\\suelto.mp3'
  ].map(mk);
  const list = folderList(tracks, ['C:\\Música\\']);
  assert.deepEqual(list.map((f) => [f.label, f.count, f.direct]), [
    ['Música', 5, 1],
    ['Música\\Faros', 4, 0],
    ['Música\\Faros\\Costa', 3, 2],
    ['Música\\Faros\\Costa\\CD2', 1, 1],
    ['Música\\Faros\\Otro', 1, 1]
  ]);
});

test('carpetas: pertenencia sin confundir nombres con el mismo prefijo', () => {
  assert.equal(inFolder(mk('/m/Costa/01.flac'), '/m/Costa'), true);
  assert.equal(inFolder(mk('/m/Costa/CD1/01.flac'), '/m/Costa'), true);
  assert.equal(inFolder(mk('/m/Costa interior/01.flac'), '/m/Costa'), false);
  assert.equal(inFolder(mk('/m/01.flac'), '/m/Costa'), false);
  assert.equal(dirOf('/m/Costa/01.flac'), '/m/Costa');
});

test('carpetas: carpeta común de un álbum repartido en discos', () => {
  assert.equal(commonFolder(['/m/A/CD1/1.flac', '/m/A/CD2/1.flac'].map(mk)), '/m/A');
  assert.equal(commonFolder(['/m/A/1.flac', '/m/A/2.flac'].map(mk)), '/m/A');
  assert.equal(commonFolder(['/m/A/1.flac', '/m/AB/2.flac'].map(mk)), '/m');
});
