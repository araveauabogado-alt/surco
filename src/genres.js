// Análisis de géneros (solo diagnóstico). Surco no escribe etiquetas: agrupa las
// variantes de un mismo género, deja decidir a mano la forma correcta y arma un
// plan que se aplica fuera, con una acción de Mp3tag (.mta) o una lista de rutas.

// Separadores de géneros múltiples dentro de un mismo campo. Nunca «・» (es parte
// de nombres japoneses). «\\» es como Mp3tag muestra los valores múltiples.
const SEP_RE = /\s*(?:[;；/／,，、|｜]|\\\\)\s*/u;
const SEP_CLASS = '(?:[;；/／,，、|｜]|\\\\\\\\)';

export function splitGenres(raw) {
  if (!raw) return [];
  const out = [];
  for (const p of String(raw).split(SEP_RE)) {
    const v = p.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

// Nombres japoneses (y sinónimos) de géneros comunes, ya normalizados.
const ALIAS = new Map(Object.entries({
  jポップ: 'jpop', ジェイポップ: 'jpop', jpop: 'jpop',
  ポップ: 'pop', ポップス: 'pop', pops: 'pop',
  ロック: 'rock', jロック: 'jrock',
  ジャズ: 'jazz',
  ヒップホップ: 'hiphop',
  アニメ: 'anime', アニソン: 'anime', アニメソング: 'anime',
  エレクトロニカ: 'electronica', エレクトロニック: 'electronic', テクノ: 'techno', ハウス: 'house',
  クラシック: 'classical', classic: 'classical',
  ソウル: 'soul', ファンク: 'funk', レゲエ: 'reggae', ブルース: 'blues', フォーク: 'folk',
  アンビエント: 'ambient', ディスコ: 'disco', ラップ: 'rap',
  歌謡曲: 'kayokyoku', kayou: 'kayokyoku', kayokyoku: 'kayokyoku', 演歌: 'enka',
  サウンドトラック: 'soundtrack', サントラ: 'soundtrack', ost: 'soundtrack', originalsoundtrack: 'soundtrack', soundtracks: 'soundtrack',
  シティポップ: 'citypop',
  rnb: 'randb', rhythmandblues: 'randb', rhythmnblues: 'randb',
  drumnbass: 'drumandbass', dnb: 'drumandbass',
  electronical: 'electronica'
}));

// Clave de comparación: ancho completo → normal, minúsculas, sin tildes latinas,
// «&»/«and»/«'n'» iguales, sin espacios, guiones ni puntuación.
export function genreKey(v) {
  let s = String(v || '').normalize('NFKC').toLowerCase();
  s = s.normalize('NFKD').replace(/[̀-ͯ]/g, '').normalize('NFC');
  s = s.replace(/\s*&\s*/g, ' and ').replace(/\s+'?n'?\s+/g, ' and ').replace(/\bn\b/g, 'and');
  s = s.replace(/[^\p{L}\p{N}]/gu, '');
  return ALIAS.get(s) || s;
}

// Recorre las pistas y junta por valor: { value, key, tracks: [ids], albums: Set }.
export function collectGenres(tracks, albumKeyOf) {
  const byValue = new Map();
  for (const t of tracks) {
    for (const v of splitGenres(t.genre)) {
      let e = byValue.get(v);
      if (!e) byValue.set(v, (e = { value: v, key: genreKey(v), tracks: [], albums: new Set() }));
      e.tracks.push(t.id);
      e.albums.add(albumKeyOf(t));
    }
  }
  return [...byValue.values()];
}

// Decisiones del usuario (se guardan en Ajustes, nunca en los archivos):
//   canon:  { [grupo]: 'Forma correcta' }
//   detach: { [valor]: true }      → el valor queda en un grupo propio
//   merge:  { [grupo]: 'otroGrupo' } → unir a mano dos grupos
//   ok:     { [grupo]: true }        → revisado
export const EMPTY_RULES = { canon: {}, detach: {}, merge: {}, ok: {} };

const groupOf = (e, rules) => (rules.detach?.[e.value] ? `=${e.value}` : e.key);

function resolveMerge(g, rules) {
  const seen = new Set();
  while (rules.merge?.[g] && !seen.has(g)) {
    seen.add(g);
    g = rules.merge[g];
  }
  return g;
}

// Grupos finales con su forma correcta y la lista de cambios.
export function buildGroups(entries, rules = EMPTY_RULES) {
  const groups = new Map();
  for (const e of entries) {
    const g = resolveMerge(groupOf(e, rules), rules);
    let G = groups.get(g);
    if (!G) groups.set(g, (G = { id: g, members: [], tracks: 0, albums: new Set() }));
    G.members.push(e);
    G.tracks += e.tracks.length;
    for (const a of e.albums) G.albums.add(a);
  }
  for (const G of groups.values()) {
    G.members.sort((a, b) => b.tracks.length - a.tracks.length || a.value.localeCompare(b.value));
    G.suggested = G.members[0].value;
    G.canon = rules.canon?.[G.id] || G.suggested;
    G.custom = !!rules.canon?.[G.id];
    G.changes = G.members.filter((m) => m.value !== G.canon);
    G.pending = G.changes.reduce((n, m) => n + m.tracks.length, 0);
    G.ok = !!rules.ok?.[G.id];
  }
  return [...groups.values()];
}

// Plan de cambios: [{ from, to, tracks: [ids] }]
export function planOf(groups) {
  const plan = [];
  for (const G of groups) for (const m of G.changes) plan.push({ from: m.value, to: G.canon, tracks: m.tracks });
  return plan.sort((a, b) => a.to.localeCompare(b.to) || a.from.localeCompare(b.from));
}

// ---- Acción de Mp3tag (.mta) --------------------------------------------------
// Formato verificado en Mp3tag 3.27a: texto UTF-8 con BOM y CRLF, una sección
// [#n] por acción; T=4 = «Reemplazar por la expresión regular»; F = campo;
// 1 = expresión; 2 = reemplazo; 3=1 distingue mayúsculas. Las barras invertidas
// van duplicadas y el «=» se escribe = (si no, Mp3tag corta el valor).
const RE_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const mtaValue = (s) => s.replace(/\\/g, '\\\\').replace(/=/g, '\\u003d');

export function ruleRegex(from) {
  // Solo el género exacto, al inicio o tras un separador, y seguido de otro separador o el final.
  return `(^|${SEP_CLASS}\\s*)${from.replace(RE_SPECIAL, '\\$&')}(?=\\s*${SEP_CLASS}|$)`;
}
// Si la forma correcta empieza con un dígito («80s»), ${1} evita que se lea como $18.
const ruleReplacement = (to) => (/^\d/.test(to) ? '${1}' : '$1') + to.replace(/\$/g, '$$$$');

export function toMta(plan) {
  const parts = plan.map((p, i) => [
    `[#${i}]`,
    'T=4',
    'F=GENRE',
    `1=${mtaValue(ruleRegex(p.from))}`,
    `2=${mtaValue(ruleReplacement(p.to))}`,
    '3=1',
    ''
  ].join('\r\n'));
  return '﻿' + parts.join('\r\n');
}

// Lista legible del plan, con rutas, para revisar o hacerlo a mano.
export function toPlanText(plan, pathOf) {
  const lines = ['Surco · Homologar géneros', `${plan.length} cambios`, ''];
  for (const p of plan) {
    lines.push(`«${p.from}» → «${p.to}» (${p.tracks.length} pistas)`);
    for (const id of p.tracks) lines.push(`  ${pathOf(id) || id}`);
    lines.push('');
  }
  return lines.join('\r\n');
}
