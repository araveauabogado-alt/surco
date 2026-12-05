import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audioArgs, isLegacyChoice, regFile } from '../electron/defaults.js';
import { isAudio } from '../electron/reader.js';

test('registro de Windows: registrar y quitar', () => {
  const exe = 'C:\\Users\\anton\\AppData\\Local\\Programs\\Surco\\Surco.exe';
  const add = regFile(exe);
  assert.ok(add.startsWith('Windows Registry Editor Version 5.00'));
  assert.ok(add.includes('[HKEY_CURRENT_USER\\Software\\Classes\\Surco.Audio\\shell\\open\\command]'));
  assert.ok(add.includes('@="\\"C:\\\\Users\\\\anton\\\\AppData\\\\Local\\\\Programs\\\\Surco\\\\Surco.exe\\" \\"%1\\""'));
  // Cada formato con su ProgID, su ícono de color y su nombre de tipo.
  assert.ok(add.includes('[HKEY_CURRENT_USER\\Software\\Classes\\.flac\\OpenWithProgids]\r\n"Surco.Audio"=-\r\n"Surco.Audio.flac"=""'));
  assert.ok(add.includes('[HKEY_CURRENT_USER\\Software\\Classes\\Surco.Audio.flac]\r\n@="Audio FLAC (Surco)"'));
  assert.ok(add.includes('[HKEY_CURRENT_USER\\Software\\Classes\\Surco.Audio.mp3\\DefaultIcon]\r\n@="C:\\\\Users\\\\anton\\\\AppData\\\\Local\\\\Programs\\\\Surco\\\\resources\\\\fileicons\\\\mp3.ico"'));
  assert.ok(add.includes('Surco.Audio.aif\\DefaultIcon]\r\n@="C:\\\\Users\\\\anton\\\\AppData\\\\Local\\\\Programs\\\\Surco\\\\resources\\\\fileicons\\\\aiff.ico"'));
  assert.ok(add.includes('".opus"="Surco.Audio.opus"'));
  // El ProgID antiguo se conserva (la elección ya hecha en Windows sigue funcionando).
  assert.ok(add.includes('[HKEY_CURRENT_USER\\Software\\Classes\\Surco.Audio]\r\n@="Archivo de audio (Surco)"'));
  assert.ok(add.includes('"Surco"="Software\\\\Surco\\\\Capabilities"'));
  const rm = regFile(exe, { remove: true });
  assert.ok(rm.includes('[-HKEY_CURRENT_USER\\Software\\Classes\\Surco.Audio]'));
  assert.ok(rm.includes('"Surco.Audio"=-'));
  assert.ok(rm.includes('[-HKEY_CURRENT_USER\\Software\\Classes\\Surco.Audio.mp3]'));
  assert.ok(rm.includes('"Surco.Audio.wv"=-'));
  assert.ok(!rm.includes('DefaultIcon'));
  assert.ok(rm.includes('"Surco"=-'));
  assert.ok(!rm.includes('shell\\open\\command'));
});

test('íconos de archivo: uno por formato soportado', async () => {
  const fs = await import('node:fs');
  const { AUDIO_EXT } = await import('../electron/reader.js');
  const { iconFor } = await import('../electron/defaults.js');
  for (const e of AUDIO_EXT) {
    const f = new URL(`../build/fileicons/${iconFor(e)}`, import.meta.url);
    assert.ok(fs.existsSync(f), `falta el ícono de ${e}`);
    const b = fs.readFileSync(f);
    assert.equal(b.readUInt16LE(2), 1, `${e}: no es .ico`);
    assert.ok(b.readUInt16LE(4) >= 8, `${e}: faltan tamaños`);
  }
});

test('elección antigua de Windows (sin ícono de formato)', () => {
  assert.ok(isLegacyChoice('\r\nHKEY_CURRENT_USER\\...\\UserChoice\r\n    ProgId    REG_SZ    Surco.Audio\r\n'));
  assert.ok(!isLegacyChoice('    ProgId    REG_SZ    Surco.Audio.mp3\r\n'));
  assert.ok(!isLegacyChoice('    ProgId    REG_SZ    AppX4hxtad77fbk3jkkeerkrm0ze94wjf3s9\r\n'));
});

test('argumentos: solo rutas de audio absolutas', () => {
  const argv = ['--allow-file-access', 'C:\\Música\\米津玄師\\01 馬と鹿.flac', 'C:\\x\\notas.txt', 'relativo.mp3', '/tmp/a.mp3'];
  assert.ok(audioArgs(argv, isAudio).includes('/tmp/a.mp3'));
  assert.ok(!audioArgs(argv, isAudio).includes('relativo.mp3'));
  assert.ok(!audioArgs(argv, isAudio).some((a) => a.endsWith('.txt')));
});
