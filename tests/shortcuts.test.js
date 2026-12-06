import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionFor } from '../src/shortcuts.js';

const k = (key, o = {}) => ({ key, code: o.code || (key.length === 1 ? `Key${key.toUpperCase()}` : key), ctrlKey: !!o.ctrl, shiftKey: !!o.shift, altKey: !!o.alt, metaKey: false });

test('atajos principales', () => {
  assert.deepEqual(actionFor({ ...k(' '), code: 'Space' }, false), { type: 'toggle' });
  assert.equal(actionFor({ ...k(' '), code: 'Space' }, true), null); // escribiendo en un campo
  assert.deepEqual(actionFor(k('ArrowRight', { ctrl: true }), false), { type: 'step', dir: 1 });
  assert.deepEqual(actionFor(k('ArrowLeft', { shift: true }), false), { type: 'seek', delta: -10 });
  assert.deepEqual(actionFor(k('ArrowUp', { ctrl: true }), false), { type: 'volume', delta: 0.05 });
  assert.deepEqual(actionFor(k('m', { ctrl: true, shift: true }), false), { type: 'mute' });
  assert.deepEqual(actionFor({ ...k('3', { ctrl: true }), code: 'Digit3' }, false), { type: 'view', view: 'playlists' });
  assert.deepEqual(actionFor(k('f', { ctrl: true }), true), { type: 'search' }); // también desde un campo
  assert.equal(actionFor(k('F1'), false), null); // sin ayuda de atajos (quitada en la 0.14.0)
  assert.equal(actionFor(k('ArrowRight'), false), null); // flechas solas: las usan las listas
  assert.equal(actionFor(k('m', { ctrl: true, alt: true }), false), null); // atajo global del mini
});
