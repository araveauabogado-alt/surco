import Cover from '../components/Cover.jsx';
import AddMenu from '../components/AddMenu.jsx';
import { Back, Play, Shuffle } from '../icons.jsx';
import { fmtLong, fmtTime } from '../util.js';

export default function AlbumDetail({ album, player, back, editTracks, editFolder, showInFolder, api, playlists }) {
  if (!album) return <p className="dim">Este álbum ya no está en la biblioteca.</p>;
  const ids = album.tracks.map((t) => t.id);
  const discs = new Set(album.tracks.map((t) => t.discNo || 1)).size > 1;
  return (
    <>
      <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={back}><Back /> Volver</button>
      <div className="albumhead">
        <Cover id={album.coverId} thumb={false} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 }}>
          <span className="kicker">Álbum</span>
          <h1>{album.title}</h1>
          <span style={{ color: 'var(--text2)' }}>
            {album.artist}{album.year ? ` · ${album.year}` : ''} · {album.tracks.length} pistas · {fmtLong(album.duration)}
          </span>
          <span className="fmt">{album.format}</span>
          <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn solid" onClick={() => player.playList(ids, 0)}><Play size={16} /> Reproducir</button>
            <button className="btn" onClick={() => { player.setShuffle(true); player.playList(ids, Math.floor(Math.random() * ids.length)); }}><Shuffle /> Aleatorio</button>
            <AddMenu ids={ids} api={api} player={player} playlists={playlists} />
            <button className="btn" onClick={() => editTracks(ids)}>Editar metadatos</button>
            <button className="btn" onClick={() => editFolder(album.tracks)} title="Editar todas las pistas de la carpeta de este álbum, estén o no etiquetadas como parte de él">Editar carpeta</button>
            <button className="btn" onClick={() => showInFolder(ids[0])}>Mostrar en carpeta</button>
          </div>
        </div>
      </div>
      <div className="tracklist" role="list">
        {album.tracks.map((t, i) => {
          const isCur = player.current?.id === t.id;
          return (
            <button key={t.id} role="listitem" className={`trow ${isCur ? 'playing' : ''}`} onDoubleClick={() => player.playList(ids, i)} onKeyDown={(e) => e.key === 'Enter' && player.playList(ids, i)} title="Doble clic para reproducir">
              <span className="num">{isCur && player.playing ? '▸' : `${discs ? (t.discNo || 1) + '.' : ''}${t.trackNo || '–'}`}</span>
              <span style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.title}</div>
                {t.artist && t.artist !== album.artist && <div className="dim">{t.artist}</div>}
              </span>
              <span className="fmt" style={{ color: 'var(--muted)' }}>{t.format}</span>
              <span className="num" style={{ textAlign: 'right' }}>{fmtTime(t.duration)}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
