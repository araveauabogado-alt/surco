import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audioArgs, regFile } from '../electron/defaults.js';
import { isAudio } from '../electron/reader.js';

test('registro de Windows: registrar y quitar', () => {
  const exe = 'C:\\Users\\anton\\AppData\\Local\\Programs\\Surco\\Surco.exe';
  const add = regFile(exe);
  assert.ok(add.startsWith('Windows Registry Editor Version 5.00'));
  assert.ok(add.includes('[HKEY_CURRENT_USER\\Software\\Classes\\Surco.Audio\\shell\\open\\command]'));
  assert.ok(add.includes('@="\\"C:\\\\Users\\\\anton\\\\AppData\\\\Local\\\\Programs\\\\Surco\\\\Surco.exe\\" \\"%1\\""'));
  assert.ok(add.includes('[HKEY_CURRENT_USER\\Software\\Classes\\.flac\\OpenWithProgids]\r\n"Surco.Audio"=""'));
  assert.ok(add.includes('"Surco"="Software\\\\Surco\\\\Capabilities"'));
  const rm = regFile(exe, { remove: true });
  assert.ok(rm.includes('[-HKEY_CURRENT_USER\\Software\\Classes\\Surco.Audio]'));
  assert.ok(rm.includes('"Surco.Audio"=-'));
  assert.ok(rm.includes('"Surco"=-'));
  assert.ok(!rm.includes('shell\\open\\command'));
});

test('argumentos: solo rutas de audio absolutas', () => {
  const argv = ['--allow-file-access', 'C:\\Música\\米津玄師\\01 馬と鹿.flac', 'C:\\x\\notas.txt', 'relativo.mp3', '/tmp/a.mp3'];
  assert.ok(audioArgs(argv, isAudio).includes('/tmp/a.mp3'));
  assert.ok(!audioArgs(argv, isAudio).includes('relativo.mp3'));
  assert.ok(!audioArgs(argv, isAudio).some((a) => a.endsWith('.txt')));
});
