import { useMemo } from 'react';
import Cover from '../components/Cover.jsx';

export default function Artists({ albums, pick }) {
  const list = useMemo(() => {
    const m = new Map();
    for (const a of albums) {
      const e = m.get(a.artist) || { name: a.artist, albums: 0, tracks: 0, coverId: null };
      e.albums++;
      e.tracks += a.tracks.length;
      e.coverId = e.coverId || a.coverId;
      m.set(a.artist, e);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [albums]);
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
      {list.map((a) => (
        <button key={a.name} className="album" onClick={() => pick(a.name)}>
          <Cover id={a.coverId} style={{ borderRadius: '50%' }} />
          <span className="meta1" style={{ textAlign: 'center' }}>{a.name}</span>
          <span className="meta2" style={{ textAlign: 'center' }}>{a.albums} {a.albums === 1 ? 'álbum' : 'álbumes'} · {a.tracks} pistas</span>
        </button>
      ))}
    </div>
  );
}
