import { useEffect, useRef, useState } from 'react';
import { NameField } from './QueueList.jsx';

// Botón «Agregar a…»: a la cola (a continuación / al final), a una lista guardada o a
// una lista nueva. Se usa en el álbum y en Edición masiva.
export default function AddMenu({ ids, api, player, playlists, small = false, label = 'Agregar a…' }) {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [msg, setMsg] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && (setOpen(false), setNaming(false));
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const done = (text) => {
    setOpen(false);
    setNaming(false);
    setMsg(text);
    setTimeout(() => setMsg(null), 2200);
  };
  const n = ids.length;
  const what = n === 1 ? '1 pista' : `${n} pistas`;
  return (
    <span className="addmenu" ref={ref}>
      <button className={`btn ${small ? 'small' : ''}`} onClick={() => setOpen((o) => !o)} disabled={!n} aria-haspopup="menu" aria-expanded={open}>
        {label}
      </button>
      {msg && <span className="addmsg" role="status">{msg}</span>}
      {open && (
        <div className="menu" role="menu">
          <button role="menuitem" onClick={() => { player.enqueue(ids, 'next'); done(`${what} a continuación`); }}>A continuación en la cola</button>
          <button role="menuitem" onClick={() => { player.enqueue(ids, 'end'); done(`${what} al final de la cola`); }}>Al final de la cola</button>
          <div className="menusep" />
          {playlists.map((l) => (
            <button key={l.id} role="menuitem" onClick={async () => { await api.addToPlaylist(l.id, ids); done(`${what} → ${l.name}`); }}>
              {l.name} <span className="dim">· {l.ids.length}</span>
            </button>
          ))}
          {naming ? (
            <NameField submit={async (name) => { await api.createPlaylist(name, ids); done(`Lista «${name}» creada`); }} cancel={() => setNaming(false)} label="Crear" />
          ) : (
            <button role="menuitem" onClick={() => setNaming(true)}>Nueva lista…</button>
          )}
        </div>
      )}
    </span>
  );
}
