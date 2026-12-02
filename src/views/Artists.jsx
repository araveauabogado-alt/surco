import { useMemo } from 'react';
import Cover from '../components/Cover.jsx';
import VirtualGrid from '../components/VirtualGrid.jsx';
import { compareText } from '../util.js';

export default function Artists({ albums, pick }) {
  const list = useMemo(() => {
    const m = new Map();
    for (const a of albums) {
      const e = m.get(a.artist) || { name: a.artist, sort: a.sortArtist, albums: 0, tracks: 0, coverId: null };
      e.albums++;
      e.tracks += a.tracks.length;
      e.coverId = e.coverId || a.coverId;
      e.sort = e.sort || a.sortArtist;
      m.set(a.artist, e);
    }
    return [...m.values()].sort((a, b) => compareText(a.sort || a.name, b.sort || b.name));
  }, [albums]);
  return (
    <VirtualGrid
      items={list}
      minCol={150}
      extra={52}
      keyOf={(a) => a.name}
      render={(a) => (
        <button className="album" onClick={() => pick(a.name)} style={{ width: '100%' }}>
          <Cover id={a.coverId} style={{ borderRadius: '50%' }} />
          <span className="meta1" style={{ textAlign: 'center' }}>{a.name}</span>
          <span className="meta2" style={{ textAlign: 'center' }}>{a.albums} {a.albums === 1 ? 'álbum' : 'álbumes'} · {a.tracks} pistas</span>
        </button>
      )}
    />
  );
}
