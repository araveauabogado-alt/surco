import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitGenres, genreKey, collectGenres, buildGroups, planOf, toMta, ruleRegex } from '../src/genres.js';

test('separa géneros múltiples, nunca por «・»', () => {
  assert.deepEqual(splitGenres('Hip Hop; Jazz'), ['Hip Hop', 'Jazz']);
  assert.deepEqual(splitGenres('Rock/Pop'), ['Rock', 'Pop']);
  assert.deepEqual(splitGenres('アニメ、ゲーム'), ['アニメ', 'ゲーム']);
  assert.deepEqual(splitGenres('ロック／ポップ'), ['ロック', 'ポップ']);
  assert.deepEqual(splitGenres('Soul\\\\Funk'), ['Soul', 'Funk']);
  assert.deepEqual(splitGenres('ゆらゆら帝国・ロック'), ['ゆらゆら帝国・ロック']);
  assert.deepEqual(splitGenres(''), []);
  assert.deepEqual(splitGenres('Jazz;Jazz'), ['Jazz']);
});

test('agrupa variantes (mayúsculas, guiones, &, ancho completo, japonés)', () => {
  const same = (list) => assert.equal(new Set(list.map(genreKey)).size, 1, list.join(' | '));
  same(['Hip-Hop', 'Hip Hop', 'HipHop', 'hip hop', 'ＨＩＰ－ＨＯＰ', 'ヒップホップ']);
  same(['R&B', 'RnB', 'R and B', "R'n'B", 'Rhythm & Blues']);
  same(['J-Pop', 'JPOP', 'Jポップ', 'Ｊポップ', 'j pop']);
  same(['Soundtrack', 'OST', 'Sound Track', 'サウンドトラック', 'サントラ']);
  same(['Electrónica', 'Electronica', 'エレクトロニカ']);
  same(['Drum & Bass', "Drum'n'Bass", 'DnB']);
  assert.notEqual(genreKey('Jazz'), genreKey('Acid Jazz'));
  assert.notEqual(genreKey('Pop'), genreKey('J-Pop'));
});

const tracks = [
  { id: 1, genre: 'Hip Hop', alb: 'a' },
  { id: 2, genre: 'Hip-Hop', alb: 'b' },
  { id: 3, genre: 'Hip-Hop', alb: 'b' },
  { id: 4, genre: 'Hip-Hop; Jazz', alb: 'c' },
  { id: 5, genre: 'Jポップ', alb: 'd' },
  { id: 6, genre: 'J-Pop', alb: 'e' },
  { id: 7, genre: 'J-Pop', alb: 'e' },
  { id: 8, genre: 'Boom Bap', alb: 'f' }
];
const entries = collectGenres(tracks, (t) => t.alb);

test('forma sugerida = la más usada; plan de cambios', () => {
  const groups = buildGroups(entries);
  const hh = groups.find((g) => g.id === 'hiphop');
  assert.equal(hh.canon, 'Hip-Hop');
  assert.equal(hh.tracks, 4);
  assert.equal(hh.albums.size, 3);
  assert.deepEqual(planOf(groups).map((p) => [p.from, p.to, p.tracks.length]), [['Jポップ', 'J-Pop', 1], ['Hip Hop', 'Hip-Hop', 1]].sort((a, b) => a[1].localeCompare(b[1])));
});

test('control manual: forma propia, sacar del grupo, unir grupos', () => {
  let rules = { canon: { hiphop: 'Hip Hop' }, detach: {}, merge: {}, ok: {} };
  let plan = planOf(buildGroups(entries, rules));
  assert.deepEqual(plan.find((p) => p.to === 'Hip Hop').tracks, [2, 3, 4]);

  rules = { canon: {}, detach: { 'Jポップ': true }, merge: {}, ok: {} };
  plan = planOf(buildGroups(entries, rules));
  assert.ok(!plan.some((p) => p.from === 'Jポップ'), 'Jポップ queda aparte');

  rules = { canon: { hiphop: 'Hip-Hop' }, detach: {}, merge: { boombap: 'hiphop' }, ok: {} };
  plan = planOf(buildGroups(entries, rules));
  assert.deepEqual(plan.find((p) => p.from === 'Boom Bap'), { from: 'Boom Bap', to: 'Hip-Hop', tracks: [8] });
});

test('acción de Mp3tag: formato verificado y reemplazo exacto', () => {
  const plan = [{ from: 'Hip Hop', to: 'Hip-Hop', tracks: [1] }, { from: 'Jポップ', to: 'J-Pop', tracks: [5] }, { from: 'R&B (Old)', to: '80s R&B', tracks: [9] }];
  const mta = toMta(plan);
  assert.ok(mta.startsWith('﻿[#0]\r\nT=4\r\nF=GENRE\r\n1='));
  assert.ok(!/^[123]=.*=/m.test(mta.replace(/^﻿/, '')), 'sin «=» dentro de los valores');
  assert.ok(mta.includes('\\u003d'));
  assert.ok(mta.includes('2=$1Hip-Hop\r\n3=1'));
  assert.ok(mta.includes('2=${1}80s R&B'));
  assert.ok(mta.includes('Jポップ'));

  // La misma expresión (sin el escape del archivo) sobre valores reales:
  const apply = (s, p) => s.replace(new RegExp(ruleRegex(p.from), 'g'), (m, pre) => pre + p.to);
  assert.equal(apply('Hip Hop', plan[0]), 'Hip-Hop');
  assert.equal(apply('Jazz; Hip Hop', plan[0]), 'Jazz; Hip-Hop');
  assert.equal(apply('Hip Hop Soul', plan[0]), 'Hip Hop Soul');
  assert.equal(apply('hip hop', plan[0]), 'hip hop');
  assert.equal(apply('Jポップ/ロック', plan[1]), 'J-Pop/ロック');
  assert.equal(apply('R&B (Old)', plan[2]), '80s R&B');
});
