// Surco como programa para abrir audio en Windows (solo para el usuario actual, HKCU).
// Windows 10/11 no deja que una app se ponga predeterminada sola: Surco se registra
// (ProgID, «Abrir con», Capabilities, RegisteredApplications) y el usuario la elige en
// Configuración → Aplicaciones predeterminadas, que se abre en la página de Surco.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { AUDIO_EXT } from './reader.js';

export const PROGID = 'Surco.Audio';
const CAPS = 'Software\\Surco\\Capabilities';
const EXTS = [...AUDIO_EXT].sort();

const q = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

// Contenido del .reg para registrar (o quitar, con remove=true).
export function regFile(exe, { remove = false } = {}) {
  const C = 'HKEY_CURRENT_USER\\Software\\Classes';
  const L = ['Windows Registry Editor Version 5.00', ''];
  const key = (k) => L.push(`[${remove ? '-' : ''}${k}]`);
  const val = (name, v) => !remove && L.push(`${name === '@' ? '@' : q(name)}=${q(v)}`);
  const open = `"${exe}" "%1"`;
  key(`${C}\\${PROGID}`);
  val('@', 'Archivo de audio (Surco)');
  if (!remove) {
    L.push(`[${C}\\${PROGID}\\DefaultIcon]`, `@=${q(`${exe},0`)}`);
    L.push(`[${C}\\${PROGID}\\shell\\open\\command]`, `@=${q(open)}`);
  }
  L.push('');
  key(`${C}\\Applications\\Surco.exe`);
  if (!remove) {
    L.push(`"FriendlyAppName"=${q('Surco')}`);
    L.push(`[${C}\\Applications\\Surco.exe\\shell\\open\\command]`, `@=${q(open)}`);
    L.push(`[${C}\\Applications\\Surco.exe\\SupportedTypes]`, ...EXTS.map((e) => `${q(e)}=""`));
  }
  L.push('');
  for (const e of EXTS) {
    L.push(`[${C}\\${e}\\OpenWithProgids]`, remove ? `${q(PROGID)}=-` : `${q(PROGID)}=""`);
  }
  L.push('');
  key(`HKEY_CURRENT_USER\\Software\\Surco`);
  if (!remove) {
    L.push(`[HKEY_CURRENT_USER\\${CAPS}]`, `"ApplicationName"=${q('Surco')}`, `"ApplicationDescription"=${q('Reproductor y organizador de música')}`, `"ApplicationIcon"=${q(`${exe},0`)}`);
    L.push(`[HKEY_CURRENT_USER\\${CAPS}\\FileAssociations]`, ...EXTS.map((e) => `${q(e)}=${q(PROGID)}`));
  }
  L.push('', '[HKEY_CURRENT_USER\\Software\\RegisteredApplications]', remove ? `"Surco"=-` : `"Surco"=${q(CAPS)}`, '');
  return L.join('\r\n');
}

const run = (cmd, args) =>
  new Promise((resolve) => execFile(cmd, args, { windowsHide: true }, (err, stdout) => resolve({ ok: !err, out: String(stdout || ''), err })));

// reg import necesita UTF-16 LE con BOM para rutas con caracteres no ASCII.
async function importReg(text) {
  const f = path.join(os.tmpdir(), `surco-${process.pid}-${Date.now()}.reg`);
  await fs.writeFile(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
  try {
    const r = await run('reg.exe', ['import', f]);
    if (!r.ok) throw new Error('Windows no aceptó el registro (reg import).');
  } finally {
    fs.rm(f, { force: true }).catch(() => {});
  }
}

export const register = (exe) => importReg(regFile(exe));
export const unregister = (exe) => importReg(regFile(exe, { remove: true }));

// Cuántas extensiones abre Surco hoy (lo que eligió el usuario en Windows).
export async function status() {
  if (process.platform !== 'win32') return { supported: false, registered: false, exts: [], total: EXTS.length };
  const reg = await run('reg.exe', ['query', `HKCU\\${CAPS}`]);
  const exts = [];
  await Promise.all(
    EXTS.map(async (e) => {
      const r = await run('reg.exe', ['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${e}\\UserChoice`, '/v', 'ProgId']);
      if (r.ok && /Surco/i.test(r.out)) exts.push(e);
    })
  );
  return { supported: true, registered: reg.ok, exts: exts.sort(), total: EXTS.length };
}

// Rutas de audio que llegan en la línea de comandos (al abrir desde el Explorador).
export function audioArgs(argv, isAudio) {
  return argv.filter((a) => a && !a.startsWith('-') && isAudio(a) && path.isAbsolute(a));
}
