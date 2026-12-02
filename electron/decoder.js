// Decodificación para el motor de reproducción sin silencios (gapless).
// ffmpeg convierte cualquier formato a muestras PCM (float32, estéreo, a la frecuencia
// de la tarjeta de sonido) y se entregan por partes a medida que la ventana las pide.
// ffmpeg ya descarta el silencio que agregan los codificadores MP3 (etiqueta LAME) y
// el del inicio en AAC; el relleno final de AAC se recorta con la duración exacta del MP4.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ffmpegPath } from './transcode.js';
import { mp4ExactDuration } from './mp4.js';

const BYTES_PER_FRAME = 8; // 2 canales × 4 bytes
const CHUNK_FRAMES = 8192;

export class DecodeStream {
  // onChunk(ArrayBuffer), onEnd({ frames }), onError(Error)
  constructor({ file, start = 0, rate = 48000, onChunk, onEnd, onError }) {
    this.file = file;
    this.start = Math.max(0, start);
    this.rate = rate;
    this.onChunk = onChunk;
    this.onEnd = onEnd;
    this.onError = onError;
    this.allowance = 0; // cuadros que la ventana todavía puede recibir
    this.sent = 0;
    this.maxFrames = Infinity;
    this.pending = Buffer.alloc(0);
    this.closed = false;
    this.finished = false;
  }

  async open() {
    const ext = path.extname(this.file).toLowerCase();
    if (['.m4a', '.mp4', '.aac', '.alac', '.m4b'].includes(ext)) {
      const exact = await mp4ExactDuration(this.file);
      if (exact) this.maxFrames = Math.max(0, Math.round((exact - this.start) * this.rate));
    }
    if (this.closed) return;
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
    if (this.start > 0) args.push('-ss', this.start.toFixed(3));
    args.push('-i', this.file, '-map', '0:a:0', '-vn', '-ac', '2', '-ar', String(this.rate), '-f', 'f32le', '-');
    this.proc = spawn(ffmpegPath, args, { windowsHide: true });
    let err = '';
    this.proc.stderr.on('data', (d) => (err += d));
    this.proc.on('error', (e) => {
      this.exited = true;
      if (this.closed) return;
      this.closed = true; // un solo aviso: no debe llegar además un "fin" normal
      this.onError(e.code === 'ENOENT' ? new Error('Falta ffmpeg para reproducir.') : e);
    });
    this.proc.stdout.on('data', (d) => this.take(d));
    // Se decide al cerrar el proceso (no al terminar stdout): recién ahí están completos
    // el código de salida y los mensajes de error.
    // 'exit' llega cuando el proceso terminó (el archivo ya quedó libre), aunque stdout
    // esté en pausa; 'close' puede tardar o no llegar si nadie vacía stdout.
    this.proc.on('exit', () => {
      this.exited = true;
      this.exitWaiters?.forEach((r) => r());
      this.exitWaiters = null;
    });
    this.proc.on('close', (code) => {
      this.exited = true;
      this.exitWaiters?.forEach((r) => r());
      this.finish(code ? err || `ffmpeg terminó con código ${code}` : '');
    });
    this.pump();
  }

  take(d) {
    if (this.closed || this.finished) return;
    this.pending = this.pending.length ? Buffer.concat([this.pending, d]) : d;
    this.pump();
  }

  // Envía lo que se pueda según lo que pidió la ventana; si no pide, se pausa ffmpeg.
  pump() {
    if (this.closed) return;
    while (this.allowance > 0 && this.pending.length >= BYTES_PER_FRAME && this.sent < this.maxFrames) {
      const frames = Math.min(CHUNK_FRAMES, this.allowance, Math.floor(this.pending.length / BYTES_PER_FRAME), this.maxFrames - this.sent);
      const bytes = frames * BYTES_PER_FRAME;
      const chunk = this.pending.subarray(0, bytes);
      this.pending = this.pending.subarray(bytes);
      this.sent += frames;
      this.allowance -= frames;
      this.onChunk(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + bytes));
    }
    if (this.sent >= this.maxFrames) return this.finish('');
    if (!this.proc) return;
    const backlog = this.pending.length / BYTES_PER_FRAME;
    if (backlog > this.rate * 2) this.proc.stdout.pause();
    else this.proc.stdout.resume();
    if (this.finished === 'drain' && this.pending.length < BYTES_PER_FRAME) this.done();
  }

  more(frames) {
    this.allowance += frames;
    this.pump();
  }

  finish(err) {
    if (this.closed || this.finished === true) return;
    if (err && this.sent === 0 && this.pending.length === 0) {
      this.closed = true;
      return this.onError(new Error(err.trim().split('\n').pop() || 'No se pudo decodificar el archivo.'));
    }
    if (this.sent >= this.maxFrames || this.pending.length < BYTES_PER_FRAME) return this.done();
    this.finished = 'drain'; // ffmpeg terminó; queda lo pendiente por enviar
  }

  done() {
    if (this.finished === true) return;
    this.finished = true;
    this.proc?.kill();
    this.onEnd({ frames: this.sent });
  }

  close() {
    this.closed = true;
    try {
      this.proc?.kill();
      this.proc?.stdout?.destroy(); // sin esto, con stdout en pausa 'close' nunca llega
    } catch {}
  }

  // Cierra y espera a que ffmpeg suelte el archivo (para poder escribirlo o moverlo).
  closeAndWait(timeout = 1500) {
    this.close();
    if (!this.proc || this.exited) return Promise.resolve();
    return new Promise((resolve) => {
      (this.exitWaiters ||= []).push(resolve);
      setTimeout(resolve, timeout);
    });
  }
}
