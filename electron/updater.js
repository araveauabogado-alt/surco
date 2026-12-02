// Actualización automática desde GitHub Releases (repo público araveauabogado-alt/surco).
// Cada push a main compila en GitHub Actions y publica el instalador de esa versión.
// Surco revisa al abrir y cada 6 horas, descarga en segundo plano y lo instala al cerrar
// (o al tiro con «Reiniciar ahora»). La instalación es por usuario, en la misma carpeta
// de siempre (%LOCALAPPDATA%\Programs\Surco); los datos de %APPDATA%\Surco no se tocan.
import { createRequire } from 'node:module';

const EVERY = 6 * 60 * 60 * 1000;

export function startUpdater({ app, log, send, enabled }) {
  const state = { status: 'idle', version: null, progress: 0, error: null, checkedAt: null };
  const push = (patch) => {
    Object.assign(state, patch);
    send('update:state', { ...state });
  };
  if (!app.isPackaged) {
    push({ status: 'dev' });
    return { state, check: async () => state, install: () => {}, setEnabled: () => {} };
  }
  const { autoUpdater } = createRequire(import.meta.url)('electron-updater');
  autoUpdater.logger = { info: (m) => log.info('[actualización]', m), warn: (m) => log.warn('[actualización]', m), error: (m) => log.error('[actualización]', m), debug: () => {} };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => push({ status: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => push({ status: 'current', checkedAt: Date.now() }));
  autoUpdater.on('update-available', (i) => push({ status: 'downloading', version: i.version, progress: 0, checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => push({ status: 'downloading', progress: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (i) => push({ status: 'ready', version: i.version, progress: 100 }));
  autoUpdater.on('error', (e) => push({ status: 'error', error: friendly(e) }));

  let on = enabled;
  const check = async () => {
    try {
      await autoUpdater.checkForUpdates();
    } catch (e) {
      push({ status: 'error', error: friendly(e) });
    }
    return { ...state };
  };
  setTimeout(() => on && check(), 15000);
  setInterval(() => on && state.status !== 'ready' && check(), EVERY);
  return {
    state,
    check,
    install: () => state.status === 'ready' && autoUpdater.quitAndInstall(true, true),
    setEnabled: (v) => {
      on = v;
      autoUpdater.autoInstallOnAppQuit = v;
    }
  };
}

function friendly(e) {
  const m = String(e?.message || e);
  if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|net::/i.test(m)) return 'Sin conexión con GitHub. Se vuelve a intentar más tarde.';
  if (/404|No published versions/i.test(m)) return 'Todavía no hay versiones publicadas.';
  return m.split('\n')[0].slice(0, 200);
}
