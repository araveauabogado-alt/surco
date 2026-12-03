const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (h, t, a) => {
  const A = hx(h), B = hx(t);
  return '#' + A.map((v, i) => Math.round(v * (1 - a) + B[i] * a).toString(16).padStart(2, '0')).join('');
};

const BASE = {
  dark: { bg: '#0E0F11', panel: '#15171A', line: '#1D1F23', border: '#23262B', border2: '#2A2D33', border3: '#3A3D44', chip: '#1A1C20', bar: '#121316', ph: '#22252A', text: '#E8E8EA', text2: '#B4B7BD', muted: '#8A8D94', faint: '#6F737A', accent: '#9FE3C6', accentText: '#0E0F11', selRow: '#16211D', warn: '#F0B56A', danger: '#F08A8A' },
  navy: { bg: '#101C2E', panel: '#17263D', line: '#1B2B43', border: '#25374F', border2: '#2C3F5A', border3: '#3B5070', chip: '#1A2A42', bar: '#0D1726', ph: '#1F3049', text: '#E6ECF5', text2: '#B8C4D6', muted: '#93A4BC', faint: '#7587A0', accent: '#8FD8C0', accentText: '#101C2E', selRow: '#173338', warn: '#F0B56A', danger: '#F29A9A' },
  light: { bg: '#F7F7F5', panel: '#FFFFFF', line: '#E9E9E5', border: '#E2E2DE', border2: '#D6D7D2', border3: '#BFC0BB', chip: '#ECECE8', bar: '#FFFFFF', ph: '#EDEDE9', text: '#16171A', text2: '#3E4146', muted: '#62656B', faint: '#6F7278', accent: '#24785A', accentText: '#FFFFFF', selRow: '#E3F2EC', warn: '#A85A0A', danger: '#B3261E' }
};

export const THEMES = [
  { id: 'dark', name: 'Oscuro' },
  { id: 'navy', name: 'Marino' },
  { id: 'light', name: 'Claro' },
  { id: 'win', name: 'Color de Windows' }
];

export function palette(theme, accent = '#0067C0') {
  if (theme !== 'win') return BASE[theme] || BASE.dark;
  const k = (t, a) => mix(accent, t, a);
  return {
    bg: k('#000000', 0.82), panel: k('#000000', 0.74), line: k('#000000', 0.68), border: k('#000000', 0.62), border2: k('#000000', 0.56),
    border3: k('#000000', 0.45), chip: k('#000000', 0.7), bar: k('#000000', 0.86), ph: k('#000000', 0.66), text: '#F3F3F3',
    text2: k('#FFFFFF', 0.78), muted: k('#FFFFFF', 0.62), faint: k('#FFFFFF', 0.5), accent: k('#FFFFFF', 0.35), accentText: k('#000000', 0.82),
    selRow: k('#000000', 0.66), warn: '#F0B56A', danger: '#F29A9A'
  };
}

// Reflejos (color de acento). Automático = color de énfasis de Windows.
export const ACCENTS = [
  { id: 'auto', name: 'Automático', note: 'Énfasis de Windows' },
  { id: 'menta', name: 'Menta', hex: '#9FE3C6' },
  { id: 'ambar', name: 'Ámbar', hex: '#E5A00D' },
  { id: 'lavanda', name: 'Lavanda', hex: '#C4B5FD' },
  { id: 'cielo', name: 'Cielo', hex: '#6CB6FF' }
];

export function parseHex(v) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(v || '').trim());
  return m ? '#' + m[1].toUpperCase() : null;
}

export function luminance(h) {
  return hx(h).reduce((acc, v, i) => {
    const c = v / 255;
    const l = c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    return acc + l * [0.2126, 0.7152, 0.0722][i];
  }, 0);
}

// Aclara (fondo oscuro) u oscurece (tema claro) hasta que el acento se lea bien.
export function readableAccent(h, light) {
  let c = h;
  for (let i = 0; i < 20; i++) {
    const L = luminance(c);
    if (light ? L <= 0.18 : L >= 0.25) break;
    c = mix(c, light ? '#000000' : '#FFFFFF', 0.08);
  }
  return c.toUpperCase();
}

export function autoAccent(system) {
  return readableAccent(mix(system || '#0067C0', '#FFFFFF', 0.35), false);
}

export function resolveAccent(mode, hex, system) {
  if (mode === 'custom') return parseHex(hex) || system || '#0067C0';
  const pre = ACCENTS.find((a) => a.id === mode && a.hex);
  return pre ? pre.hex : system || '#0067C0';
}

export function applyTheme(theme, sysAccent, mode = 'auto', hex = '') {
  const p = { ...palette(theme, sysAccent) };
  const light = theme === 'light';
  let acc = resolveAccent(mode, hex, sysAccent);
  // El énfasis de Windows suele ser oscuro: en temas oscuros se usa su tono claro, como hace Windows.
  if (!light && (mode === 'auto' || (mode === 'custom' && !parseHex(hex)))) acc = mix(acc, '#FFFFFF', 0.35);
  acc = readableAccent(acc, light);
  p.accent = acc;
  p.accentText = light ? '#FFFFFF' : '#0E0F11';
  p.selRow = mix(p.bg, acc, light ? 0.14 : 0.1);
  const root = document.documentElement;
  for (const [key, val] of Object.entries(p)) root.style.setProperty(`--${key}`, val);
  root.style.colorScheme = light ? 'light' : 'dark';
  root.dataset.theme = theme;
  return p;
}
