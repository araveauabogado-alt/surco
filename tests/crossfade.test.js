import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';

// Motor sin AudioContext: se registran los mensajes que irían a la ventana de audio.
function fakeEngine(fadeSec) {
  const e = Object.create(Engine.prototype);
  e.rate = 1000;
  e.gen = 0;
  e.fadeSec = fadeSec;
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

function playTwo(e, a, b) {
  e.cur = e.open(a, 0);
  e.wantNext = b;
  for (let i = 0; i < 6; i++) e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 1) });
  e.fromMain({ type: 'end', gen: e.cur.gen });
  assert.ok(e.next, 'se abrió la siguiente');
  for (let i = 0; i < 6; i++) e.fromMain({ type: 'pcm', gen: e.next.gen, buf: chunk(500, 0.5) });
  e.fromMain({ type: 'end', gen: e.next.gen });
}

test('fundido entre álbumes distintos: retiene 2 s, mezcla y la siguiente empieza en el fundido', () => {
  const e = fakeEngine(2);
  playTwo(e, T('BADモード', 'A'), T('POP VIRUS', 'B'));
  assert.deepEqual(summary(e), [{ gen: 1, frames: 1000 }, 'fin1', { gen: 2, frames: 3000 }, 'fin2']);
  const mixed = e.toWorklet.find((m) => m.gen === 2 && m.type === 'pcm').data;
  // Al inicio domina la que termina; al final del tramo, la que empieza (igual potencia).
  assert.ok(Math.abs(mixed[0] - 1) < 0.01);
  assert.ok(Math.abs(mixed[3998] - 0.5) < 0.01);
  const mid = mixed[2000];
  assert.ok(Math.abs(mid - (Math.SQRT1_2 * 1 + Math.SQRT1_2 * 0.5)) < 0.01);
});

test('sin fundido dentro del mismo álbum (empalme gapless intacto)', () => {
  const e = fakeEngine(2);
  playTwo(e, T('風街ろまん', 'A'), T('風街ろまん', 'B'));
  assert.deepEqual(summary(e), [{ gen: 1, frames: 3000 }, 'fin1', { gen: 2, frames: 3000 }, 'fin2']);
});

test('apagado: todo pasa directo', () => {
  const e = fakeEngine(0);
  playTwo(e, T('A', 'A'), T('B', 'B'));
  assert.deepEqual(summary(e), [{ gen: 1, frames: 3000 }, 'fin1', { gen: 2, frames: 3000 }, 'fin2']);
});

test('si no hay siguiente, lo retenido sale completo', () => {
  const e = fakeEngine(2);
  e.cur = e.open(T('A', 'A'), 0);
  for (let i = 0; i < 6; i++) e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 1) });
  e.fromMain({ type: 'end', gen: e.cur.gen });
  assert.deepEqual(summary(e), [{ gen: 1, frames: 3000 }, 'fin1']);
});

test('la siguiente cambia a una del mismo álbum durante el fundido: se suelta sin mezclar', () => {
  const e = fakeEngine(2);
  e.cur = e.open(T('A', 'A1'), 0);
  e.wantNext = T('B', 'B1');
  for (let i = 0; i < 6; i++) e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(500, 1) });
  e.fromMain({ type: 'end', gen: e.cur.gen });
  e.fromMain({ type: 'pcm', gen: e.next.gen, buf: chunk(500, 0.5) });
  e.node.port.postMessage = ((orig) => (m) => orig(m))(e.node.port.postMessage);
  e.setNext = Engine.prototype.setNext;
  e.ready = Promise.resolve();
  return e.setNext(T('A', 'A2')).then(() => {
    const s = summary(e).filter((x) => x !== 'fin2');
    assert.deepEqual(s.slice(0, 2), [{ gen: 1, frames: 3000 }, 'fin1']);
    assert.equal(e.next.track.id, 'A2');
  });
});

test('pista más corta que el fundido', () => {
  const e = fakeEngine(4);
  e.cur = e.open(T('A', 'A'), 0);
  e.wantNext = T('B', 'B');
  e.fromMain({ type: 'pcm', gen: e.cur.gen, buf: chunk(1500, 1) });
  e.fromMain({ type: 'end', gen: e.cur.gen });
  e.fromMain({ type: 'pcm', gen: e.next.gen, buf: chunk(5000, 0.5) });
  e.fromMain({ type: 'end', gen: e.next.gen });
  assert.deepEqual(summary(e), ['fin1', { gen: 2, frames: 5000 }, 'fin2']);
});
