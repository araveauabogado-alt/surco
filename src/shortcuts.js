// Atajos de teclado de la ventana principal. La lista también alimenta la ayuda (F1).
export const SHORTCUTS = [
  ['Reproducción', [
    ['Espacio', 'Reproducir / pausar'],
    ['Ctrl + →', 'Pista siguiente'],
    ['Ctrl + ←', 'Pista anterior'],
    ['Shift + →', 'Adelantar 10 s'],
    ['Shift + ←', 'Retroceder 10 s'],
    ['Ctrl + ↑', 'Subir volumen'],
    ['Ctrl + ↓', 'Bajar volumen'],
    ['Ctrl + Shift + M', 'Silenciar / quitar silencio'],
    ['Ctrl + S', 'Aleatorio sí / no'],
    ['Ctrl + R', 'Repetir: no → todo → una'],
    ['Ctrl + Alt + M', 'Abrir o cerrar el mini (en todo Windows)'],
    ['Ctrl + Alt + T', 'Mini siempre encima (en todo Windows)']
  ]],
  ['Navegación', [
    ['Ctrl + F', 'Buscar'],
    ['Ctrl + 1', 'Álbumes'],
    ['Ctrl + 2', 'Artistas'],
    ['Ctrl + 3', 'Listas'],
    ['Ctrl + 4', 'Edición masiva'],
    ['Ctrl + ,', 'Ajustes'],
    ['Alt + ←', 'Volver'],
    ['Ctrl + Z', 'Deshacer el último cambio de etiquetas'],
    ['F1', 'Esta ayuda']
  ]],
  ['Cola y listas', [
    ['Enter', 'Reproducir la pista elegida'],
    ['Supr', 'Quitarla'],
    ['Alt + ↑ / ↓', 'Moverla arriba o abajo']
  ]]
];

const VIEWS = { Digit1: 'albums', Digit2: 'artists', Digit3: 'playlists', Digit4: 'tracks' };

// Devuelve la acción para un evento de teclado, o null. `typing` = el foco está en un campo.
export function actionFor(e, typing) {
  const ctrl = e.ctrlKey || e.metaKey;
  if (e.key === 'F1') return { type: 'help' };
  if (ctrl && !e.altKey && e.code === 'KeyF') return { type: 'search' };
  if (typing) return null;
  if (ctrl && !e.altKey && !e.shiftKey && e.code === 'KeyZ') return { type: 'undo' };
  if (e.code === 'Space' && !ctrl && !e.altKey) return { type: 'toggle' };
  if (ctrl && !e.altKey && !e.shiftKey) {
    if (e.key === 'ArrowRight') return { type: 'step', dir: 1 };
    if (e.key === 'ArrowLeft') return { type: 'step', dir: -1 };
    if (e.key === 'ArrowUp') return { type: 'volume', delta: 0.05 };
    if (e.key === 'ArrowDown') return { type: 'volume', delta: -0.05 };
    if (e.code === 'KeyS') return { type: 'shuffle' };
    if (e.code === 'KeyR') return { type: 'repeat' };
    if (e.key === ',') return { type: 'view', view: 'settings' };
    if (VIEWS[e.code]) return { type: 'view', view: VIEWS[e.code] };
  }
  if (ctrl && e.shiftKey && !e.altKey && e.code === 'KeyM') return { type: 'mute' };
  if (e.shiftKey && !ctrl && !e.altKey) {
    if (e.key === 'ArrowRight') return { type: 'seek', delta: 10 };
    if (e.key === 'ArrowLeft') return { type: 'seek', delta: -10 };
  }
  if (e.altKey && !ctrl && e.key === 'ArrowLeft') return { type: 'back' };
  return null;
}
