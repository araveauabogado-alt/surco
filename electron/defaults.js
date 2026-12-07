// Surco como programa para abrir audio en Windows (solo para el usuario actual, HKCU).
// Windows 10/11 no deja que una app se ponga predeterminada sola: Surco se registra
// (ProgID, «Abrir con», Capabilities, RegisteredApplications) y el usuario la elige en
// Configuración → Aplicaciones predeterminadas, que se abre en la página de Surco.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { AUDIO_EXT } from './reader.js';

// ProgID antiguo (un solo ícono para todo el audio). Se conserva para que la elección
// que el usuario ya hizo en Windows siga funcionando, pero ya no se ofrece en «Abrir con».
export const PROGID = 'Surco.Audio';
const CAPS = 'Software\\Surco\\Capabilities';
const EXTS = [...AUDIO_EXT].sort();

// Cada formato tiene su ProgID, con su ícono de color y su nombre en la columna «Tipo».
// Los íconos los genera scripts/fileicons/generar.py en build/fileicons (.aif usa el de .aiff).
const ICON_ALIAS = { aif: 'aiff' };
const LABEL = { aif: 'AIFF' };
export const progIdFor = (ext) => `${PROGID}.${ext.replace(/^\./, '')}`;
export const iconFor = (ext) => {
  const e = ext.replace(/^\./, '');
  return `${ICON_ALIAS[e] || e}.ico`;
};
const typeName = (ext) => {
  const e = ext.replace(/^\./, '');
  return `Audio ${LABEL[e] || e.toUpperCase()} (Surco)`;
};
// Carpeta de íconos del programa instalado: <Surco>\resources\fileicons.
export const defaultIconDir = (exe) => path.win32.join(path.win32.dirname(exe), 'resources', 'fileicons');

const LIST_EXTS = ['.m3u', '.m3u8'];
export const MENU = [
  ['Surco.Play', 'Reproducir en Surco', '--play'],
  ['Surco.Enqueue', 'Agregar a la cola de Surco', '--enqueue']
];

const q = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

// Contenido del .reg para registrar (o quitar, con remove=true).
export function regFile(exe, { remove = false, iconDir = defaultIconDir(exe) } = {}) {
  const C = 'HKEY_CURRENT_USER\\Software\\Classes';
  const L = ['Windows Registry Editor Version 5.00', ''];
  const key = (k) => L.push(`[${remove ? '-' : ''}${k}]`);
  const val = (name, v) => !remove && L.push(`${name === '@' ? '@' : q(name)}=${q(v)}`);
  const open = `"${exe}" "%1"`;
  const progId = (id, name, icon) => {
    key(`${C}\\${id}`);
    val('@', name);
    if (!remove) {
      L.push(`[${C}\\${id}\\DefaultIcon]`, `@=${q(icon)}`);
      L.push(`[${C}\\${id}\\shell\\open\\command]`, `@=${q(open)}`);
    }
    L.push('');
  };
  progId(PROGID, 'Archivo de audio (Surco)', `${exe},0`);
  for (const e of EXTS) progId(progIdFor(e), typeName(e), path.win32.join(iconDir, iconFor(e)));
  key(`${C}\\Applications\\Surco.exe`);
  if (!remove) {
    L.push(`"FriendlyAppName"=${q('Surco')}`);
    L.push(`[${C}\\Applications\\Surco.exe\\shell\\open\\command]`, `@=${q(open)}`);
    L.push(`[${C}\\Applications\\Surco.exe\\SupportedTypes]`, ...EXTS.map((e) => `${q(e)}=""`));
  }
  L.push('');
  // Menú del botón derecho: en cada formato de audio, en las listas y en las carpetas,
  // aunque Surco no sea el programa predeterminado. Varios elementos a la vez: Windows
  // abre una instancia por elemento y Surco los junta (MultiSelectModel=Player, sin límite de 15).
  for (const base of [...[...EXTS, ...LIST_EXTS].map((e) => `${C}\\SystemFileAssociations\\${e}`), `${C}\\Directory`]) {
    for (const [id, label, flag] of MENU) {
      key(`${base}\\shell\\${id}`);
      if (!remove) {
        val('@', label);
        val('Icon', `${exe},0`);
        val('MultiSelectModel', 'Player');
        L.push(`[${base}\\shell\\${id}\\command]`, `@=${q(`"${exe}" ${flag} "%1"`)}`);
      }
    }
  }
  L.push('');
  for (const e of EXTS) {
    // El ProgID antiguo sale de «Abrir con» (si no, Surco aparecería dos veces).
    L.push(`[${C}\\${e}\\OpenWithProgids]`, `${q(PROGID)}=-`, remove ? `${q(progIdFor(e))}=-` : `${q(progIdFor(e))}=""`);
  }
  L.push('');
  key(`HKEY_CURRENT_USER\\Software\\Surco`);
  if (!remove) {
    L.push(`[HKEY_CURRENT_USER\\${CAPS}]`, `"ApplicationName"=${q('Surco')}`, `"ApplicationDescription"=${q('Reproductor de música')}`, `"ApplicationIcon"=${q(`${exe},0`)}`);
    L.push(`[HKEY_CURRENT_USER\\${CAPS}\\FileAssociations]`, ...EXTS.map((e) => `${q(e)}=${q(progIdFor(e))}`));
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

// Pide al Explorador que vuelva a leer los íconos (si falla, se ven al reiniciar sesión).
const refreshIcons = () => run('ie4uinit.exe', ['-show']);

export async function register(exe) {
  await importReg(regFile(exe));
  refreshIcons();
}
export async function unregister(exe) {
  await importReg(regFile(exe, { remove: true }));
  refreshIcons();
}

// Cuántas extensiones abre Surco hoy (lo que eligió el usuario en Windows).
export async function status() {
  if (process.platform !== 'win32') return { supported: false, registered: false, exts: [], total: EXTS.length };
  const reg = await run('reg.exe', ['query', `HKCU\\${CAPS}`]);
  const exts = [];
  const legacy = []; // elegidos con el ProgID antiguo: se abren con Surco, pero sin el ícono de color
  await Promise.all(
    EXTS.map(async (e) => {
      const r = await run('reg.exe', ['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${e}\\UserChoice`, '/v', 'ProgId']);
      if (!r.ok || !/Surco/i.test(r.out)) return;
      exts.push(e);
      if (isLegacyChoice(r.out)) legacy.push(e);
    })
  );
  return { supported: true, registered: reg.ok, exts: exts.sort(), legacy: legacy.sort(), total: EXTS.length };
}

// Salida de «reg query … /v ProgId»: ¿es el ProgID antiguo (sin formato)?
export const isLegacyChoice = (out) => /ProgId\s+REG_SZ\s+Surco\.Audio\s*$/im.test(String(out));

// Rutas de audio que llegan en la línea de comandos (al abrir desde el Explorador).
export function audioArgs(argv, isAudio) {
  return argv.filter((a) => a && !a.startsWith('-') && isAudio(a) && path.isAbsolute(a));
}
