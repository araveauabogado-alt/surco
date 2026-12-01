import { createContext, useContext, useState } from 'react';
import { coverUrl } from '../util.js';
import { Disc } from '../icons.jsx';

// Revisión y color promedio de cada carátula, que llegan desde el proceso principal.
export const CoverMeta = createContext({});

// thumb: miniatura liviana (cuadrículas, listas); sin thumb: imagen completa.
export default function Cover({ id, className = 'cover', style, label, thumb = true }) {
  const meta = useContext(CoverMeta)[id];
  const [state, setState] = useState('loading'); // loading | ok | broken
  const src = id ? coverUrl(id, meta?.rev, thumb) : null;
  const bg = meta?.color || undefined;
  return (
    <div className={className} style={{ ...style, background: bg }}>
      {src && state !== 'broken' ? (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className={state === 'ok' ? 'shown' : ''}
          onLoad={() => setState('ok')}
          onError={() => setState('broken')}
        />
      ) : (
        label || <Disc />
      )}
    </div>
  );
}
