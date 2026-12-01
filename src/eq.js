// Ecualizador gráfico de 10 bandas con Web Audio.
export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

export const EQ_PRESETS = {
  flat: { name: 'Plano', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0 },
  bass: { name: 'Graves', gains: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0], preamp: -6 },
  vocal: { name: 'Voces', gains: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1], preamp: -4 },
  rock: { name: 'Rock', gains: [4, 3, 1.5, -0.5, -1.5, -1, 1, 3, 4, 4.5], preamp: -4.5 },
  classical: { name: 'Clásica', gains: [3, 2, 1, 0, 0, 0, -1, -1, 1, 2], preamp: -3 },
  electronic: { name: 'Electrónica', gains: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5], preamp: -5 },
  treble: { name: 'Agudos', gains: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6], preamp: -6 }
};

export const DEFAULT_EQ = { on: false, preset: 'flat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, custom: {} };

// Crea la cadena: elemento <audio> → preamplificador → 10 filtros → salida.
// Se crea solo la primera vez que se activa el ecualizador: mientras nunca se use,
// el audio sale directo, sin pasar por Web Audio.
export function createEqGraph(audio) {
  const ctx = new AudioContext({ latencyHint: 'playback' });
  const source = ctx.createMediaElementSource(audio);
  const pre = ctx.createGain();
  const filters = EQ_FREQS.map((f, i) => {
    const b = ctx.createBiquadFilter();
    b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
    b.frequency.value = f;
    b.Q.value = 1.1;
    b.gain.value = 0;
    return b;
  });
  source.connect(pre);
  let node = pre;
  for (const f of filters) {
    node.connect(f);
    node = f;
  }
  node.connect(ctx.destination);
  return { ctx, pre, filters };
}

export function applyEq(graph, eq) {
  if (!graph) return;
  const t = graph.ctx.currentTime;
  const on = !!eq?.on;
  graph.pre.gain.setTargetAtTime(on ? Math.pow(10, (eq.preamp || 0) / 20) : 1, t, 0.02);
  graph.filters.forEach((f, i) => f.gain.setTargetAtTime(on ? eq.gains?.[i] || 0 : 0, t, 0.02));
}
