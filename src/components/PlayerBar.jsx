import Cover from './Cover.jsx';
import { fmtTime } from '../util.js';
import { Next, Pause, Play, Prev, Repeat, Shuffle, Volume } from '../icons.jsx';

export default function PlayerBar({ p, onOpenAlbum }) {
  const t = p.current;
  const pct = p.duration ? (p.time / p.duration) * 100 : 0;
  const repeatLabel = { off: 'Repetir: no', all: 'Repetir: todo', one: 'Repetir: una' }[p.repeat];
  return (
    <footer className="player playerbar">
      <div className="np">
        {t ? (
          <>
            <button className="iconbtn" style={{ padding: 0 }} onClick={() => onOpenAlbum(t)} aria-label="Ir al álbum">
              <Cover id={t.coverId} className="cover" style={{ width: 50 }} />
            </button>
            <div style={{ minWidth: 0 }}>
              <div className="t1">{t.title}</div>
              <div className="t2">{[t.artist, t.album].filter(Boolean).join(' · ')}</div>
            </div>
          </>
        ) : (
          <span className="dim">Nada sonando</span>
        )}
      </div>
      <div className="controls">
        <div className="btns">
          <button className={`iconbtn ${p.shuffle ? 'on' : ''}`} onClick={() => p.setShuffle(!p.shuffle)} aria-label="Aleatorio" aria-pressed={p.shuffle} title="Aleatorio">
            <Shuffle />
          </button>
          <button className="iconbtn" onClick={() => p.step(-1)} aria-label="Anterior" title="Anterior"><Prev /></button>
          <button className="playbtn" onClick={p.toggle} aria-label={p.playing ? 'Pausa' : 'Reproducir'} disabled={!p.queue.length}>
            {p.playing ? <Pause /> : <Play />}
          </button>
          <button className="iconbtn" onClick={() => p.step(1)} aria-label="Siguiente" title="Siguiente"><Next /></button>
          <button
            className={`iconbtn ${p.repeat !== 'off' ? 'on' : ''}`}
            onClick={() => p.setRepeat({ off: 'all', all: 'one', one: 'off' }[p.repeat])}
            aria-label={repeatLabel}
            title={repeatLabel}
            style={{ position: 'relative' }}
          >
            <Repeat />
            {p.repeat === 'one' && <span style={{ position: 'absolute', right: 2, top: 2, fontSize: 9, fontWeight: 700 }}>1</span>}
          </button>
        </div>
        <div className="seek">
          <span>{fmtTime(p.time)}</span>
          <input className="range" type="range" min="0" max={p.duration || 0} step="0.1" value={p.time} style={{ '--p': pct + '%' }} onChange={(e) => p.seek(Number(e.target.value))} aria-label="Posición" />
          <span>{fmtTime(p.duration)}</span>
        </div>
        {p.error && <span className="note err">{p.error}</span>}
      </div>
      <div className="right">
        {t && <span className="fmt">{t.format}</span>}
        <Volume />
        <input className="range" type="range" min="0" max="1" step="0.01" value={p.volume} style={{ '--p': p.volume * 100 + '%' }} onChange={(e) => p.setVolume(Number(e.target.value))} aria-label="Volumen" />
      </div>
    </footer>
  );
}
