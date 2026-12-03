import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Sidebar from './components/Sidebar.jsx';
import { CoverMeta } from './components/Cover.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import Equalizer from './components/Equalizer.jsx';
import PlayerBar from './components/PlayerBar.jsx';
import Albums from './views/Albums.jsx';
import AlbumDetail from './views/AlbumDetail.jsx';
import Artists from './views/Artists.jsx';
import Tracks from './views/Tracks.jsx';
import Organize from './views/Organize.jsx';
import Settings from './views/Settings.jsx';
import Duplicates from './views/Duplicates.jsx';
import Artist from './views/Artist.jsx';
import Autofill from './views/Autofill.jsx';
import Playlists from './views/Playlists.jsx';
import { SHORTCUTS, actionFor } from './shortcuts.js';
import { usePlayer } from './player.js';
import { applyTheme } from './theme.js';
import { albumKey, commonFolder, groupAlbums, inFolder, isIncomplete, matches } from './util.js';
import { Search } from './icons.jsx';

const TITLES = { playlists: 'Listas', albums: 'Álbumes', artists: 'Artistas', tracks: 'Edición masiva', organize: 'Organizar archivos', dupes: 'Duplicados', autofill: 'Completar datos', settings: 'Ajustes' };

export default function App({ api, boot }) {
  const [tracks, setTracks] = useState(boot.tracks);
  const [settings, setSettings] = useState(boot.settings);
  const [accent, setAccent] = useState(boot.accent);
  const [view, setView] = useState(boot.settings.folders.length ? 'albums' : 'settings');
  const [albumSel, setAlbumSel] = useState(null);
  const [artistFilter, setArtistFilter] = useState(null);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState(new Set());
  const [scan, setScan] = useState(null);
  const [plays, setPlays] = useState(boot.plays || {});
  const [coverMeta, setCoverMeta] = useState(boot.coverMeta || {});
  const [eqOpen, setEqOpen] = useState(false);
  const eqSaveTimer = useRef(null);
  const [artistSel, setArtistSel] = useState(null);
  const [editFolder, setEditFolder] = useState(null); // carpeta elegida en Edición masiva
  const [playlists, setPlaylists] = useState(boot.playlists || []);
  const [update, setUpdate] = useState(boot.update);
  useEffect(() => api.onUpdate?.(setUpdate), [api]);
  // Pistas abiertas desde el Explorador que no están en la biblioteca (solo se reproducen).
  const [extTracks, setExtTracks] = useState(() => new Map((boot.openFiles?.tracks || []).map((t) => [t.id, t])));

  useEffect(() => {
    // Cambios puntuales: se aplican sobre la lista actual sin recibir la biblioteca entera.
    const onDelta = ({ upserts, removes }) =>
      setTracks((prev) => {
        const map = new Map(prev.map((t) => [t.id, t]));
        for (const id of removes) map.delete(id);
        for (const t of upserts) map.set(t.id, t);
        return [...map.values()];
      });
    const offs = [api.onLibrary(setTracks), api.onLibraryDelta(onDelta), api.onCoverMeta(setCoverMeta), api.onScan(setScan), api.onAccent(setAccent), api.onPlays(setPlays), api.onSettings(setSettings), api.onPlaylists(setPlaylists)];
    return () => offs.forEach((off) => off());
  }, [api]);

  useEffect(() => {
    applyTheme(settings.theme, accent, settings.accentMode, settings.accentHex);
  }, [settings.theme, accent, settings.accentMode, settings.accentHex]);

  const saveSettings = useCallback(async (patch) => {
    setSettings((s) => ({ ...s, ...patch }));
    setSettings(await api.setSettings(patch));
  }, [api]);

  const tracksById = useMemo(() => {
    const m = new Map(tracks.map((t) => [t.id, t]));
    for (const [id, t] of extTracks) if (!m.has(id)) m.set(id, t);
    return m;
  }, [tracks, extTracks]);
  const player = usePlayer(tracksById, settings, saveSettings, (id) => api.addPlay(id), api);

  // Publica el estado para el reproductor mini y la bandeja.
  const publish = useRef(null);
  publish.current = () => {
    const t = player.current;
    const next = player.queue[player.index + 1];
    api.publishState({
      track: t ? { id: t.id, title: t.title, artist: t.artist, album: t.album, year: t.year, coverId: t.coverId, coverRev: coverMeta[t.coverId]?.rev || 0, format: t.format } : null,
      playing: player.playing,
      time: player.time,
      duration: player.duration,
      volume: player.volume,
      next: next ? tracksById.get(next)?.title : null
    });
  };
  useEffect(() => publish.current(), [player.current, player.playing, player.duration, player.volume]); // eslint-disable-line react-hooks/exhaustive-deps
  // La cola se publica aparte y solo cuando cambia (hasta 200 pistas después de la actual).
  useEffect(() => {
    const start = Math.max(0, player.index);
    const items = player.queue.slice(start, start + 201).map((id) => {
      const t = tracksById.get(id);
      return t ? { id, title: t.title, artist: t.artist, coverId: t.coverId, coverRev: coverMeta[t.coverId]?.rev || 0, duration: t.duration } : { id, title: '(no disponible)', artist: '', duration: 0 };
    });
    api.publishQueue({ offset: start, current: player.index, total: player.queue.length, items });
  }, [player.queue, player.index, tracksById, coverMeta, api]);

  useEffect(() => {
    if (!player.playing) return;
    const iv = setInterval(() => publish.current(), 500);
    return () => clearInterval(iv);
  }, [player.playing]);

  // Órdenes que llegan desde el mini, la bandeja o el menú del ícono.
  const commandRef = useRef(null);
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  commandRef.current = (cmd) => {
    if (cmd.type === 'toggle') player.toggle();
    else if (cmd.type === 'next') player.step(1);
    else if (cmd.type === 'prev') player.step(-1);
    else if (cmd.type === 'seek') player.seek(cmd.value);
    else if (cmd.type === 'jump') player.jumpTo(cmd.index);
    else if (cmd.type === 'move') player.moveItem(cmd.from, cmd.to);
    else if (cmd.type === 'remove') player.removeAt(cmd.index);
    else if (cmd.type === 'clearUpcoming') player.clearUpcoming();
    else if (cmd.type === 'saveQueue' && player.queue.length) api.createPlaylist(cmd.name, player.queue);
    else if (cmd.type === 'playPlaylist') {
      const l = playlistsRef.current.find((x) => x.id === cmd.id);
      if (l?.ids.length) player.playList(l.ids.filter((id) => tracksById.has(id)), 0);
    } else if (cmd.type === 'volume') player.setVolume(Math.max(0, Math.min(1, Number(cmd.value) || 0)));
  };
  useEffect(() => api.onCommand((cmd) => commandRef.current(cmd)), [api]);

  // Continuar donde quedó: se retoma la última cola en pausa (también tras un cierre
  // inesperado). Si Surco se abrió con archivos, esos mandan.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !tracks.length) return;
    restored.current = true;
    if (settings.resumeSession === false || boot.openFiles?.ids?.length) return;
    player.restore(boot.session);
  }, [tracks.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Se guarda la sesión al cambiar la cola y, mientras suena, cada ~5 s de posición.
  const timeBucket = Math.floor((player.time || 0) / 5);
  useEffect(() => {
    if (!restored.current) return;
    const q = player.queue.filter((id) => !String(id).startsWith('ext:'));
    const cur = player.queue[player.index];
    api.saveSession({
      queue: q,
      index: Math.max(0, q.indexOf(cur)),
      time: cur && !String(cur).startsWith('ext:') ? player.time || 0 : 0,
      shuffle: player.shuffle,
      repeat: player.repeat
    });
  }, [player.queue, player.index, player.shuffle, player.repeat, timeBucket, player.playing, api]); // eslint-disable-line react-hooks/exhaustive-deps

  // Abrir archivos desde el Explorador: se reproducen en una cola nueva.
  const openFiles = useRef(null);
  openFiles.current = ({ ids, tracks: ext }) => {
    if (ext?.length) setExtTracks((prev) => new Map([...prev, ...ext.map((t) => [t.id, t])]));
    // Se espera un ciclo para que tracksById ya incluya las pistas nuevas.
    setTimeout(() => ids?.length && playerRef.current.playList(ids, 0), 0);
  };
  const playerRef = useRef(player);
  playerRef.current = player;
  useEffect(() => {
    if (boot.openFiles?.ids?.length) setTimeout(() => openFiles.current({ ids: boot.openFiles.ids }), 300);
    return api.onOpenFiles((res) => openFiles.current(res));
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps

  // La selección solo conserva pistas que siguen existiendo.
  useEffect(() => {
    setSelection((sel) => {
      const next = new Set([...sel].filter((id) => tracksById.has(id)));
      return next.size === sel.size ? sel : next;
    });
  }, [tracksById]);

  const filtered = useMemo(() => (query ? tracks.filter((t) => matches(t, query)) : tracks), [tracks, query]);
  const allAlbums = useMemo(() => groupAlbums(tracks), [tracks]);
  const albums = useMemo(() => (query ? groupAlbums(filtered) : allAlbums), [filtered, allAlbums, query]);
  const stats = useMemo(() => ({
    tracks: tracks.length,
    albums: allAlbums.length,
    bytes: tracks.reduce((s, t) => s + (t.size || 0), 0),
    incomplete: tracks.filter(isIncomplete).length
  }), [tracks, allAlbums]);

  const go = (v) => {
    setView(v);
    if (v !== 'albums') setArtistFilter(null);
  };
  const backFromAlbum = useRef('albums');
  const openAlbum = (key) => {
    backFromAlbum.current = ['artist', 'albums', 'tracks'].includes(view) ? view : 'albums';
    setAlbumSel(key);
    setView('album');
  };

  const editTracks = (ids) => {
    setEditFolder(null);
    setSelection(new Set(ids));
    setQuery('');
    setView('tracks');
  };
  // Edición por carpeta: limita la lista a la carpeta y deja todas sus pistas seleccionadas.
  const pickFolder = (dir) => {
    setEditFolder(dir || null);
    setSelection(dir ? new Set(tracks.filter((t) => inFolder(t, dir)).map((t) => t.id)) : new Set());
    if (dir) {
      setQuery('');
      setView('tracks');
    }
  };

  // Último cambio de etiquetas, para ofrecer «Deshacer» (también con Ctrl+Z).
  const [tagUndo, setTagUndo] = useState(null);
  const undoTimer = useRef(null);
  const showUndo = (u) => {
    clearTimeout(undoTimer.current);
    setTagUndo(u);
    if (u && !u.busy) undoTimer.current = setTimeout(() => setTagUndo(null), 20000);
  };
  const saveTags = async (items, cover) => {
    const resume = player.release(items.map((i) => i.id));
    try {
      const res = await api.writeTags(items, cover);
      if (res?.undoId) showUndo({ id: res.undoId, text: `Etiquetas guardadas en ${res.ok.length === 1 ? '1 archivo' : `${res.ok.length} archivos`}.` });
      return res;
    } finally {
      resume();
    }
  };
  const undoTags = async (id) => {
    showUndo({ id, busy: true, text: 'Deshaciendo…' });
    try {
      const r = await api.undoTags(id);
      showUndo({ done: true, text: `Se restauraron ${r.restored === 1 ? '1 archivo' : `${r.restored} archivos`}${r.failed.length ? ` (${r.failed.length} no se pudieron)` : ''}${r.missing ? ` · ${r.missing} ya no existen` : ''}.` });
    } catch (e) {
      showUndo({ done: true, text: String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
    }
  };
  const undoRef = useRef(null);
  undoRef.current = tagUndo;

  // Atajos de teclado (lista y ayuda en src/shortcuts.js; F1 la muestra).
  const [help, setHelp] = useState(false);
  const searchRef = useRef(null);
  const unmuted = useRef(null);
  const keyCtx = useRef(null);
  keyCtx.current = { player, view };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && help) return setHelp(false);
      const tag = e.target.tagName;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.target.isContentEditable;
      // En un botón, Espacio lo pulsa (no pausa la música).
      if (tag === 'BUTTON' && e.code === 'Space') return;
      const a = actionFor(e, typing);
      if (!a) return;
      e.preventDefault();
      const { player: p, view: v } = keyCtx.current;
      if (a.type === 'toggle') p.toggle();
      else if (a.type === 'step') p.step(a.dir);
      else if (a.type === 'seek') p.current && p.seek(Math.max(0, Math.min((p.duration || 0) - 1, (p.time || 0) + a.delta)));
      else if (a.type === 'volume') p.setVolume(Math.max(0, Math.min(1, Math.round((p.volume + a.delta) * 100) / 100)));
      else if (a.type === 'mute') {
        if (p.volume > 0) {
          unmuted.current = p.volume;
          p.setVolume(0);
        } else p.setVolume(unmuted.current || 0.8);
      } else if (a.type === 'shuffle') p.setShuffle(!p.shuffle);
      else if (a.type === 'repeat') p.setRepeat({ off: 'all', all: 'one', one: 'off' }[p.repeat]);
      else if (a.type === 'view') go(a.view);
      else if (a.type === 'back') setView(v === 'album' ? backFromAlbum.current : v === 'artist' ? 'artists' : 'albums');
      else if (a.type === 'help') setHelp((h) => !h);
      else if (a.type === 'undo') {
        const u = undoRef.current;
        if (u?.id && !u.busy && !u.done) undoTags(u.id);
      }
      else if (a.type === 'search') {
        if (!['albums', 'artists', 'tracks'].includes(v)) go('albums');
        setTimeout(() => searchRef.current?.focus(), 0);
        setTimeout(() => searchRef.current?.select(), 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [help]); // eslint-disable-line react-hooks/exhaustive-deps

  const empty = !tracks.length;
  const title = view === 'album' || view === 'artist' ? '' : TITLES[view];

  return (
    <CoverMeta.Provider value={coverMeta}>
    <div className="app">
      <Sidebar view={view} go={go} stats={stats} scan={scan} folders={settings.folders} />
      <main className={`content ${['tracks', 'albums', 'artists', 'autofill'].includes(view) && !empty ? 'fill' : ''}`}>
        {title && (
          <div className="head">
            <h1>{title}</h1>
            {['albums', 'artists', 'tracks'].includes(view) && (
              <label className="search">
                <Search />
                <span style={{ position: 'absolute', left: -9999 }}>Buscar</span>
                <input ref={searchRef} placeholder="Buscar artista, álbum, género, ruta…  (Ctrl+F)" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
            )}
          </div>
        )}

        {help && <ShortcutHelp close={() => setHelp(false)} />}
        {tagUndo && (
          <div className="updbar undobar" role="status">
            <span>{tagUndo.text}</span>
            {tagUndo.id && !tagUndo.busy && !tagUndo.done && <button className="btn small" onClick={() => undoTags(tagUndo.id)}>Deshacer (Ctrl+Z)</button>}
            {(tagUndo.done || !tagUndo.id) && <button className="btn small" onClick={() => setTagUndo(null)}>Cerrar</button>}
          </div>
        )}
        {update?.status === 'ready' && (
          <div className="updbar" role="status">
            <span>Surco {update.version} está lista. Se instala sola al cerrar Surco.</span>
            <button className="btn small solid" onClick={() => api.installUpdate()}>Reiniciar ahora</button>
          </div>
        )}
        <ErrorBoundary resetKey={view}>
        {empty && view !== 'settings' && (
          <div className="empty">
            <h2>{scan?.running ? 'Leyendo tu música…' : 'Tu biblioteca está vacía'}</h2>
            <span>{scan?.running ? 'Los álbumes aparecerán aquí en cuanto termine.' : 'Añade la carpeta donde guardas tu música. Surco la leerá y la mantendrá al día.'}</span>
            {!scan?.running && <button className="btn primary" onClick={async () => setSettings(await api.addFolder())}>Añadir carpeta</button>}
          </div>
        )}

        {!empty && view === 'albums' && <Albums albums={albums} openAlbum={openAlbum} artistFilter={artistFilter} clearArtist={() => setArtistFilter(null)} />}
        {!empty && view === 'album' && (
          <AlbumDetail
            album={allAlbums.find((a) => a.key === albumSel)}
            player={player}
            back={() => setView(backFromAlbum.current)}
            editTracks={editTracks}
            editFolder={(ts) => pickFolder(commonFolder(ts))}
            showInFolder={api.showInFolder}
            api={api}
            playlists={playlists}
          />
        )}
        {!empty && view === 'artists' && <Artists albums={albums} pick={(name) => { setArtistSel(name); setView('artist'); }} />}
        {!empty && view === 'artist' && (
          <Artist
            name={artistSel}
            tracks={tracks}
            plays={plays}
            player={player}
            back={() => setView('artists')}
            openAlbum={openAlbum}
            editTracks={editTracks}
            writeTags={(items) => saveTags(items, undefined)}
          />
        )}
        {!empty && view === 'playlists' && <Playlists api={api} player={player} playlists={playlists} tracksById={tracksById} coverMeta={coverMeta} />}
        {!empty && view === 'dupes' && <Duplicates api={api} tracksById={tracksById} player={player} />}
        {!empty && view === 'autofill' && <Autofill api={api} />}
        {!empty && view === 'tracks' && (
          <Tracks tracks={filtered} selection={selection} setSelection={setSelection} onSave={saveTags} pickImage={api.pickImage} play={player.playList} roots={settings.folders} addMenu={{ api, player, playlists }} folder={editFolder} pickFolder={pickFolder} />
        )}
        {!empty && view === 'organize' && (
          <Organize api={api} settings={settings} saveSettings={saveSettings} selectionIds={[...selection]} beforeMove={() => player.release()} libVersion={tracks} />
        )}
        {view === 'settings' && <Settings api={api} settings={settings} saveSettings={saveSettings} setSettings={setSettings} accent={accent} platform={boot.platform} scan={scan} libInfo={boot.libInfo} trackCount={tracks.length} about={{ version: boot.version, versions: boot.versions }} showHelp={() => setHelp(true)} update={update} undoTags={undoTags} />}
        </ErrorBoundary>
      </main>
      <PlayerBar p={player} onOpenAlbum={(t) => openAlbum(albumKey(t))} onMini={() => api.openMini()} onEq={() => setEqOpen((o) => !o)} eqOn={!!settings.eq?.on} eqOpen={eqOpen} />
      {eqOpen && (
        <Equalizer
          eq={settings.eq}
          onClose={() => setEqOpen(false)}
          onChange={(eq) => {
            // Se aplica al instante y se guarda un momento después (al mover los controles llegan muchos cambios).
            setSettings((s) => ({ ...s, eq }));
            clearTimeout(eqSaveTimer.current);
            eqSaveTimer.current = setTimeout(() => api.setSettings({ eq }), 300);
          }}
        />
      )}
    </div>
    </CoverMeta.Provider>
  );
}

// Ayuda de atajos (F1).
function ShortcutHelp({ close }) {
  return (
    <div className="kbhelp" role="dialog" aria-modal="true" aria-label="Atajos de teclado" onClick={close}>
      <div className="kbcard" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0 }}>Atajos de teclado</h2>
          <button className="btn small" onClick={close} autoFocus>Cerrar</button>
        </div>
        <div className="kbcols">
          {SHORTCUTS.map(([group, rows]) => (
            <div key={group}>
              <h3>{group}</h3>
              {rows.map(([k, d]) => (
                <div className="kbrow" key={k}>
                  <kbd>{k}</kbd>
                  <span>{d}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
