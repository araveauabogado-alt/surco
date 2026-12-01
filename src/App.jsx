import { useCallback, useEffect, useMemo, useState } from 'react';
import Sidebar from './components/Sidebar.jsx';
import PlayerBar from './components/PlayerBar.jsx';
import Albums from './views/Albums.jsx';
import AlbumDetail from './views/AlbumDetail.jsx';
import Artists from './views/Artists.jsx';
import Tracks from './views/Tracks.jsx';
import Organize from './views/Organize.jsx';
import Settings from './views/Settings.jsx';
import { usePlayer } from './player.js';
import { applyTheme } from './theme.js';
import { albumKey, groupAlbums, isIncomplete, matches } from './util.js';
import { Search } from './icons.jsx';

const TITLES = { albums: 'Álbumes', artists: 'Artistas', tracks: 'Edición masiva', organize: 'Organizar archivos', settings: 'Ajustes' };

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

  useEffect(() => {
    const offs = [api.onLibrary(setTracks), api.onScan(setScan), api.onAccent(setAccent)];
    return () => offs.forEach((off) => off());
  }, [api]);

  useEffect(() => {
    applyTheme(settings.theme, accent);
  }, [settings.theme, accent]);

  const saveSettings = useCallback(async (patch) => {
    setSettings((s) => ({ ...s, ...patch }));
    setSettings(await api.setSettings(patch));
  }, [api]);

  const tracksById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const player = usePlayer(tracksById, settings, saveSettings);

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
  const openAlbum = (key) => {
    setAlbumSel(key);
    setView('album');
  };

  const saveTags = async (items, cover) => {
    const resume = player.release(items.map((i) => i.id));
    try {
      return await api.writeTags(items, cover);
    } finally {
      resume();
    }
  };

  // Barra espaciadora: reproducir / pausar (salvo al escribir en un campo).
  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'Space' || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(e.target.tagName)) return;
      e.preventDefault();
      player.toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player.toggle]); // eslint-disable-line react-hooks/exhaustive-deps

  const empty = !tracks.length;
  const title = view === 'album' ? '' : TITLES[view];

  return (
    <div className="app">
      <Sidebar view={view} go={go} stats={stats} scan={scan} folders={settings.folders} />
      <main className={`content ${view === 'tracks' ? 'fill' : ''}`}>
        {title && (
          <div className="head">
            <h1>{title}</h1>
            {['albums', 'artists', 'tracks'].includes(view) && (
              <label className="search">
                <Search />
                <span style={{ position: 'absolute', left: -9999 }}>Buscar</span>
                <input placeholder="Buscar artista, álbum, género, ruta…" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
            )}
          </div>
        )}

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
            back={() => setView('albums')}
            editTracks={(ids) => { setSelection(new Set(ids)); setQuery(''); setView('tracks'); }}
            showInFolder={api.showInFolder}
          />
        )}
        {!empty && view === 'artists' && <Artists albums={albums} pick={(name) => { setArtistFilter(name); setView('albums'); }} />}
        {!empty && view === 'tracks' && (
          <Tracks tracks={filtered} selection={selection} setSelection={setSelection} onSave={saveTags} pickImage={api.pickImage} play={player.playList} />
        )}
        {!empty && view === 'organize' && (
          <Organize api={api} settings={settings} saveSettings={saveSettings} selectionIds={[...selection]} beforeMove={() => player.release()} libVersion={tracks} />
        )}
        {view === 'settings' && <Settings api={api} settings={settings} saveSettings={saveSettings} setSettings={setSettings} accent={accent} platform={boot.platform} scan={scan} />}
      </main>
      <PlayerBar p={player} onOpenAlbum={(t) => openAlbum(albumKey(t))} />
    </div>
  );
}
