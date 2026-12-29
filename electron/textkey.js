// Normalización de texto común para comparar nombres (también en japonés).
// NFKD unifica ancho completo y medio ancho (ＡＢＣ→abc, ｶﾀｶﾅ→カタカナ, （）→()),
// se quitan solo los diacríticos latinos (U+0300–036F) y NFC recompone el
// dakuten/handakuten (が, ぱ), que NFKD separa en U+3099/U+309A.
export const fold = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC')
    .toLowerCase();

// Todo lo que no sea letra o número (de cualquier escritura) → separador.
export const NON_WORD = /[^\p{L}\p{N}]+/gu;

// Etiquetas escritas en Windows-1252 pero marcadas como Latin-1: el apóstrofo ’ (byte
// 0x92), las comillas “ ”, la raya –, los puntos suspensivos … quedan como caracteres de
// control U+0080–U+009F, que se ven como un cuadro. Aquí vuelven a ser el signo original.
// Los cinco códigos sin signo en Windows-1252 (81, 8D, 8F, 90, 9D) se dejan como están.
const CP1252 = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž',
  0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ'
};
export const fixControls = (s) => (typeof s === 'string' ? s.replace(/[\u0080-\u009F]/g, (ch) => CP1252[ch.charCodeAt(0)] || ch) : s);
