import { useMemo, useState } from 'react';
import Cover from '../components/Cover.jsx';

const SORTS = [
  ['recent', 'Recientes'],
  ['az', 'A–Z'],
  ['artist', 'Artista'],
  ['year', 'Año']
];

export default function Albums({ albums, openAlbum, artistFilter, clearArtist }) {
  const [sort, setSort] = useState('recent');
  const [hires, setHires] = useState(false);
  const list = useMemo(() => {
    let l = albums.filter((a) => (!hires || a.hires) && (!artistFilter || a.artist === artistFilter || a.tracks.some((t) => t.artist === artistFilter)));
    const by = {
      recent: (a, b) => b.added - a.added,
      az: (a, b) => a.title.localeCompare(b.title, 'es'),
      artist: (a, b) => a.artist.localeCompare(b.artist, 'es') || (a.year || 0) - (b.year || 0),
      year: (a, b) => (b.year || 0) - (a.year || 0)
    }[sort];
    return [...l].sort(by);
  }, [albums, sort, hires, artistFilter]);

  return (
    <>
      <div className="chips">
        {artistFilter && (
          <button className="chip on" onClick={clearArtist} title="Quitar filtro">{artistFilter} ✕</button>
        )}
        {SORTS.map(([k, label]) => (
          <button key={k} className={`chip ${sort === k ? 'on' : ''}`} onClick={() => setSort(k)}>{label}</button>
        ))}
        <button className={`chip ${hires ? 'on' : ''}`} onClick={() => setHires(!hires)} aria-pressed={hires}>Solo Hi-Res</button>
      </div>
      <div className="grid">
        {list.map((a) => (
          <button key={a.key} className="album" onClick={() => openAlbum(a.key)}>
            <Cover id={a.coverId} />
            <span className="meta1">{a.title}</span>
            <span className="meta2">{a.artist}{a.year ? ` · ${a.year}` : ''}</span>
            <span className="fmt">{a.format}</span>
          </button>
        ))}
      </div>
      {!list.length && <p className="dim">No hay álbumes que coincidan.</p>}
    </>
  );
}
