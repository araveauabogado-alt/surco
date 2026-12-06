import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FADE, MIN_FADE, planHead, planTail } from '../src/fade.js';

const RATE = 1000;
// Señal estéreo intercalada: `parts` = [[segundos, nivel(lineal) | (t)=>nivel]].
function pcm(parts) {
  const out = [];
  for (const [sec, lvl] of parts) {
    const n = Math.round(sec * RATE);
    for (let i = 0; i < n; i++) {
      const v = typeof lvl === 'function' ? lvl(i / n) : lvl;
      const s = (i % 2 ? 1 : -1) * v; // onda cuadrada: RMS = nivel
      out.push(s, s);
    }
  }
  return new Float32Array(out);
}
const sec = (frames) => frames / RATE;

test('final de golpe: cruce mínimo (3 s), sin quitar nada', () => {
  const p = planTail(pcm([[12, 0.5]]), RATE);
  assert.equal(p.trim, 0);
  assert.equal(sec(p.fade), MIN_FADE);
});

test('silencio final: se quita y el cruce es el mínimo', () => {
  const p = planTail(pcm([[9, 0.5], [3, 0]]), RATE);
  assert.ok(Math.abs(sec(p.trim) - 3) < 0.06, `quita ~3 s (${sec(p.trim)})`);
  assert.equal(sec(p.fade), MIN_FADE);
});

test('fade-out propio de 4 s: el cruce lo sigue', () => {
  const p = planTail(pcm([[8, 0.5], [4, (x) => 0.5 * (1 - x)]]), RATE);
  assert.ok(sec(p.fade) > 2.8 && sec(p.fade) <= 4.05, `~4 s (${sec(p.fade)})`);
});

test('fade-out muy largo: máximo 8 s', () => {
  const p = planTail(pcm([[4, 0.5], [14, (x) => 0.5 * (1 - x)]]), RATE);
  assert.equal(sec(p.fade), MAX_FADE);
});

test('fade-out y después silencio: quita el silencio y funde sobre el fade-out', () => {
  const p = planTail(pcm([[6, 0.5], [3, (x) => 0.5 * (1 - x)], [3, 0]]), RATE);
  assert.ok(sec(p.trim) > 2.9, `quita el silencio (${sec(p.trim)})`);
  assert.equal(sec(p.fade), 3); // ~2,5 s de fade-out audible → mínimo 3 s
});

test('todo silencio: se quita entero, sin fundido', () => {
  const p = planTail(pcm([[5, 0]]), RATE);
  assert.equal(sec(p.trim), 5);
  assert.equal(p.fade, 0);
});

test('comienzo: salta el silencio inicial y detecta si entra fuerte', () => {
  const a = planHead(pcm([[1.5, 0], [6, 0.5]]), RATE);
  assert.ok(Math.abs(sec(a.skip) - 1.5) < 0.06);
  assert.equal(a.strong, true);
  const b = planHead(pcm([[4, (x) => 0.5 * x], [4, 0.5]]), RATE); // entra de a poco
  assert.equal(b.strong, false);
  assert.equal(planHead(pcm([[8, 0]]), RATE).skip, 0); // silencio largo: no se salta todo
});
