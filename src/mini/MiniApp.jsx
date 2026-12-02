import { useEffect, useState } from 'react';
import { coverUrl, fmtTime } from '../util.js';
import { Disc, Next, Pause, Play, Prev } from '../icons.jsx';
import { useCoverTint, useShared } from './useShared.js';

const I = ({ d, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const PIN = 'M12 17v5M9 3h6l-1 6 3 4H7l3-4z';
const EXPAND = 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7';
const CLOSE = 'M18 6L6 18M6 6l12 12';
const BAR = 'M3 12h18';
const CARD = 'M4 4h16v16H4z';

// La ventana se escala entera con el ancho, pero el texto cambia mucho menos:
// al achicar casi no baja (para que siga legible) y al agrandar crece con suavidad.
function textScale(k) {
  return k < 1 ? 1 - (1 - k) * 0.25 : 1 + (k - 1) * 0.45;
}

export default function MiniApp({ api, boot }) {
  const { state, settings } = useShared(api, boot);
  const t = state?.track;
  const cover = coverUrl(t?.coverId, t?.coverRev);
  const tint = useCoverTint(cover, '#1B2733');
  const cmd = (type, extra) => api.command({ type, ...extra });
  const pinned = settings.miniPinned;
  const bar = settings.miniLayout === 'bar';
  // Cambio de vista: el contenido se desvanece, la ventana cambia de forma y la
  // vista nueva entra con una animación corta (ver .mini.leaving / .mini-in).
  const [leaving, setLeaving] = useState(false);
  useEffect(() => setLeaving(false), [bar]);
  const switchLayout = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(() => api.miniLayout(bar ? 'card' : 'bar').finally(() => setLeaving(false)), 110);
  };
  const pct = state?.duration ? (state.time / state.duration) * 100 : 0;
  const remaining = settings.miniTimeMode === 'remaining';
  const elapsedText = remaining ? `−${fmtTime(Math.max(0, (state?.duration || 0) - (state?.time || 0)))}` : fmtTime(state?.time);
  const toggleTime = () => api.setSettings({ miniTimeMode: remaining ? 'elapsed' : 'remaining' });
  const albumLine = [t?.album, t?.year].filter(Boolean).join(' · ');

  // La tarjeta se diseña a 320 px y se escala entera según el ancho de la ventana.
  const [zoom, setZoom] = useState(() => window.innerWidth / 320);
  useEffect(() => {
    const onResize = () => setZoom(window.innerWidth / 320);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Función (no componente): un componente definido aquí se volvería a montar en cada
  // actualización del tiempo y repetiría la animación de entrada (parpadeo en la barra).
  const playBtn = (size) => (
    <button className="mini-play" style={{ width: size, height: size }} onClick={() => cmd('toggle')} aria-label={state?.playing ? 'Pausa' : 'Reproducir'} disabled={!t}>
      {state?.playing ? <Pause size={size * 0.4} /> : <Play size={size * 0.4} />}
    </button>
  );

  const tools = (
    <div className="mini-tools">
      <button className={`mini-ic mini-pin ${pinned ? 'on' : ''}`} onClick={() => api.pinMini(!pinned)} aria-pressed={pinned} aria-label={pinned ? 'Fijado encima' : 'Fijar encima'}>
        <I d={PIN} size={14} />
        <span className="mini-tip" role="tooltip">{pinned ? 'Fijado encima' : 'Fijar encima'} · Ctrl+Alt+T</span>
      </button>
      <span style={{ flex: 1 }} />
      <button className="mini-ic" onClick={switchLayout} title={bar ? 'Vista tarjeta' : 'Vista barra'} aria-label={bar ? 'Vista tarjeta' : 'Vista barra'}>
        <I d={bar ? CARD : BAR} size={14} />
      </button>
      <button className="mini-ic" onClick={() => api.closeMini()} title="Volver a la ventana completa (Ctrl+Alt+M)" aria-label="Expandir">
        <I d={EXPAND} size={14} />
      </button>
      {!bar && (
        <button className="mini-ic" onClick={() => api.closeMini()} aria-label="Cerrar mini">
          <I d={CLOSE} size={14} />
        </button>
      )}
    </div>
  );

  if (bar) {
    return (
      <div key="bar" className={`mini mini-bar mini-in ${leaving ? 'leaving' : ''}`} style={{ background: tint }}>
        <div className="mini-cover" style={{ width: 52, height: 52 }}>{cover ? <img src={cover} alt="" draggable={false} /> : <Disc size={20} />}</div>
        <div className="mini-text">
          <div className="mini-t1">{t?.title || 'Nada sonando'}</div>
          <div className="mini-t2">{t?.artist || ''}</div>
        </div>
        <button className="mini-ic big" onClick={() => cmd('prev')} aria-label="Anterior" disabled={!t}><Prev /></button>
        {playBtn(44)}
        <button className="mini-ic big" onClick={() => cmd('next')} aria-label="Siguiente" disabled={!t}><Next /></button>
        {tools}
        <div className="mini-barprog" style={{ width: pct + '%' }} />
      </div>
    );
  }

  return (
    <div key="card" className={`mini mini-card mini-in ${leaving ? 'leaving' : ''}`} style={{ background: tint, width: 320, height: 566, zoom, '--tf': textScale(zoom) / zoom }}>
      {tools}
      <div className="mini-coverbox">
        <div className="mini-cover big">{cover ? <img src={cover} alt="" draggable={false} /> : <Disc size={48} />}</div>
      </div>
      <div className="mini-text" style={{ padding: '14px 20px 2px' }}>
        <div className="mini-t1 tf" style={{ '--fs': '17px' }}>{t?.title || 'Nada sonando'}</div>
        <div className="mini-t2 tf" style={{ '--fs': '13px' }}>{t?.artist || ''}</div>
        {albumLine && <div className="mini-t3 tf" style={{ '--fs': '12.5px' }}>{albumLine}</div>}
      </div>
      <div style={{ padding: '8px 20px 0' }}>
        <input className="range mini-range" type="range" min="0" max={state?.duration || 0} step="0.5" value={state?.time || 0} style={{ '--p': pct + '%' }} onChange={(e) => cmd('seek', { value: Number(e.target.value) })} aria-label="Posición" />
        <div className="mini-times tf" style={{ '--fs': '11.5px' }}>
          <button className="mini-time" onClick={toggleTime} title="Tocar para alternar transcurrido / restante" aria-label={remaining ? 'Tiempo restante; tocar para ver el transcurrido' : 'Tiempo transcurrido; tocar para ver el restante'}>{elapsedText}</button>
          <span>{fmtTime(state?.duration)}</span>
        </div>
      </div>
      <div className="mini-controls">
        <button className="mini-ic big" onClick={() => cmd('prev')} aria-label="Anterior" disabled={!t}><Prev /></button>
        {playBtn(54)}
        <button className="mini-ic big" onClick={() => cmd('next')} aria-label="Siguiente" disabled={!t}><Next /></button>
      </div>
      <div className="mini-foot tf" style={{ '--fs': '11px' }}>
        <span>{t?.format || ''}</span>
      </div>
    </div>
  );
}
