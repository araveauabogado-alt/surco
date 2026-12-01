import { useMemo, useState } from 'react';
import Cover from '../components/Cover.jsx';
import { Back, Play, Shuffle } from '../icons.jsx';
import { fmtBytes, fmtLong, fmtTime, groupAlbums, nf } from '../util.js';

// Clave para detectar el mismo artista escrito de otra forma:
// "LOS FAROS DEL SUR", "Faros del Sur", "Los  Faros del Sur." → "faros del sur"
export const artistKey = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^(the|los|las|la|el|les|le|die)\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const initials = (name) =>
  name
    .replace(/^(the|los|las|la|el)\s+/i, '')
    .split(/\s+/)
    .filter((w) => w && !/^(de|del|la|las|los|el|y|and|of|the)$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

export default function Artist({ name, tracks, plays, player, back, openAlbum, editTracks, writeTags }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const key = artistKey(name);

  const mine = useMemo(() => tracks.filter((t) => t.artist === name || t.albumArtist === name), [tracks, name]);
  const albums = useMemo(() => groupAlbums(mine).sort((a, b) => (b.year || 0) - (a.year || 0)), [mine]);
  const variants = useMemo(() => {
    const m = new Map();
    for (const t of tracks) {
      for (const v of [t.artist, t.albumArtist]) {
        if (v && v !== name && artistKey(v) === key) {
          if (!m.has(v)) m.set(v, new Set());
          m.get(v).add(t.id);
        }
      }
    }
    return [...m.entries()].map(([v, ids]) => ({ name: v, ids: [...ids] }));
  }, [tracks, name, key]);

  const top = useMemo(
    () => mine.filter((t) => plays[t.id]?.count).sort((a, b) => plays[b.id].count - plays[a.id].count).slice(0, 5),
    [mine, plays]
  );

  const count = (pred) => mine.filter(pred).length;
  const health = [
    ['Carátulas', count((t) => t.coverId)],
    ['Año', count((t) => t.year)],
    ['Género', count((t) => t.genre)],
    ['N.º de pista', count((t) => t.trackNo)],
    ['Artista del álbum', count((t) => t.albumArtist)]
  ];
  const incomplete = mine.filter((t) => !t.year || !t.genre || !t.trackNo || !t.albumArtist);

  const allIds = albums.flatMap((a) => a.tracks.map((t) => t.id));
  const duration = mine.reduce((s, t) => s + (t.duration || 0), 0);
  const bytes = mine.reduce((s, t) => s + (t.size || 0), 0);

  const unify = async () => {
    setBusy(true);
    setMsg(null);
    const variantNames = new Set(variants.map((v) => v.name));
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const items = [...new Set(variants.flatMap((v) => v.ids))].map((id) => {
      const t = byId.get(id);
      const changes = {};
      if (variantNames.has(t.artist)) changes.artist = name;
      if (variantNames.has(t.albumArtist)) changes.albumArtist = name;
      return { id, changes };
    });
    const res = await writeTags(items);
    setBusy(false);
    setMsg(res.failed.length ? `${res.ok.length} corregidas, ${res.failed.length} con error.` : `Listo: ${res.ok.length} ${res.ok.length === 1 ? "pista ahora dice" : "pistas ahora dicen"} «${name}».`);
  };

  if (!mine.length) {
    return (
      <>
        <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={back}><Back /> Artistas</button>
        <p className="dim">Este artista ya no tiene pistas en la biblioteca.</p>
      </>
    );
  }

  return (
    <>
      <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={back}><Back /> Artistas</button>
      <div className="albumhead">
        <div className="avatar" aria-hidden="true">{initials(name)}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 0 }}>
          <span className="kicker">Artista</span>
          <h1>{name}</h1>
          <span style={{ color: 'var(--text2)' }}>
            {albums.length} {albums.length === 1 ? 'álbum' : 'álbumes'} · {nf.format(mine.length)} pistas · {fmtLong(duration)} · {fmtBytes(bytes)}
          </span>
          <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn solid" onClick={() => player.playList(allIds, 0)}><Play size={16} /> Reproducir</button>
            <button className="btn" onClick={() => { player.setShuffle(true); player.playList(allIds, Math.floor(Math.random() * allIds.length)); }}><Shuffle /> Aleatorio</button>
            <button className="btn" onClick={() => editTracks(mine.map((t) => t.id))}>Editar todas sus pistas</button>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 36, flexWrap: 'wrap' }}>
        <section style={{ flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>Más escuchadas</h2>
          {top.length ? (
            top.map((t, i) => (
              <button key={t.id} className={`trow ${player.current?.id === t.id ? 'playing' : ''}`} style={{ gridTemplateColumns: '28px minmax(0,1fr) 90px 54px' }} onDoubleClick={() => player.playList(top.map((x) => x.id), i)} title="Doble clic para reproducir">
                <span className="num">{i + 1}</span>
                <span style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.title}</span>
                <span className="dim">{nf.format(plays[t.id].count)} reprod.</span>
                <span className="num" style={{ textAlign: 'right' }}>{fmtTime(t.duration)}</span>
              </button>
            ))
          ) : (
            <span className="note">Todavía no hay reproducciones de este artista. Se cuentan al pasar 30 segundos o la mitad de una pista.</span>
          )}
        </section>

        <section className="health">
          <h2 style={{ margin: 0, fontSize: 16 }}>Salud de metadatos</h2>
          {health.map(([label, n]) => (
            <div key={label} className="hrow">
              <span style={{ color: 'var(--text2)' }}>{label}</span>
              <span className={n === mine.length ? 'ok' : 'warnc'}>{nf.format(n)} / {nf.format(mine.length)}</span>
            </div>
          ))}
          <div className="hrow">
            <span style={{ color: 'var(--text2)' }}>Variantes del nombre</span>
            <span className={variants.length ? 'warnc' : 'ok'} style={{ textAlign: 'right' }}>
              {variants.length ? variants.map((v) => `«${v.name}»`).join(', ') : 'ninguna'}
            </span>
          </div>
          {variants.length > 0 && (
            <button className="btn small" disabled={busy} onClick={unify}>
              {busy ? 'Corrigiendo…' : (() => { const n = new Set(variants.flatMap((v) => v.ids)).size; return `Unificar como «${name}» (${nf.format(n)} ${n === 1 ? 'pista' : 'pistas'})`; })()}
            </button>
          )}
          {incomplete.length > 0 && <button className="btn small" onClick={() => editTracks(incomplete.map((t) => t.id))}>Completar datos de {nf.format(incomplete.length)} {incomplete.length === 1 ? 'pista' : 'pistas'}</button>}
          {msg && <span className="note" role="status">{msg}</span>}
        </section>
      </div>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Discografía en tu biblioteca</h2>
        <div className="grid">
          {albums.map((a) => (
            <button key={a.key} className="album" onClick={() => openAlbum(a.key)}>
              <Cover id={a.coverId} label={<span style={{ fontSize: 12 }}>Sin carátula</span>} />
              <span className="meta1">{a.title}</span>
              <span className="meta2">{a.year || 'Sin año'} · {a.tracks.length} pistas</span>
              <span className="fmt">{a.format}</span>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
