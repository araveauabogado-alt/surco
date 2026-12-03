import { useMemo, useState } from 'react';
import Cover from '../components/Cover.jsx';
import { compareText, nf } from '../util.js';

// Detección de datos faltantes (solo lectura). Surco ya no escribe etiquetas:
// esta vista muestra qué falta para corregirlo con otra herramienta (o en Plex).
export const FIELDS = [
  ['year', 'Año', (t) => !t.year],
  ['genre', 'Género', (t) => !t.genre],
  ['artist', 'Artista', (t) => !t.artist],
  ['album', 'Álbum', (t) => !t.album],
  ['trackNo', 'N.º de pista', (t) => !t.trackNo],
];

export function missingOf(album) {
  const miss = [];
  for (const [k, , test] of FIELDS) {
    const n = album.tracks.filter(test).length;
    if (n) miss.push({ k, n });
  }
  if (!album.coverId) miss.push({ k: 'cover', n: album.tracks.length });
  return miss;
}

const LABEL = Object.fromEntries([...FIELDS.map(([k, l]) => [k, l]), ['cover', 'Carátula']]);

export default function Missing({ albums, openAlbum, showInFolder }) {
  const [field, setField] = useState('all');
  const rows = useMemo(() => {
    const out = [];
    for (const a of albums) {
      const miss = missingOf(a);
      if (miss.length) out.push({ a, miss });
    }
    return out.sort((x, y) => compareText(x.a.artist, y.a.artist) || compareText(x.a.title, y.a.title));
  }, [albums]);
  const counts = useMemo(() => {
    const c = {};
    for (const r of rows) for (const m of r.miss) c[m.k] = (c[m.k] || 0) + 1;
    return c;
  }, [rows]);
  const visible = field === 'all' ? rows : rows.filter((r) => r.miss.some((m) => m.k === field));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0 }}>
      <span className="note">
        Álbumes con etiquetas incompletas. Surco solo los detecta: corrígelos con tu editor de etiquetas y Surco los quitará de la lista al releer la carpeta.
      </span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className={`chip ${field === 'all' ? 'on' : ''}`} onClick={() => setField('all')}>Todos ({nf.format(rows.length)})</button>
        {Object.keys(LABEL).filter((k) => counts[k]).map((k) => (
          <button key={k} className={`chip ${field === k ? 'on' : ''}`} onClick={() => setField(k)}>
            {LABEL[k]} ({nf.format(counts[k])})
          </button>
        ))}
      </div>
      {!rows.length ? (
        <span className="note">No falta nada: todas las pistas tienen año, género, artista, álbum y n.º de pista, y todos los álbumes tienen carátula.</span>
      ) : (
        <div className="tablewrap" style={{ flex: 1, overflow: 'auto' }}>
          {visible.map(({ a, miss }) => (
            <div key={a.key} className="trow" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 56px', gridTemplateColumns: '44px minmax(0,1.2fr) minmax(0,1fr) auto', alignItems: 'center', minHeight: 56 }}>
              <Cover id={a.coverId} className="qcover" style={{ width: 40, height: 40 }} />
              <button className="linkish" onClick={() => openAlbum(a.key)} style={{ textAlign: 'left', minWidth: 0 }} title="Abrir álbum">
                <span style={{ display: 'block', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.title}</span>
                <span className="dim" style={{ display: 'block', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.artist} · {nf.format(a.tracks.length)} pistas</span>
              </button>
              <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {miss.map((m) => (
                  <span key={m.k} className="afbadge warn" title={m.k === 'cover' ? 'Sin carátula' : `${m.n} de ${a.tracks.length} pistas`}>
                    {LABEL[m.k]}{m.k !== 'cover' && m.n < a.tracks.length ? ` ${m.n}/${a.tracks.length}` : ''}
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
