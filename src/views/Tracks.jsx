import { useEffect, useMemo, useRef, useState } from 'react';
import EditPanel from './EditPanel.jsx';
import { Folder } from '../icons.jsx';
import AddMenu from '../components/AddMenu.jsx';
import { VARIOUS, baseName, folderList, inFolder, isIncomplete, nf, compareText } from '../util.js';

const ROW = 36;
const COLS = [
  ['trackNo', '#'],
  ['title', 'Título'],
  ['artist', 'Artista'],
  ['albumArtist', 'Art. del álbum'],
  ['album', 'Álbum'],
  ['year', 'Año'],
  ['genre', 'Género'],
  ['format', 'Formato']
];

// Selector de carpeta: al elegir una, la lista se limita a sus pistas (con subcarpetas)
// y quedan todas seleccionadas para editarlas de una vez.
function FolderPicker({ tracks, roots, onPick }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const wrap = useRef(null);
  const folders = useMemo(() => (open ? folderList(tracks, roots) : []), [open, tracks, roots]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? folders.filter((f) => words.every((w) => f.label.toLowerCase().includes(w))) : folders;
  }, [folders, q]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="folderpick" ref={wrap}>
      <button className={`chip ${open ? 'on' : ''}`} onClick={() => { setOpen(!open); setQ(''); }} aria-haspopup="listbox" aria-expanded={open} title="Editar los metadatos de todas las pistas de una carpeta">
        <Folder /> Por carpeta…
      </button>
      {open && (
        <div className="folderpop">
          <input autoFocus placeholder="Buscar carpeta…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar carpeta" />
          <div className="folderlist" role="listbox" aria-label="Carpetas">
            {!shown.length && <span className="note" style={{ padding: 10 }}>Ninguna carpeta coincide.</span>}
            {shown.slice(0, 300).map((f) => (
              <button key={f.path} role="option" aria-selected={false} title={f.path} onClick={() => { setOpen(false); onPick(f.path); }}>
                <span className="mono">{f.label}</span>
                <span className="dim">{nf.format(f.count)}</span>
              </button>
            ))}
            {shown.length > 300 && <span className="note" style={{ padding: 10 }}>Hay {nf.format(shown.length - 300)} carpetas más: escribe para acotar.</span>}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Tracks({ tracks: allTracks, selection, setSelection, onSave, pickImage, play, roots, folder, pickFolder, addMenu }) {
  // Con una carpeta elegida, todo (filtros, conteos y lista) se limita a sus pistas.
  const tracks = useMemo(() => (folder ? allTracks.filter((t) => inFolder(t, folder)) : allTracks), [allTracks, folder]);
  const [filter, setFilter] = useState('all'); // all | incomplete | va
  const [bulkBusy, setBulkBusy] = useState(false);
  const needsVA = (t) => !t.albumArtist && (t.inferredVA || t.compilation);
  const onlyIncomplete = filter === 'incomplete';
  const [sort, setSort] = useState({ key: 'album', dir: 1 });
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(600);
  const body = useRef(null);
  const anchor = useRef(null);

  const rows = useMemo(() => {
    const l = filter === 'incomplete' ? tracks.filter(isIncomplete) : filter === 'va' ? tracks.filter(needsVA) : tracks;
    const k = sort.key;
    const val = (t) => (k === 'album' ? `${(t.albumArtist || t.artist || '').toLowerCase()}\u0000${(t.album || '').toLowerCase()}\u0000${String(t.discNo || 1).padStart(3, '0')}${String(t.trackNo || 999).padStart(4, '0')}` : t[k]);
    return [...l].sort((a, b) => {
      const A = val(a), B = val(b);
      if (typeof A === 'number' || typeof B === 'number') return ((A || 0) - (B || 0)) * sort.dir;
      return compareText(String(A || ''), String(B || '')) * sort.dir;
    });
  }, [tracks, filter, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selected = useMemo(() => rows.filter((t) => selection.has(t.id)), [rows, selection]);
  const first = Math.max(0, Math.floor(scroll / ROW) - 5);
  const last = Math.min(rows.length, Math.ceil((scroll + height) / ROW) + 5);

  const click = (e, t, i) => {
    const next = new Set(e.ctrlKey || e.metaKey ? selection : []);
    if (e.shiftKey && anchor.current != null) {
      const [a, b] = [anchor.current, i].sort((x, y) => x - y);
      if (!(e.ctrlKey || e.metaKey)) next.clear();
      for (let k = a; k <= b; k++) next.add(rows[k].id);
    } else {
      if ((e.ctrlKey || e.metaKey) && next.has(t.id)) next.delete(t.id);
      else next.add(t.id);
      anchor.current = i;
    }
    setSelection(next);
  };

  const toggleOne = (t, i) => {
    const next = new Set(selection);
    if (next.has(t.id)) next.delete(t.id);
    else next.add(t.id);
    anchor.current = i;
    setSelection(next);
  };

  const allSelected = rows.length > 0 && selected.length === rows.length;

  return (
    <div className="editlayout">
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="chips" style={{ alignItems: 'center' }}>
          <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>Todas ({nf.format(tracks.length)})</button>
          <button className={`chip ${filter === 'incomplete' ? 'on' : ''}`} onClick={() => setFilter('incomplete')}>Con datos incompletos ({nf.format(tracks.filter(isIncomplete).length)})</button>
          <button className={`chip ${filter === 'va' ? 'on' : ''}`} onClick={() => setFilter('va')} title="Álbumes que mezclan artistas pero no tienen «Artista del álbum»">
            Compilaciones sin artista del álbum ({nf.format(tracks.filter(needsVA).length)})
          </button>
          {filter === 'va' && rows.length > 0 && (
            <button
              className="btn small primary"
              disabled={bulkBusy}
              onClick={async () => {
                setBulkBusy(true);
                await onSave(rows.map((t) => ({ id: t.id, changes: { albumArtist: VARIOUS, compilation: '1' } })), undefined);
                setBulkBusy(false);
              }}
            >
              {bulkBusy ? 'Guardando…' : `Marcar las ${nf.format(rows.length)} como «${VARIOUS}»`}
            </button>
          )}
          <FolderPicker tracks={allTracks} roots={roots} onPick={pickFolder} />
          {addMenu && selected.length > 0 && <AddMenu small ids={selected.map((t) => t.id)} {...addMenu} label={`Agregar ${nf.format(selected.length)} a…`} />}
          <span className="dim" style={{ marginLeft: 'auto' }}>Clic, Ctrl+clic y Mayús+clic para seleccionar · doble clic reproduce</span>
        </div>
        {folder && (
          <div className="folderbar">
            <Folder />
            <span className="mono" title={folder}>{folder}</span>
            <span className="dim">{nf.format(tracks.length)} {tracks.length === 1 ? 'pista' : 'pistas'}, con subcarpetas</span>
            <button className="btn small" onClick={() => setSelection(new Set(tracks.map((t) => t.id)))} disabled={!tracks.length || tracks.every((t) => selection.has(t.id))}>Seleccionar todas</button>
            <button className="btn small" onClick={() => pickFolder(null)}>Quitar carpeta</button>
          </div>
        )}
        <div className="tablewrap">
          <div className="thead" role="row">
            <input type="checkbox" className="check" aria-label="Seleccionar todo" checked={allSelected} onChange={() => setSelection(allSelected ? new Set() : new Set(rows.map((t) => t.id)))} />
            {COLS.map(([k, label]) => (
              <button key={k} onClick={() => setSort({ key: k, dir: sort.key === k ? -sort.dir : 1 })} aria-sort={sort.key === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}>
                {label}{sort.key === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}
              </button>
            ))}
          </div>
          <div className="tbody" ref={body} onScroll={(e) => setScroll(e.currentTarget.scrollTop)} role="grid" aria-rowcount={rows.length}>
            <div style={{ height: rows.length * ROW }} />
            {!rows.length && (
              <div className="empty" style={{ position: 'absolute', inset: 0, justifyContent: 'center' }}>
                {filter === 'incomplete' ? 'Ninguna pista tiene datos incompletos.' : filter === 'va' ? 'Todas las compilaciones tienen «Artista del álbum».' : 'No hay pistas que coincidan con la búsqueda.'}
              </div>
            )}
            {rows.slice(first, last).map((t, k) => {
              const i = first + k;
              const sel = selection.has(t.id);
              return (
                <div key={t.id} className={`tr ${sel ? 'sel' : ''}`} style={{ top: i * ROW }} role="row" aria-selected={sel} onClick={(e) => click(e, t, i)} onDoubleClick={() => play(rows.map((r) => r.id), i)}>
                  <input type="checkbox" className="check" checked={sel} onClick={(e) => e.stopPropagation()} onChange={() => toggleOne(t, i)} aria-label={`Seleccionar ${t.title}`} />
                  <span className="num">{t.trackNo || <span className="missing">—</span>}</span>
                  <span style={{ fontWeight: 500 }} title={t.path}>{t.title}</span>
                  <span className={t.artist ? '' : 'missing'} style={{ color: t.artist ? 'var(--text2)' : undefined }}>{t.artist || 'falta'}</span>
                  <span style={{ color: t.albumArtist ? 'var(--text2)' : needsVA(t) ? 'var(--warn)' : 'var(--faint)' }} title={needsVA(t) ? 'Compilación sin «Artista del álbum»' : undefined}>
                    {t.albumArtist || (needsVA(t) ? 'Varios (sin etiqueta)' : '—')}
                  </span>
                  <span className={t.album ? '' : 'missing'} style={{ color: t.album ? 'var(--text2)' : undefined }}>{t.album || 'falta'}</span>
                  <span className={t.year ? 'num' : 'missing'}>{t.year || 'falta'}</span>
                  <span className={t.genre ? '' : 'missing'} style={{ color: t.genre ? 'var(--text2)' : undefined }}>{t.genre || 'falta'}</span>
                  <span className="fmt" style={{ color: 'var(--muted)' }}>{t.format}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {selected.length > 0 ? (
        <EditPanel selected={selected} onSave={onSave} pickImage={pickImage} title={folder && selected.length === tracks.length ? `Carpeta «${baseName(folder)}» · ${nf.format(selected.length)} ${selected.length === 1 ? 'pista' : 'pistas'}` : null} />
      ) : (
        <aside className="panel" style={{ justifyContent: 'center', textAlign: 'center' }}>
          <h2>Selecciona pistas</h2>
          <span className="note">Elige una o varias filas para editar sus metadatos a la vez. La casilla del encabezado selecciona toda la lista visible, y «Por carpeta…» selecciona todas las pistas de una carpeta.</span>
        </aside>
      )}
    </div>
  );
}
