import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import MiniApp from './mini/MiniApp.jsx';
import TrayApp from './mini/TrayApp.jsx';
import { applyTheme } from './theme.js';
import '@fontsource/biz-udpgothic/400.css';
import '@fontsource/biz-udpgothic/700.css';
import './styles.css';

async function start() {
  // Fuera de Electron (vite en el navegador) se usa una biblioteca de ejemplo.
  const api = window.surco || (await import('./mock.js')).createMockApi();
  // Errores de la interfaz al registro de Surco.
  if (api.log) {
    window.addEventListener('error', (e) => api.log('error', `${e.message} @ ${e.filename}:${e.lineno}`));
    window.addEventListener('unhandledrejection', (e) => api.log('error', `Promesa: ${e.reason?.stack || e.reason}`));
  }
  const t0 = performance.now();
  const boot = await api.init();
  const tInit = performance.now() - t0;
  applyTheme(boot.settings.theme, boot.accent, boot.settings.accentMode, boot.settings.accentHex);
  const route = location.hash.replace('#', '');
  const Root = route === 'mini' ? MiniApp : route === 'tray' ? TrayApp : App;
  createRoot(document.getElementById('root')).render(<Root api={api} boot={boot} />);
  // Tiempo de arranque al registro (aparece en «Copiar informe»).
  if (!route && api.log) requestAnimationFrame(() => setTimeout(() => api.log('info', `Arranque: página ${Math.round(t0)} ms · datos ${Math.round(tInit)} ms · pantalla ${Math.round(performance.now())} ms (${boot.tracks.length} pistas)`), 0));
}

start();
