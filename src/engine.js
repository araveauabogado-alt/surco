// Motor de reproducción sin silencios (gapless).
// El proceso principal decodifica con ffmpeg y envía muestras PCM por un MessagePort.
// Aquí un AudioWorklet las reproduce desde una cola continua: la pista siguiente se
// decodifica antes de que termine la actual y se pone a continuación, muestra tras
// muestra, así que no hay corte entre canciones.
import { EQ_FREQS } from './eq.js';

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
    if (m.type === 'suspend') return this.onSuspend(m.gens);
    if (m.type === 'resume') return this.onResume();
    const s = m.gen === this.cur?.gen ? this.cur : m.gen === this.next?.gen ? this.next : null;
    if (!s) return; // de una pista que ya se descartó
    if (m.type === 'pcm') {
      this.failStreak = 0;
      s.received += m.buf.byteLength / 8;
      this.node.port.postMessage({ type: 'pcm', gen: m.gen, buf: m.buf }, [m.buf]);
    } else if (m.type === 'end') {
      s.ended = true;
      this.node.port.postMessage({ type: 'end', gen: m.gen });
      if (s === this.cur) this.openNext();
    } else if (m.type === 'error') {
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

  halt() {
    this.stopAll();
    this.finished = true;
    this.ctx.suspend();
    this.paused = true;
    this.ev.onState(false);
    this.ev.onEnded();
  }

  // El proceso principal cerró decodificadores para escribir o mover archivos.
  onSuspend(gens) {
    if (this.cur && gens.includes(this.cur.gen)) {
      this.held = { track: this.cur.track, at: this.position(), paused: this.paused };
      this.stopAll();
    } else if (this.next && gens.includes(this.next.gen)) {
      this.node.port.postMessage({ type: 'drop', gen: this.next.gen });
      this.next = null;
    }
  }

  onResume() {
    const h = this.held;
    this.held = null;
    if (h) this.play(h.track, h.at, !h.paused).then(() => this.openNext());
    else this.openNext();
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
        this.cur = { ...this.next, start: 0 };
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
    const target = AHEAD_SECONDS * this.rate;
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
    this.stopAll();
    this.finished = false;
    this.cur = this.open(track, start);
    this.played = 0;
    this.ev.onTime(start);
    if (autoplay) await this.resume();
  }

  // Qué pista va después (para decodificarla por adelantado).
  async setNext(track) {
    await this.ready;
    const same = (a, b) => (a && b ? a.id === b.id : a === b);
    if (same(this.wantNext, track) && (!this.next || same(this.next.track, track))) return;
    this.wantNext = track || null;
    if (this.next && !same(this.next.track, track)) {
      if (!this.next.ended) this.port.postMessage({ type: 'close', gen: this.next.gen });
      this.node.port.postMessage({ type: 'drop', gen: this.next.gen });
      this.next = null;
    }
    this.openNext();
  }

  async resume() {
    await this.ready;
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
  }

  // Al arrastrar la barra llegan decenas de saltos por segundo; cada uno reinicia
  // ffmpeg, así que se agrupan y solo se ejecuta el último.
  seek(t) {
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

  // Suelta el archivo que suena (Windows lo bloquea) para poder escribirlo, y
  // devuelve una función que retoma en el mismo punto.
  release(ids) {
    const cur = this.cur;
    const nextTrack = this.wantNext;
    if (!cur || (ids && !ids.includes(cur.track.id) && !(nextTrack && ids.includes(nextTrack.id)))) return () => {};
    const at = this.position();
    const wasPaused = this.paused;
    this.stopAll();
    return () => {
      this.play(cur.track, at, !wasPaused).then(() => this.setNext(nextTrack));
    };
  }
}
