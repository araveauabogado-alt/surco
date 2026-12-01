import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import MiniApp from './mini/MiniApp.jsx';
import TrayApp from './mini/TrayApp.jsx';
import { applyTheme } from './theme.js';
import './styles.css';

async function start() {
  // Fuera de Electron (vite en el navegador) se usa una biblioteca de ejemplo.
  const api = window.surco || (await import('./mock.js')).createMockApi();
  const boot = await api.init();
  applyTheme(boot.settings.theme, boot.accent);
  const route = location.hash.replace('#', '');
  const Root = route === 'mini' ? MiniApp : route === 'tray' ? TrayApp : App;
  createRoot(document.getElementById('root')).render(<Root api={api} boot={boot} />);
}

start();
