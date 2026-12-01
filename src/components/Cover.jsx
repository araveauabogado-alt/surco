import { useState } from 'react';
import { coverUrl } from '../util.js';
import { Disc } from '../icons.jsx';

export default function Cover({ id, className = 'cover', style, label }) {
  const [broken, setBroken] = useState(false);
  const src = coverUrl(id);
  return (
    <div className={className} style={style}>
      {src && !broken ? <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} /> : label || <Disc />}
    </div>
  );
}
