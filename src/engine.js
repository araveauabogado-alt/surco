// Motor de reproducción sin silencios (gapless).
// El proceso principal decodifica con ffmpeg y envía muestras PCM por un MessagePort.
// Aquí un AudioWorklet las reproduce desde una cola continua: la pista siguiente se
// decodifica antes de que termine la actual y se pone a continuación, muestra tras
// muestra, así que no hay corte entre canciones.
import { EQ_FREQS } from './eq.js';
import { albumKey } from './util.js';
import { HEAD_SEC, HOLD_SEC, STRONG_FADE, planHead, planTail } from './fade.js';

const WORKLET = `
class SurcoPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.q = [];          // trozos { gen, data, off } y marcas de fin { gen, end: true }
    this.cur = null;      // gen que está sonando
    this.played = 0;      // cuadros reproducidos de la pista actual
    this.buffered = 0;    // cuadros en cola
    this.endedGen = null;
    this.drainedSent = false;
    this.tick = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'pcm') {
        const data = new Float32Array(m.buf);
        this.q.push({ gen: m.gen, data, off: 0 });
        this.buffered += data.length / 2;
        this.drainedSent = false;
      } else if (m.type === 'end') {
        this.q.push({ gen: m.gen, end: true });
        this.drainedSent = false;
      } else if (m.type === 'flush') {
        this.q = []; this.buffered = 0; this.cur = null; this.played = 0; this.endedGen = null; this.drainedSent = true;
      } else if (m.type === 'drop') {
        // Quita una pista ya encolada (la siguiente cambió).
        this.q = this.q.filter((s) => { if (s.gen === m.gen && s.data) this.buffered -= (s.data.length - s.off) / 2; return s.gen !== m.gen; });
      }
    };
  }
  process(inputs, outputs) {
    const out = outputs[0];
    const L = out[0], R = out[1] || out[0];
    const n = L.length;
    let i = 0;
    while (i < n && this.q.length) {
      const s = this.q[0];
      if (s.end) {
        this.q.shift();
        if (s.gen !== this.cur) {
          // Pista sin audio (archivo dañado o vacío): cuenta como iniciada y terminada.
          this.cur = s.gen; this.played = 0;
          this.port.postMessage({ type: 'started', gen: s.gen });
        }
        this.endedGen = s.gen;
        this.port.postMessage({ type: 'ended', gen: s.gen });
        continue;
      }
      if (s.gen !== this.cur) {
        this.cur = s.gen; this.played = 0;
        this.port.postMessage({ type: 'started', gen: s.gen });
      }
      const avail = (s.data.length - s.off) >> 1;
      const take = Math.min(avail, n - i);
      const d = s.data;
      let o = s.off;
      for (let k = 0; k < take; k++) { L[i + k] = d[o]; R[i + k] = d[o + 1]; o += 2; }
      s.off = o; i += take; this.played += take; this.buffered -= take;
      if (s.off >= d.length) this.q.shift();
    }
    for (; i < n; i++) { L[i] = 0; R[i] = 0; }
    if (!this.q.length && this.endedGen !== null && this.endedGen === this.cur && !this.drainedSent) {
      this.drainedSent = true;
      this.port.postMessage({ type: 'drained', gen: this.cur });
    }
    if (++this.tick % 8 === 0) this.port.postMessage({ type: 'pos', gen: this.cur, frames: this.played, buffered: this.buffered });
    return true;
  }
}
registerProcessor('surco-pcm', SurcoPcm);
`;

const AHEAD_SECONDS = 6; // cuánto audio se mantiene decodificado por delante

