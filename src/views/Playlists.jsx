import { useMemo, useState } from 'react';
import QueueList, { NameField } from '../components/QueueList.jsx';
import { Play, Shuffle } from '../icons.jsx';
import { fmtLong, matches, nf } from '../util.js';

// Vista «Listas»: la cola actual (editable) y las listas guardadas.
export default function Playlists({ api, player, playlists, tracksById, coverMeta, settings = {}, saveSettings = () => {} }) {
  const [sel, setSel] = useState('queue');
  const [naming, setNaming] = useState(null); // 'save' | 'rename' | 'new'
  const [msg, setMsg] = useState(null);
  const [q, setQ] = useState('');
  const list = playlists.find((l) => l.id === sel) || null;
  const current = sel !== 'queue' && !list ? 'queue' : sel;
  const say = (t) => {
    setMsg(t);
    setTimeout(() => setMsg(null), 3000);
  };

  const rowOf = (id) => {
    const t = tracksById.get(id);
    return t ? { id, title: t.title, artist: t.artist, coverId: t.coverId, coverRev: coverMeta[t.coverId]?.rev || 0, duration: t.duration } : null;
  };
  const queueRows = useMemo(() => player.queue.map(rowOf).filter(Boolean), [player.queue, tracksById, coverMeta]); // eslint-disable-line react-hooks/exhaustive-deps
  const listRows = useMemo(() => (list ? list.ids.map(rowOf).filter(Boolean) : []), [list, tracksById, coverMeta]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = (rows) => rows.reduce((s, r) => s + (r.duration || 0), 0);
  // Búsqueda dentro de la cola o la lista: conserva la posición real de cada pista.
  const filter = (rows) => {
    if (!q.trim()) return rows;
    return rows.map((r, i) => ({ ...r, i })).filter((r) => {
      const t = tracksById.get(r.id);
      return t && matches(t, q);
    });
  };
  const searchBox = (
    <label className="search qsearch">
      <span style={{ position: 'absolute', left: -9999 }}>Buscar en la lista</span>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en esta lista…" onKeyDown={(e) => e.key === 'Escape' && setQ('')} />
    </label>
  );

  const importLists = async () => {
    const r = await api.importPlaylists();
    if (r?.ok) say(`${r.lists === 1 ? '1 lista importada' : `${r.lists} listas importadas`}: ${nf.format(r.found)} pistas${r.missing ? `, ${nf.format(r.missing)} no están en la biblioteca` : ''}.`);
  };

  return (
    <div className="pl">
      <aside className="pl-side" aria-label="Listas">
        <button className={`pl-item ${current === 'queue' ? 'on' : ''}`} onClick={() => { setSel('queue'); setQ(''); }}>
          <b>Cola actual</b>
          <span className="dim">{nf.format(player.queue.length)} pistas</span>
        </button>
        <div className="pl-label">Listas guardadas</div>
        {playlists.map((l) => (
          <button key={l.id} className={`pl-item ${current === l.id ? 'on' : ''}`} onClick={() => { setSel(l.id); setNaming(null); setQ(''); }}>
            <b>{l.name}</b>
            <span className="dim">{nf.format(l.ids.length)} pistas</span>
          </button>
        ))}
        {!playlists.length && <span className="dim" style={{ padding: '4px 10px' }}>Todavía no hay listas.</span>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
          {naming === 'new' ? (
            <NameField submit={async (name) => { const id = await api.createPlaylist(name, []); setSel(id); setNaming(null); }} cancel={() => setNaming(null)} label="Crear" />
          ) : (
            <button className="btn small" onClick={() => setNaming('new')}>Nueva lista</button>
          )}
          <button className="btn small" onClick={importLists} title="Importar archivos .m3u8 o .m3u">Importar .m3u8…</button>
        </div>
      </aside>

      <section className="pl-main">
        {msg && <div className="pl-msg" role="status">{msg}</div>}
        {current === 'queue' ? (
          <>
            <div className="pl-head">
              <div>
                <h2>Cola actual</h2>
                <span className="dim">{nf.format(queueRows.length)} pistas · {fmtLong(total(queueRows))}</span>
              </div>
              <div className="pl-actions">
                {naming === 'save' ? (
                  <NameField submit={async (name) => { await api.createPlaylist(name, player.queue); setNaming(null); say(`Cola guardada como «${name}».`); }} cancel={() => setNaming(null)} />
                ) : (
                  <>
                    <button className="btn small" onClick={() => setNaming('save')} disabled={!player.queue.length}>Guardar como lista…</button>
                    <button className="btn small" onClick={player.clearUpcoming} disabled={player.index >= player.queue.length - 1}>Vaciar lo que sigue</button>
                  </>
                )}
              </div>
            </div>
            {queueRows.length > 8 && searchBox}
            <QueueList items={filter(queueRows)} filtered={!!q.trim()} current={player.index} onJump={player.jumpTo} onMove={player.moveItem} onRemove={player.removeAt} empty="La cola está vacía. Reproduce un álbum o usa «Agregar a…» → cola." />
          </>
        ) : (
          <>
            <div className="pl-head">
              <div style={{ minWidth: 0 }}>
                {naming === 'rename' ? (
                  <NameField initial={list.name} submit={async (name) => { await api.renamePlaylist(list.id, name); setNaming(null); }} cancel={() => setNaming(null)} label="Renombrar" />
                ) : (
                  <h2 title={list.name}>{list.name}</h2>
                )}
                <span className="dim">
                  {nf.format(listRows.length)} pistas · {fmtLong(total(listRows))}
                </span>
              </div>
              <div className="pl-actions">
                <button className="btn solid small" onClick={() => player.playList(listRows.map((r) => r.id), 0, list.id)} disabled={!listRows.length}><Play size={14} /> Reproducir</button>
                <button className="btn small" onClick={() => { player.setShuffle(true); player.playList(listRows.map((r) => r.id), Math.floor(Math.random() * listRows.length), list.id); }} disabled={!listRows.length}><Shuffle /> Aleatorio</button>
                <button className="btn small" onClick={() => player.enqueue(listRows.map((r) => r.id), 'end')} disabled={!listRows.length}>A la cola</button>
                <FadeAlways list={list} settings={settings} saveSettings={saveSettings} />
                <button className="btn small" onClick={() => setNaming('rename')}>Renombrar</button>
                <button className="btn small" onClick={async () => { const r = await api.exportPlaylist(list.id); if (r?.ok) say(`Exportada: ${r.file}`); }}>Exportar .m3u8</button>
                <button className="btn small danger" onClick={async () => { if (confirmDelete(list.name)) { await api.deletePlaylist(list.id); setSel('queue'); } }}>Eliminar</button>
              </div>
            </div>
            {listRows.length > 8 && searchBox}
            <QueueList
              items={filter(listRows)}
              filtered={!!q.trim()}
              onJump={(i) => player.playList(listRows.map((r) => r.id), i, list.id)}
              onMove={(from, to) => {
                const ids = listRows.map((r) => r.id);
                const [id] = ids.splice(from, 1);
                ids.splice(to, 0, id);
                api.setPlaylist(list.id, ids);
              }}
              onRemove={(i) => api.setPlaylist(list.id, listRows.filter((_, k) => k !== i).map((r) => r.id))}
              empty="Lista vacía. Agrega pistas desde un álbum o desde Edición masiva con «Agregar a…»."
            />
          </>
        )}
      </section>
    </div>
  );
}

// Eliminar una lista no toca la música; se confirma igual porque no tiene deshacer.
function confirmDelete(name) {
  return window.confirm(`¿Eliminar la lista «${name}»? La música no se borra.`);
}

// «Fundir siempre»: en esta lista el fundido automático se aplica también entre pistas
// del mismo álbum. Solo tiene efecto con el fundido encendido (Ajustes › Reproducción).
function FadeAlways({ list, settings, saveSettings }) {
  const ids = settings.fadeAlwaysLists || [];
  const on = ids.includes(list.id);
  const fadeOn = settings.crossfade === true || Number(settings.crossfade) > 0;
  const hint = fadeOn
    ? 'Funde entre todas las canciones de esta lista, aunque sean del mismo álbum.'
    : 'Enciende el fundido entre temas en Ajustes › Reproducción para usarlo.';
  return (
    <button
      className={`btn small toggle ${on ? 'on' : ''}`}
      aria-pressed={on}
      title={hint}
      disabled={!fadeOn}
      onClick={() => saveSettings({ fadeAlwaysLists: on ? ids.filter((x) => x !== list.id) : [...ids, list.id] })}
    >
      Fundir siempre
    </button>
  );
}
