// Fundido automático entre temas: decide cuánto fundir mirando el audio real.
// Trabaja sobre PCM estéreo intercalado (Float32, L R L R …) que el motor ya tiene:
// los últimos segundos de la pista que termina y el comienzo de la siguiente.
//
// Reglas:
// - El silencio final de la que termina se salta (no se reproduce).
// - El silencio inicial de la siguiente se salta.
// - Siempre hay superposición (crossfade): entre MIN_FADE y MAX_FADE segundos.
// - Si la que termina ya trae su propio fade-out, el cruce empieza donde empieza a
//   bajar el volumen (hasta MAX_FADE s).
// - Si termina de golpe, el cruce es el mínimo (MIN_FADE s).
// - Si la siguiente entra fuerte, el cruce se acorta a STRONG_FADE s como máximo.

export const HOLD_SEC = 16; // cuánto del final se retiene para analizarlo
export const MAX_FADE = 8; // superposición máxima (Antonio, 2026-12-06: de 3 a 8 s)
export const MIN_FADE = 3; // superposición mínima
export const STRONG_FADE = 4;
export const HEAD_SEC = MAX_FADE + 3; // cuánto del comienzo de la siguiente se mira
const WIN = 0.05; // ventanas de 50 ms
const SILENT_DB = -50; // por debajo: silencio
const DROP_DB = 2; // cuánto bajo el nivel normal (suavizado) cuenta como «ya está bajando»
const SMOOTH = 10; // suavizado: medio segundo (para que un golpe de batería no corte la búsqueda)
const MAX_SKIP_SEC = 4; // silencio inicial máximo que se salta

// Nivel (dBFS, RMS de ambos canales) de cada ventana de 50 ms.
export function envelope(pcm, rate) {
  const w = Math.max(1, Math.round(WIN * rate));
  const frames = pcm.length >> 1;
  const n = Math.ceil(frames / w);
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const a = k * w * 2;
    const b = Math.min(frames, (k + 1) * w) * 2;
    let sum = 0;
    for (let j = a; j < b; j++) sum += pcm[j] * pcm[j];
    const rms = Math.sqrt(sum / Math.max(1, b - a));
    out[k] = rms > 0 ? 20 * Math.log10(rms) : -120;
  }
  return { db: out, win: w };
}

// Promedio móvil de la potencia (en dB) sobre `n` ventanas centradas.
function smooth(db, n) {
  const out = new Float32Array(db.length);
  const p = Array.from(db, (v) => Math.pow(10, v / 10));
  const h = n >> 1;
  for (let k = 0; k < db.length; k++) {
    let sum = 0, c = 0;
    for (let j = Math.max(0, k - h); j <= Math.min(db.length - 1, k + h); j++) { sum += p[j]; c++; }
    out[k] = 10 * Math.log10(sum / c || 1e-12);
  }
  return out;
}

const median = (arr) => {
  if (!arr.length) return -120;
  const s = [...arr].sort((x, y) => x - y);
  return s[s.length >> 1];
};

// Final de la pista: cuántos cuadros de silencio quitar y cuántos fundir.
export function planTail(pcm, rate) {
  const frames = pcm.length >> 1;
  const { db, win } = envelope(pcm, rate);
  let last = db.length - 1;
  while (last >= 0 && db[last] <= SILENT_DB) last--;
  if (last < 0) return { trim: frames, fade: 0 }; // todo silencio
  const end = Math.min(frames, (last + 1) * win);
  const trim = frames - end;
  // Nivel normal: mediana de lo que suena antes de los últimos MAX_FADE segundos.
  const bodyEnd = Math.max(1, last + 1 - Math.round(MAX_FADE / WIN));
  const body = median(Array.from(db.subarray(0, bodyEnd)).filter((v) => v > SILENT_DB));
  // Hacia atrás desde el último sonido, mientras el nivel (suavizado) siga bajo el normal.
  const sm = smooth(db, SMOOTH);
  let k = last;
  while (k > 0 && sm[k - 1] < body - DROP_DB) k--;
  const outroSec = ((last + 1 - k) * win) / rate;
  const fadeSec = Math.max(MIN_FADE, Math.min(MAX_FADE, outroSec));
  return { trim, fade: Math.min(end, Math.round(fadeSec * rate)) };
}

// Comienzo de la siguiente: cuántos cuadros de silencio saltar y si entra fuerte.
export function planHead(pcm, rate) {
  const frames = pcm.length >> 1;
  if (!frames) return { skip: 0, strong: false };
  const { db, win } = envelope(pcm, rate);
  const maxSkip = Math.round(MAX_SKIP_SEC / WIN);
  let first = 0;
  while (first < db.length && first < maxSkip && db[first] <= SILENT_DB) first++;
  // Todo silencio, o un silencio más largo que MAX_SKIP_SEC (parte de la obra): no se salta.
  if (first >= db.length || first >= maxSkip) return { skip: 0, strong: false };
  const skip = Math.min(frames, first * win);
  // Entra fuerte: el primer medio segundo ya está cerca del nivel de los segundos que siguen.
  const startWins = Math.max(1, Math.round(0.5 / WIN));
  const start = median(Array.from(db.subarray(first, first + startWins)));
  const later = median(Array.from(db.subarray(first + startWins, first + startWins + Math.round(3 / WIN))).filter((v) => v > SILENT_DB));
  const strong = later > SILENT_DB && start >= later - 3;
  return { skip, strong };
}
