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
