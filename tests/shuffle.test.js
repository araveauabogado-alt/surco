import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restoreOrder, shuffled } from '../src/player.js';
import { followsOnAlbum } from '../src/engine.js';

test('shuffled: mismas pistas, otro orden', () => {
  const a = Array.from({ length: 50 }, (_, i) => `t${i}`);
  const s = shuffled(a);
  assert.deepEqual([...s].sort(), [...a].sort());
  assert.notDeepEqual(s, a);
});

test('restoreOrder: vuelve al orden de la lista, sin las quitadas y con las agregadas al final', () => {
  const orig = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(restoreOrder(orig, ['c', 'e', 'a', 'd', 'b']), orig);
  assert.deepEqual(restoreOrder(orig, ['c', 'e', 'a', 'x', 'b']), ['a', 'b', 'c', 'e', 'x']);
  assert.deepEqual(restoreOrder(['a', 'b', 'a'], ['a', 'a', 'b']), ['a', 'b', 'a']);
});

test('followsOnAlbum: solo la pista siguiente del disco va sin fundido', () => {
  assert.equal(followsOnAlbum({ trackNo: 3 }, { trackNo: 4 }), true);
  assert.equal(followsOnAlbum({ trackNo: 3 }, { trackNo: 7 }), false); // aleatorio dentro del álbum
  assert.equal(followsOnAlbum({ trackNo: 12, discNo: 1 }, { trackNo: 1, discNo: 2 }), true);
  assert.equal(followsOnAlbum({ trackNo: 5 }, { trackNo: 4 }), false);
  assert.equal(followsOnAlbum({}, { trackNo: 2 }), true); // sin números: sin corte, como antes
});
