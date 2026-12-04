import { useMemo, useState } from 'react';
import Cover from '../components/Cover.jsx';
import { compareText, nf } from '../util.js';
import { splitGenres } from '../genres.js';

// Análisis › Resumen: estado global de los metadatos (solo lectura).
const FIELDS = [
  ['year', 'Año', (t) => !!t.year],
  ['genre', 'Género', (t) => !!t.genre],
  ['albumArtist', 'Artista del álbum', (t) => !!t.albumArtist],
  ['trackNo', 'N.º de pista', (t) => !!t.trackNo],
  ['rg', 'ReplayGain', (t) => t.replayGainTrack != null || t.replayGainAlbum != null]
];

const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 100);
const fmtPct = (p) => `${String(p).replace('.', ',')} %`;

export function mixedOf(album) {
  const genres = new Set(album.tracks.map((t) => splitGenres(t.genre).join('; ')).filter(Boolean));
  const years = new Set(album.tracks.map((t) => t.year).filter(Boolean));
  const aas = new Set(album.tracks.map((t) => t.albumArtist).filter(Boolean));
  const out = [];
  if (genres.size > 1) out.push({ k: 'genre', n: genres.size, label: `${genres.size} géneros`, values: [...genres] });
  if (years.size > 1) out.push({ k: 'year', n: years.size, label: `${years.size} años`, values: [...years].sort() });
  if (aas.size > 1) out.push({ k: 'albumArtist', n: aas.size, label: `${aas.size} artistas del álbum`, values: [...aas] });
  return out;
}

export default function Analysis({ tracks, albums, go, openAlbum, showInFolder }) {
  const coverage = useMemo(() => {
    const rows = FIELDS.map(([k, label, has]) => {
      const n = tracks.filter(has).length;
      return { k, label, n, missing: tracks.length - n, p: pct(n, tracks.length), unit: 'pistas' };
    });
    const withCover = albums.filter((a) => a.coverId).length;
    rows.push({ k: 'cover', label: 'Carátula', n: withCover, missing: albums.length - withCover, p: pct(withCover, albums.length), unit: 'álbumes' });
    return rows;
  }, [tracks, albums]);

  const mixed = useMemo(() => {
    const out = [];
    for (const a of albums) {
      const m = mixedOf(a);
      if (m.length) out.push({ a, m });
    }
    return out.sort((x, y) => compareText(x.a.artist, y.a.artist) || compareText(x.a.title, y.a.title));
  }, [albums]);
  const [kind, setKind] = useState('all');
  const counts = useMemo(() => {
    const c = {};
    for (const r of mixed) for (const x of r.m) c[x.k] = (c[x.k] || 0) + 1;
    return c;
  }, [mixed]);
  const visible = kind === 'all' ? mixed : mixed.filter((r) => r.m.some((x) => x.k === kind));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: 0, flex: 1 }}>
      <span className="note">Estado de las etiquetas de toda la biblioteca. Surco solo analiza: las correcciones se hacen con Mp3tag y se ven aquí al releer.</span>
      <div className="an-grid">
        {coverage.map((c) => (
          <div key={c.k} className="an-card">
            <span className="dim" style={{ fontSize: 12 }}>{c.label}</span>
            <strong style={{ fontSize: 22 }}>{fmtPct(c.p)}</strong>
            <div className="an-bar"><div style={{ width: c.p + '%' }} /></div>
            <span className="dim" style={{ fontSize: 11 }}>{c.missing ? `Faltan ${nf.format(c.missing)} ${c.unit}` : 'Completo'}</span>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn small" onClick={() => go('genres')}>Homologar géneros…</button>
        <button className="btn small" onClick={() => go('missing')}>Ver datos faltantes…</button>
      </div>
      <h2 style={{ margin: '4px 0 0', fontSize: 15 }}>Álbumes con valores mezclados</h2>
      <span className="note" style={{ marginTop: -8 }}>Pistas de un mismo álbum con distinto género, año o artista del álbum (a veces es correcto, como en recopilaciones).</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className={`chip ${kind === 'all' ? 'on' : ''}`} onClick={() => setKind('all')}>Todos ({nf.format(mixed.length)})</button>
        {[['genre', 'Género'], ['year', 'Año'], ['albumArtist', 'Artista del álbum']].filter(([k]) => counts[k]).map(([k, l]) => (
          <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{l} ({nf.format(counts[k])})</button>
        ))}
      </div>
      {!mixed.length ? (
        <span className="note">Ningún álbum mezcla géneros, años ni artistas del álbum.</span>
      ) : (
        <div className="tablewrap" style={{ flex: 1, overflow: 'auto', minHeight: 160 }}>
          {visible.map(({ a, m }) => (
            <div key={a.key} className="trow" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 56px', gridTemplateColumns: '44px minmax(0,1fr) minmax(0,1.2fr) auto', alignItems: 'center', minHeight: 56 }}>
              <Cover id={a.coverId} className="qcover" style={{ width: 40, height: 40 }} />
              <button className="linkish" onClick={() => openAlbum(a.key)} style={{ textAlign: 'left', minWidth: 0 }} title="Abrir álbum">
                <span style={{ display: 'block', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.title}</span>
                <span className="dim" style={{ display: 'block', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.artist} · {nf.format(a.tracks.length)} pistas</span>
              </button>
              <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                {m.filter((x) => kind === 'all' || x.k === kind).map((x) => (
                  <span key={x.k} className="afbadge warn" title={x.values.join(' | ')} style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {x.label}: {x.values.slice(0, 3).join(' | ')}{x.values.length > 3 ? '…' : ''}
                  </span>
                ))}
              </span>
              <button className="btn small" onClick={() => showInFolder(a.tracks[0].id)}>Mostrar en carpeta</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
