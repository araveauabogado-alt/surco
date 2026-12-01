import { coverUrl } from '../util.js';
import { Disc, Pause, Play } from '../icons.jsx';
import { useShared } from './useShared.js';

const FF = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 5l9 7-9 7zM12 5l9 7-9 7z" /></svg>
);

export default function TrayApp({ api, boot }) {
  const { state } = useShared(api, boot);
  const t = state?.track;
  const cover = coverUrl(t?.coverId, t?.coverRev);
  const cmd = (type) => api.command({ type });
  return (
    <div className="traypop">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <div className="mini-cover" style={{ width: 44, height: 44, borderRadius: 6 }}>{cover ? <img src={cover} alt="" /> : <Disc size={18} />}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="mini-t1" style={{ fontSize: 13 }}>{t?.title || 'Nada sonando'}</div>
          <div className="dim" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t?.artist || 'Surco'}</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn solid traybtn" onClick={() => cmd('toggle')} aria-label={state?.playing ? 'Pausa' : 'Reproducir'} title={state?.playing ? 'Pausa' : 'Reproducir'} disabled={!t}>
          {state?.playing ? <Pause /> : <Play />}
        </button>
        <button className="btn traybtn" onClick={() => cmd('next')} aria-label="Avance rápido" title="Avance rápido" disabled={!t}>
          <FF />
        </button>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
        <button className="linkbtn" onClick={() => { api.command({ type: 'show' }); api.hideTray(); }}>Abrir biblioteca</button>
        <button className="linkbtn" onClick={() => { api.command({ type: 'mini' }); api.hideTray(); }}>Reproductor mini</button>
      </div>
    </div>
  );
}
