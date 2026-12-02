import { useState } from 'react';
import { coverUrl, fmtTime } from '../util.js';

// Lista de la cola, compartida por la ventana principal y el mini.
// items: [{ id, title, artist, coverId, coverRev, duration }]; `offset` es la posición
// absoluta en la cola del primer elemento; `current` la de la pista que suena.
// Doble clic (o Enter) salta; se arrastra para reordenar; × quita.
export default function QueueList({ items, offset = 0, current = -1, onJump, onMove, onRemove, compact = false, empty = 'La cola está vacía.', filtered = false }) {
  const [drag, setDrag] = useState(null); // posición absoluta que se arrastra
  const [over, setOver] = useState(null);
  if (!items.length) return <div className="qempty">{empty}</div>;
  const drop = (to) => {
    if (drag != null && to != null && drag !== to) onMove(drag, to);
    setDrag(null);
    setOver(null);
  };
  return (
    <ol className={`qlist ${compact ? 'compact' : ''}`} aria-label="Cola de reproducción">
      {items.map((t, k) => {
        // Con filtro, cada elemento trae su posición real (`i`) y no se arrastra.
        const i = t.i ?? offset + k;
        const cover = coverUrl(t.coverId, t.coverRev);
        return (
          <li
            key={`${t.id}:${i}`}
            className={`qrow ${i === current ? 'playing' : ''} ${i < current ? 'past' : ''} ${over === i ? (drag < i ? 'over-after' : 'over-before') : ''} ${drag === i ? 'dragging' : ''}`}
            draggable={!filtered}
            onDragStart={(e) => {
              setDrag(i);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', String(i));
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (over !== i) setOver(i);
            }}
            onDragLeave={() => over === i && setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              drop(i);
            }}
            onDragEnd={() => {
              setDrag(null);
              setOver(null);
            }}
            onDoubleClick={() => onJump(i)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onJump(i);
              else if (e.key === 'Delete') onRemove(i);
              else if (!filtered && e.altKey && e.key === 'ArrowUp' && i > 0) onMove(i, i - 1);
              else if (!filtered && e.altKey && e.key === 'ArrowDown') onMove(i, i + 1);
            }}
            tabIndex={0}
            title={filtered ? 'Doble clic para reproducir' : 'Doble clic para reproducir · arrastra para reordenar'}
          >
            <span className="qgrip" aria-hidden="true">{filtered ? '' : '⋮⋮'}</span>
            {!compact && <span className="qcover">{cover ? <img src={cover} alt="" draggable={false} /> : null}</span>}
            <span className="qtext">
              <span className="qt1">{t.title}</span>
              <span className="qt2">{t.artist}</span>
            </span>
            <span className="qdur">{fmtTime(t.duration)}</span>
            <button className="qx" onClick={(e) => { e.stopPropagation(); onRemove(i); }} aria-label={`Quitar ${t.title}`} title="Quitar de la cola">×</button>
          </li>
        );
      })}
    </ol>
  );
}

// Campo en línea para poner nombre (en lugar de prompt(), que Electron no tiene).
export function NameField({ placeholder = 'Nombre de la lista', initial = '', submit, cancel, label = 'Guardar' }) {
  const [v, setV] = useState(initial);
  const ok = () => v.trim() && submit(v.trim());
  return (
    <div className="qname">
      <input
        autoFocus
        value={v}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') ok();
          else if (e.key === 'Escape') cancel();
        }}
        aria-label={placeholder}
      />
      <button className="qbtn solid" onClick={ok} disabled={!v.trim()}>{label}</button>
      <button className="qbtn" onClick={cancel}>Cancelar</button>
    </div>
  );
}
