import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampToArea, miniCloseAction, placePatch, savedPlace } from '../electron/miniplace.js';

test('mini: una ubicación por vista, con respaldo de la versión anterior', () => {
  assert.equal(savedPlace({}, 'card'), null);
  assert.deepEqual(savedPlace({ miniBounds: { x: 10, y: 20 } }, 'bar'), { x: 10, y: 20 });
  let d = { miniBounds: { x: 10, y: 20 } };
  d = { ...d, ...placePatch(d, 'card', { x: 1500, y: 300 }) };
  d = { ...d, ...placePatch(d, 'bar', { x: 40, y: 900 }) };
  assert.deepEqual(savedPlace(d, 'card'), { x: 1500, y: 300 });
  assert.deepEqual(savedPlace(d, 'bar'), { x: 40, y: 900 });
  assert.deepEqual(savedPlace({ miniPlaces: { card: { x: 'a' } }, miniBounds: { x: 5, y: 6 } }, 'card'), { x: 5, y: 6 });
});

test('mini: se queda donde estaba salvo que se salga de la pantalla', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(clampToArea({ x: 1500, y: 300, width: 320, height: 566 }, area), { x: 1500, y: 300, width: 320, height: 566 });
  assert.deepEqual(clampToArea({ x: 1800, y: 900, width: 320, height: 566 }, area), { x: 1600, y: 474, width: 320, height: 566 });
  // segundo monitor a la izquierda
  assert.deepEqual(clampToArea({ x: -1500, y: 100, width: 470, height: 76 }, { x: -1920, y: 0, width: 1920, height: 1040 }), { x: -1500, y: 100, width: 470, height: 76 });
});

test('mini: la «×» sigue el ajuste de la ventana principal', () => {
  assert.equal(miniCloseAction({ closeAction: 'tray' }), 'tray');
  assert.equal(miniCloseAction({ closeAction: 'minimize' }), 'minimize');
  assert.equal(miniCloseAction({ closeAction: 'quit' }), 'quit');
  assert.equal(miniCloseAction({ closeToTray: true }), 'tray');
  assert.equal(miniCloseAction({}), 'minimize');
});