// Fundido entre temas (automático): se retienen los últimos HOLD_SEC segundos de la pista
// actual (sin enviarlos a la ventana de audio). Al terminar de decodificarla, src/fade.js
// decide cuánto fundir según cómo termina (silencio final, fade-out propio o final de golpe);
// al llegar el comienzo de la siguiente se salta su silencio inicial, se acorta el fundido
// si entra fuerte y se mezclan ambas con curvas de igual potencia. El tramo mezclado ya
// cuenta como la pista siguiente, así que la interfaz cambia de canción al empezar el
// fundido. Entre pistas seguidas del mismo álbum no se funde (siguen sin corte), salvo en
// las listas con «fundir siempre».
function mixFade(tail, head) {
  const n = tail.length >> 1;
  const out = new Float32Array(Math.max(tail.length, head.length));
  out.set(head);
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) / n;
    const go = Math.cos(x * Math.PI / 2), gi = Math.sin(x * Math.PI / 2);
    const j = k * 2;
    const hl = j < head.length ? head[j] : 0, hr = j + 1 < head.length ? head[j + 1] : 0;
    out[j] = tail[j] * go + hl * gi;
    out[j + 1] = tail[j + 1] * go + hr * gi;
  }
  return out;
}
const concat = (parts) => {
  const len = parts.reduce((a, p) => a + p.length, 0);
  const out = new Float32Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

export class Engine {
  constructor(api, events) {
    this.api = api;
    this.ev = events; // { onTime, onStarted(track), onEnded, onError(msg), onState(playing) }
    this.gen = 0;
    this.cur = null; // { gen, track, start, ended, requested, received }
    this.next = null; // { gen, track, opened, ended, requested, received }
    this.wantNext = null;
    this.buffered = 0;
    this.paused = true;
    this.fadeSec = 0; // segundos que se retienen del final (0 = fundido apagado)
    this.fadeAlways = false; // lista con «fundir siempre»: también dentro del mismo álbum
    this.ready = this.init();
  }

  async init() {
    this.port = await new Promise((resolve) => {
      const onMsg = (e) => {
        if (e.data === 'surco:engine-port' && e.ports?.[0]) {
          window.removeEventListener('message', onMsg);
          resolve(e.ports[0]);
        }
      };
      window.addEventListener('message', onMsg);
      this.api.engineConnect();
    });
    this.port.onmessage = (e) => this.fromMain(e.data);
    this.ctx = new AudioContext({ latencyHint: 'playback' });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await this.ctx.audioWorklet.addModule(url);
    this.node = new AudioWorkletNode(this.ctx, 'surco-pcm', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    this.node.port.onmessage = (e) => this.fromWorklet(e.data);
    // Cadena: PCM → preamplificador → 10 filtros → volumen → salida.
    this.pre = this.ctx.createGain();
    this.filters = EQ_FREQS.map((f, i) => {
      const b = this.ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 1.1;
      b.gain.value = 0;
      return b;
    });
    this.vol = this.ctx.createGain();
    this.node.connect(this.pre);
    let n = this.pre;
    for (const f of this.filters) {
      n.connect(f);
      n = f;
    }
    n.connect(this.vol);
    this.vol.connect(this.ctx.destination);
    await this.ctx.suspend();
    this.rate = this.ctx.sampleRate;
  }

  // --- Mensajes del proceso principal (muestras decodificadas)
  fromMain(m) {
    const s = m.gen === this.cur?.gen ? this.cur : m.gen === this.next?.gen ? this.next : null;
    if (!s) return; // de una pista que ya se descartó
    if (m.type === 'pcm') {
      this.failStreak = 0;
      s.received += m.buf.byteLength / 8;
      if (s === this.cur && this.fadeSec > 0 && !s.ended) return this.holdTail(s, new Float32Array(m.buf));
      if (s === this.next && this.cur?.tail?.closed) return this.takeHead(s, new Float32Array(m.buf));
      this.post(m.gen, m.buf);
    } else if (m.type === 'end') {
      s.ended = true;
      if (s === this.cur) {
        this.closeTail(s);
        this.openNext();
      } else if (s === this.next && this.cur?.tail?.closed) this.takeHead(s, null, true);
      else this.node.port.postMessage({ type: 'end', gen: m.gen });
    } else if (m.type === 'error') {
      if (s === this.next && this.cur?.tail?.closed) this.releaseTail();
      if (s === this.cur) this.releaseTail(true);
      // Un archivo que no se puede decodificar se trata como una pista vacía: se salta
      // y la cola sigue. Tres fallos seguidos (p. ej. falta ffmpeg) detienen todo.
      this.failStreak = (this.failStreak || 0) + 1;
      this.ev.onError(s === this.cur && this.failStreak === 1 ? m.message : `No se pudo reproducir «${s.track.title}»; se saltó.`);
      if (this.failStreak >= 3) return this.halt();
      s.ended = true;
      this.node.port.postMessage({ type: 'end', gen: m.gen });
      if (s === this.cur) this.openNext();
    }
  }

  post(gen, buf) {
    this.node.port.postMessage({ type: 'pcm', gen, buf }, [buf]);
  }

  // Retiene en `cur.tail` los últimos segundos de la pista; lo que sobra se envía.
  holdTail(s, data) {
    const t = s.tail || (s.tail = { parts: [], frames: 0, closed: false });
    t.parts.push(data);
    t.frames += data.length / 2;
    const keep = Math.round(this.fadeSec * this.rate);
    while (t.parts.length > 1 && t.frames - t.parts[0].length / 2 >= keep) {
      const p = t.parts.shift();
      t.frames -= p.length / 2;
      this.post(s.gen, p.buffer);
    }
  }

  // La pista actual terminó de decodificarse: si corresponde fundir con la siguiente,
  // se analiza el final, se quita su silencio y queda retenido justo el tramo del fundido;
  // si no, se envía todo y su fin.
  closeTail(s) {
    const t = s.tail;
    if (!t) return this.node.port.postMessage({ type: 'end', gen: s.gen });
    if (!this.fadeWith(s.track, this.wantNext)) return this.releaseTail(true);
    const all = concat(t.parts);
    const plan = planTail(all, this.rate);
    const end = all.length - plan.trim * 2;
    const keep = Math.min(end, plan.fade * 2);
    if (end - keep > 0) this.post(s.gen, all.slice(0, end - keep).buffer);
    if (!keep) {
      // Solo quedaba silencio: termina ya y la siguiente entra sin fundido.
      s.tail = null;
      return this.node.port.postMessage({ type: 'end', gen: s.gen });
    }
    t.parts = [all.slice(end - keep, end)];
    t.rest = end < all.length ? all.slice(end) : null; // silencio final (si al final no se funde)
    t.frames = keep / 2;
    t.closed = true;
    t.head = [];
    t.headFrames = 0;
  }

  // Envía lo retenido sin mezclar (no hay siguiente, falló o cambió).
  releaseTail(withEnd = true) {
    const s = this.cur;
    const t = s?.tail;
    if (!t) return;
    s.tail = null;
    for (const p of t.parts) this.post(s.gen, p.buffer);
    if (t.rest) this.post(s.gen, t.rest.buffer);
    if (withEnd && (t.closed || s.ended)) this.node.port.postMessage({ type: 'end', gen: s.gen });
    if (t.head?.length) for (const p of t.head) this.post(this.next.gen, p.buffer);
  }

  // Comienzo de la siguiente: se junta lo suficiente para ver si empieza con silencio o
  // entra fuerte, y se mezcla.
  takeHead(n, data, ended = false) {
    const s = this.cur;
    const t = s.tail;
    if (data) {
      t.head.push(data);
      t.headFrames += data.length / 2;
    }
    if (t.headFrames < Math.max(t.frames, Math.round(HEAD_SEC * this.rate)) && !ended) return;
    const all = concat(t.head);
    const hp = planHead(all, this.rate);
    const head = all.subarray(hp.skip * 2);
    n.skip = hp.skip / this.rate; // la siguiente empieza después de su silencio inicial
    let tail = t.parts[0];
    const strong = Math.round(STRONG_FADE * this.rate) * 2;
    if (hp.strong && tail.length > strong) {
      // Entra fuerte: fundido corto; lo anterior de la que termina suena tal cual.
      this.post(s.gen, tail.slice(0, tail.length - strong).buffer);
      tail = tail.slice(tail.length - strong);
    }
    s.tail = null;
    this.node.port.postMessage({ type: 'end', gen: s.gen });
    const mixed = mixFade(tail, head.subarray(0, Math.min(head.length, tail.length)));
    this.post(n.gen, mixed.buffer);
    if (head.length > tail.length) this.post(n.gen, head.slice(tail.length).buffer);
    if (ended) this.node.port.postMessage({ type: 'end', gen: n.gen });
  }

  // ¿Se funde entre estas dos pistas?
  fadeWith(a, b) {
    if (!(this.fadeSec > 0) || !a || !b) return false;
    if (!this.fadeAlways && albumKey(a) === albumKey(b) && followsOnAlbum(a, b)) return false;
    return true;
  }

  // Fundido encendido o apagado (la duración se decide sola en cada cambio de tema).
  // Acepta también el número de segundos de versiones anteriores (> 0 = encendido).
  setCrossfade(on) {
    this.fadeOn = on === true || Number(on) > 0;
    this.applyFade();
  }

  // Lista con «fundir siempre»: funde entre todas sus pistas (también del mismo álbum),
  // aunque el fundido general esté apagado.
  setFadeAlways(on) {
    this.fadeAlways = !!on;
    this.applyFade();
  }

  applyFade() {
    this.fadeSec = this.fadeOn || this.fadeAlways ? HOLD_SEC : 0;
    // Al apagarlo a mitad de una pista, lo retenido sale ya, en orden.
    const t = this.cur?.tail;
    if (!this.fadeSec && t && !t.closed) {
      this.cur.tail = null;
      for (const p of t.parts) this.post(this.cur.gen, p.buffer);
    }
  }

  halt() {
    this.stopAll();
    this.finished = true;
    this.ctx.suspend();
    this.paused = true;
    this.ev.onState(false);
    this.ev.onEnded();
  }

  // --- Mensajes del AudioWorklet (posición y cambios de pista)
  fromWorklet(m) {
    if (m.type === 'pos') {
      this.buffered = m.buffered;
      if (this.cur && m.gen === this.cur.gen) {
        this.played = m.frames;
        if (!this.seekTimer) this.ev.onTime(this.cur.start + m.frames / this.rate);
      }
      this.refill();
    } else if (m.type === 'started') {
      if (this.next && m.gen === this.next.gen) {
        // La siguiente empezó a sonar justo después de la anterior: cambio de pista sin corte.
        this.cur = { ...this.next, start: this.next.skip || 0 };
        this.next = null;
        this.played = 0;
        // El reproductor avanza su índice y dice qué pista va después, en el mismo
        // paso: así no se llega a preparar una "siguiente" equivocada.
        const nxt = this.ev.onStarted(this.cur.track);
        if (nxt !== undefined) this.wantNext = nxt;
        if (this.cur.ended) this.openNext();
      }
    } else if (m.type === 'drained') {
      // Se espera un instante antes de dar la cola por terminada: puede venir en
      // camino una pista siguiente (por ejemplo, tras saltar un archivo dañado).
      const gen = m.gen;
      clearTimeout(this.drainTimer);
      this.drainTimer = setTimeout(() => {
        if (!this.cur || this.cur.gen !== gen || this.next) return;
        this.finished = true; // terminó la cola: al tocar play se vuelve a empezar la pista
        this.ctx.suspend();
        this.paused = true;
        this.ev.onState(false);
        this.ev.onEnded();
      }, 350);
    }
  }

  // Pide más audio cuando lo que queda en cola baja de unos segundos.
  refill() {
    const target = (AHEAD_SECONDS + this.fadeSec) * this.rate;
    const s = this.cur && !this.cur.ended ? this.cur : this.next && this.next.opened && !this.next.ended ? this.next : null;
    if (!s) return;
    const inflight = s.requested - s.received;
    const want = target - this.buffered - inflight;
    if (want > this.rate) {
      s.requested += want;
      this.port.postMessage({ type: 'more', gen: s.gen, frames: Math.round(want) });
    }
  }

  open(track, start) {
    const gen = ++this.gen;
    const s = { gen, track, start, ended: false, opened: true, requested: Math.round(this.rate * 2), received: 0 };
    this.port.postMessage({ type: 'open', gen, trackId: track.id, start, rate: this.rate, frames: s.requested });
    return s;
  }

  openNext() {
    if (!this.cur?.ended || this.next || !this.wantNext) return;
    this.next = this.open(this.wantNext, 0);
  }

  stopAll() {
    for (const s of [this.cur, this.next]) if (s && !s.ended) this.port.postMessage({ type: 'close', gen: s.gen });
    this.cur = null;
    this.next = null;
    this.node.port.postMessage({ type: 'flush' });
    this.buffered = 0;
  }

  // Empieza a reproducir una pista (desde `start` segundos).
  async play(track, start = 0, autoplay = true) {
    await this.ready;
    clearTimeout(this.seekTimer);
    clearTimeout(this.drainTimer);
    this.seekTimer = null;
    this.seekTo = null;
    this.held = null;
    clearTimeout(this.idleTimer);
    this.stopAll();
    this.finished = false;
    this.cur = this.open(track, start);
    this.played = 0;
    this.ev.onTime(start);
    if (autoplay) await this.resume();
    else this.scheduleIdle();
  }

  // En pausa se sueltan los archivos a los ~3 s (Windows bloquea el archivo abierto y
  // Mp3tag o Bulk Rename Utility no podrían guardarlo). Al reanudar se vuelve a abrir
  // en el mismo punto.
  scheduleIdle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (!this.paused || !this.cur || this.held) return;
      this.held = { track: this.cur.track, at: this.position() };
      this.stopAll();
    }, 3000);
  }

  // Qué pista va después (para decodificarla por adelantado).
  async setNext(track) {
    await this.ready;
    const same = (a, b) => (a && b ? a.id === b.id : a === b);
    if (same(this.wantNext, track) && (!this.next || same(this.next.track, track))) return;
    this.wantNext = track || null;
    const t = this.cur?.tail;
    if (t?.closed && !(this.next && same(this.next.track, track))) {
      // Cambió la siguiente durante el fundido: se descarta lo recibido de la anterior y
      // se decide de nuevo si corresponde fundir.
      t.head = [];
      t.headFrames = 0;
      if (!this.fadeWith(this.cur.track, this.wantNext)) this.releaseTail(true);
    }
    if (this.next && !same(this.next.track, track)) {
      if (!this.next.ended) this.port.postMessage({ type: 'close', gen: this.next.gen });
      this.node.port.postMessage({ type: 'drop', gen: this.next.gen });
      this.next = null;
    }
    this.openNext();
  }

  async resume() {
    await this.ready;
    clearTimeout(this.idleTimer);
    if (!this.cur && this.held) {
      const h = this.held;
      await this.play(h.track, h.at, true);
      return;
    }
    if (!this.cur) return;
    await this.ctx.resume();
    this.paused = false;
    this.ev.onState(true);
  }

  async pause() {
    await this.ready;
    await this.ctx.suspend();
    this.paused = true;
    this.ev.onState(false);
    this.scheduleIdle();
  }

  // Al arrastrar la barra llegan decenas de saltos por segundo; cada uno reinicia
  // ffmpeg, así que se agrupan y solo se ejecuta el último.
  seek(t) {
    if (!this.cur && this.held) {
      this.held.at = Math.max(0, t);
      this.ev.onTime(this.held.at);
      return;
    }
    if (!this.cur) return;
    this.seekTo = Math.max(0, t);
    if (this.seekTimer) return;
    this.seekTimer = setTimeout(async () => {
      this.seekTimer = null;
      const cur = this.cur;
      const to = this.seekTo;
      if (!cur || to == null) return;
      const wasPaused = this.paused;
      await this.play(cur.track, to, !wasPaused);
      this.openNext();
    }, 90);
  }

  position() {
    if (this.seekTo != null) return this.seekTo;
    if (!this.cur && this.held) return this.held.at;
    return this.cur ? this.cur.start + (this.played || 0) / (this.rate || 48000) : 0;
  }

  setVolume(v) {
    if (this.vol) this.vol.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setEq(eq) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const on = !!eq?.on;
    this.pre.gain.setTargetAtTime(on ? Math.pow(10, (eq.preamp || 0) / 20) : 1, t, 0.02);
    this.filters.forEach((f, i) => f.gain.setTargetAtTime(on ? eq.gains?.[i] || 0 : 0, t, 0.02));
  }

}

// ¿b es la pista que sigue a «a» en el disco? (en aleatorio, dos del mismo álbum que no
// van seguidas sí se funden). Sin números de pista, se asume que siguen (sin corte).
export function followsOnAlbum(a, b) {
  const an = Number(a.trackNo) || 0;
  const bn = Number(b.trackNo) || 0;
  if (!an || !bn) return true;
  const ad = Number(a.discNo) || 1;
  const bd = Number(b.discNo) || 1;
  return (bd === ad && bn === an + 1) || (bd === ad + 1 && bn === 1);
}
