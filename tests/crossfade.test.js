import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';

// Motor sin AudioContext: se registran los mensajes que irían a la ventana de audio.
function fakeEngine(on, always = false) {
  const e = Object.create(Engine.prototype);
  e.rate = 1000;
  e.gen = 0;
  e.setCrossfade(on);
  e.setFadeAlways(always);
  e.cur = null;
  e.next = null;
  e.wantNext = null;
  e.sentMain = [];
  e.toWorklet = [];
  e.port = { postMessage: (m) => e.sentMain.push(m) };
  e.node = { port: { postMessage: (m) => e.toWorklet.push(m.buf ? { ...m, data: new Float32Array(m.buf) } : m) } };
  e.ev = { onError: () => {}, onStarted: () => {}, onTime: () => {} };
  return e;
}
const chunk = (frames, v) => new Float32Array(frames * 2).fill(v).buffer;
const T = (album, title) => ({ id: title, title, album, albumArtist: 'Artista' });

// Lo que recibe la ventana, en orden: [{ gen, frames }] y marcas de fin.
function summary(e) {
  const out = [];
  for (const m of e.toWorklet) {
    if (m.type === 'end') out.push(`fin${m.gen}`);
    else if (m.type === 'pcm') {
      const last = out[out.length - 1];
      if (last && typeof last === 'object' && last.gen === m.gen) last.frames += m.data.length / 2;
      else out.push({ gen: m.gen, frames: m.data.length / 2 });
    }
  }
  return out;
}

// Pista A (12 s a nivel 1, termina de golpe) y luego B (10 s a nivel 0.5).
function playTwo(e, a, b, headParts = [[10000, 0.5]]) {
  e.cur = e.open(a, 0);
  e.wantNext = b;
  for (let i = 0; i < 24; i++) e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 1) });
  e.fromMain({ type: 'end', gen: e.cur.gen });
  assert.ok(e.next, 'se abrió la siguiente');
  for (const [frames, v] of headParts) e.fromMain({ type: 'pcm', gen: e.next.gen, buf: chunk(frames, v) });
  e.fromMain({ type: 'end', gen: e.next.gen });
}
const H = (sec, v) => [sec * 1000, v];

test('automático, final de golpe: funde 1 s y la siguiente empieza en el fundido', () => {
  const e = fakeEngine(true);
  playTwo(e, T('BADモード', 'A'), T('POP VIRUS', 'B'), [H(10, 0.5)]);
  assert.deepEqual(summary(e), [{ gen: 1, frames: 11000 }, 'fin1', { gen: 2, frames: 10000 }, 'fin2']);
  const mixed = e.toWorklet.find((m) => m.gen === 2 && m.type === 'pcm').data;
  assert.ok(Math.abs(mixed[0] - 1) < 0.01); // al inicio domina la que termina
  assert.ok(Math.abs(mixed[1998] - 0.5) < 0.01); // al final del segundo, la que empieza
});

test('salta el silencio inicial de la siguiente y la hora parte después de él', () => {
  const e = fakeEngine(true);
  playTwo(e, T('A', 'A'), T('B', 'B'), [H(2, 0), H(10, 0.5)]);
  assert.deepEqual(summary(e), [{ gen: 1, frames: 11000 }, 'fin1', { gen: 2, frames: 10000 }, 'fin2']);
  assert.ok(Math.abs(e.next.skip - 2) < 0.06);
});

test('quita el silencio final de la que termina', () => {
  const e = fakeEngine(true);
  e.cur = e.open(T('A', 'A'), 0);
  e.wantNext = T('B', 'B');
  for (let i = 0; i < 18; i++) e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 1) }); // 9 s
  for (let i = 0; i < 6; i++) e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 0) }); // 3 s de silencio
  e.fromMain({ type: 'end', gen: e.cur.gen });
  e.fromMain({ type: 'pcm', gen: e.next.gen, buf: chunk(10000, 0.5) });
  e.fromMain({ type: 'end', gen: e.next.gen });
  assert.deepEqual(summary(e), [{ gen: 1, frames: 8000 }, 'fin1', { gen: 2, frames: 10000 }, 'fin2']);
});

test('sin fundido dentro del mismo álbum (empalme gapless intacto)', () => {
  const e = fakeEngine(true);
  playTwo(e, T('風街ろまん', 'A'), T('風街ろまん', 'B'));
  assert.deepEqual(summary(e), [{ gen: 1, frames: 12000 }, 'fin1', { gen: 2, frames: 10000 }, 'fin2']);
});

test('lista con «fundir siempre»: funde también dentro del mismo álbum', () => {
  const e = fakeEngine(true, true);
  playTwo(e, T('風街ろまん', 'A'), T('風街ろまん', 'B'));
  assert.deepEqual(summary(e), [{ gen: 1, frames: 11000 }, 'fin1', { gen: 2, frames: 10000 }, 'fin2']);
});

test('«fundir siempre» con el fundido general apagado: funde igual', () => {
  const e = fakeEngine(false, true);
  playTwo(e, T('風街ろまん', 'A'), T('風街ろまん', 'B'));
  assert.deepEqual(summary(e), [{ gen: 1, frames: 11000 }, 'fin1', { gen: 2, frames: 10000 }, 'fin2']);
});

test('apagado: todo pasa directo', () => {
  const e = fakeEngine(false);
  playTwo(e, T('A', 'A'), T('B', 'B'));
  assert.deepEqual(summary(e), [{ gen: 1, frames: 12000 }, 'fin1', { gen: 2, frames: 10000 }, 'fin2']);
});

test('ajuste antiguo en segundos: cuenta como encendido', () => {
  const e = fakeEngine(6);
  assert.ok(e.fadeSec > 0);
});

test('si no hay siguiente, lo retenido sale completo', () => {
  const e = fakeEngine(true);
  e.cur = e.open(T('A', 'A'), 0);
  for (let i = 0; i < 6; i++) e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 1) });
  e.fromMain({ type: 'end', gen: e.cur.gen });
  assert.deepEqual(summary(e), [{ gen: 1, frames: 3000 }, 'fin1']);
});

test('la siguiente cambia a una del mismo álbum durante el fundido: se suelta sin mezclar', () => {
  const e = fakeEngine(true);
  e.cur = e.open(T('A', 'A1'), 0);
  e.wantNext = T('B', 'B1');
  for (let i = 0; i < 6; i++) e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 1) });
  e.fromMain({ type: 'end', gen: e.cur.gen });
  e.fromMain({ type: 'pcm', gen: e.next.gen, buf: chunk(500, 0.5) });
  e.setNext = Engine.prototype.setNext;
  e.ready = Promise.resolve();
  return e.setNext(T('A', 'A2')).then(() => {
    const s = summary(e).filter((x) => x !== 'fin2');
    assert.deepEqual(s.slice(0, 2), [{ gen: 1, frames: 3000 }, 'fin1']);
    assert.equal(e.next.track.id, 'A2');
  });
});

test('pista más corta que el fundido', () => {
  const e = fakeEngine(true);
  e.cur = e.open(T('A', 'A'), 0);
  e.wantNext = T('B', 'B');
  e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 1) });
  e.fromMain({ type: 'end', gen: e.cur.gen });
  e.fromMain({ type: 'pcm', gen: e.next.gen, buf: chunk(10000, 0.5) });
  e.fromMain({ type: 'end', gen: e.next.gen });
  assert.deepEqual(summary(e), ['fin1', { gen: 2, frames: 10000 }, 'fin2']);
});
