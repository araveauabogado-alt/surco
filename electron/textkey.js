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
