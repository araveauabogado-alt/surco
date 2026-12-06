import { useEffect, useRef, useState } from 'react';
import { coverUrl, fmtTime, wheelVolume } from '../util.js';
import { Disc, Next, Pause, Play, Prev } from '../icons.jsx';
import { useCoverTint, useShared } from './useShared.js';
import QueueList, { NameField } from '../components/QueueList.jsx';

const I = ({ d, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const PIN = 'M12 17v5M9 3h6l-1 6 3 4H7l3-4z';
const EXPAND = 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7';
const CLOSE = 'M18 6L6 18M6 6l12 12';
const BAR = 'M3 12h18';
const CARD = 'M4 4h16v16H4z';
const LIST = 'M8 6h13M8 12h13M8 18h9M3 6h.01M3 12h.01M3 18h.01';

// La ventana se escala entera con el ancho, pero el texto cambia mucho menos:
// al achicar casi no baja (para que siga legible) y al agrandar crece con suavidad.
function textScale(k) {
  return k < 1 ? 1 - (1 - k) * 0.25 : 1 + (k - 1) * 0.45;
}

export default function MiniApp({ api, boot }) {
  const { state, settings, queue, playlists } = useShared(api, boot);
  const [panel, setPanel] = useState(null); // null | 'queue' | 'lists'
  const [naming, setNaming] = useState(false);
  const [saved, setSaved] = useState(null);
  const t = state?.track;
  const cover = coverUrl(t?.coverId, t?.coverRev);
  const tint = useCoverTint(cover, '#1B2733');
  const cmd = (type, extra) => api.command({ type, ...extra });
  const pinned = settings.miniPinned;
  const bar = settings.miniLayout === 'bar';
  // La «×» hace lo mismo que en la ventana principal (Ajustes › Ventanas › Al cerrar la ventana).
  const closeWhat = settings.closeAction || (settings.closeToTray ? 'tray' : 'minimize');
  const closeHint = { tray: 'Enviar a la bandeja (la música sigue)', minimize: 'Minimizar (la música sigue)', quit: 'Salir de Surco' }[closeWhat] || 'Enviar a la bandeja (la música sigue)';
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

  // Volumen con la rueda del mouse en cualquier parte del mini (5 % por paso, 1 % con
  // Shift). El valor local evita saltos mientras llega el estado publicado.
  const [vol, setVol] = useState(null);
  const volTimer = useRef(null);
  const localVol = useRef(null);
  const onWheel = (e) => {
    if (e.target.closest?.('.mini-scroll')) return; // en la cola o las listas, la rueda desplaza
    const base = localVol.current ?? state?.volume ?? 0.8;
    const v = wheelVolume(e, base);
    localVol.current = v;
    setVol(v);
    cmd('volume', { value: v });
    clearTimeout(volTimer.current);
    volTimer.current = setTimeout(() => {
      localVol.current = null;
      setVol(null);
    }, 1000);
  };
  const volLayer = vol != null && (
    <div className="mini-vol" role="status" aria-label={`Volumen ${Math.round(vol * 100)} %`}>
      <div className="bar"><i style={{ width: vol * 100 + '%' }} /></div>
      <b>{Math.round(vol * 100)} %</b>
    </div>
  );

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
      {!bar && (
        <button className={`mini-ic ${panel ? 'on' : ''}`} onClick={() => setPanel(panel ? null : 'queue')} title={panel ? 'Volver a la carátula' : 'Cola y listas'} aria-label="Cola y listas" aria-pressed={!!panel}>
          <I d={LIST} size={14} />
        </button>
      )}
      <button className="mini-ic" onClick={switchLayout} title={bar ? 'Vista tarjeta' : 'Vista barra'} aria-label={bar ? 'Vista tarjeta' : 'Vista barra'}>
        <I d={bar ? CARD : BAR} size={14} />
      </button>
      <button className="mini-ic" onClick={() => api.closeMini()} title="Volver a la ventana completa (Ctrl+Alt+M)" aria-label="Expandir">
        <I d={EXPAND} size={14} />
      </button>
      <button className="mini-ic" onClick={() => api.miniToTray()} title={closeHint} aria-label={closeHint}>
        <I d={CLOSE} size={14} />
      </button>
    </div>
  );

  if (bar) {
    return (
      <div key="bar" className={`mini mini-bar mini-in ${leaving ? 'leaving' : ''}`} style={{ background: tint }} onWheel={onWheel}>
        <div className="mini-cover" style={{ width: 52, height: 52 }}>{cover ? <img src={cover} alt="" draggable={false} /> : <Disc size={20} />}{volLayer}</div>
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
    <div key="card" className={`mini mini-card mini-in ${leaving ? 'leaving' : ''}`} style={{ background: tint, width: 320, height: 566, zoom, '--tf': textScale(zoom) / zoom }} onWheel={onWheel}>
      {tools}
      {panel ? (
        <div className="mini-panel">
          <div className="mini-tabs" role="tablist">
            <button role="tab" aria-selected={panel === 'queue'} className={panel === 'queue' ? 'on' : ''} onClick={() => setPanel('queue')}>Cola{queue?.total ? ` · ${Math.max(0, queue.total - queue.current - 1)}` : ''}</button>
            <button role="tab" aria-selected={panel === 'lists'} className={panel === 'lists' ? 'on' : ''} onClick={() => setPanel('lists')}>Listas{playlists.length ? ` · ${playlists.length}` : ''}</button>
          </div>
          {panel === 'queue' ? (
            <>
              <div className="mini-scroll">
                <QueueList
                  compact
                  items={queue?.items || []}
                  offset={queue?.offset || 0}
                  current={queue?.current ?? -1}
                  onJump={(i) => cmd('jump', { index: i })}
                  onMove={(from, to) => cmd('move', { from, to })}
                  onRemove={(i) => cmd('remove', { index: i })}
                />
              </div>
              <div className="mini-qfoot">
                {naming ? (
                  <NameField submit={(name) => { cmd('saveQueue', { name }); setNaming(false); setSaved(name); setTimeout(() => setSaved(null), 2500); }} cancel={() => setNaming(false)} />
                ) : saved ? (
                  <span className="mini-saved" role="status">Guardada como «{saved}»</span>
                ) : (
                  <>
                    <button className="qbtn" onClick={() => setNaming(true)} disabled={!queue?.total}>Guardar como lista…</button>
                    <button className="qbtn" onClick={() => cmd('clearUpcoming')} disabled={!queue || queue.current >= queue.total - 1}>Vaciar lo que sigue</button>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="mini-scroll">
              {playlists.length ? (
                <ul className="mini-lists">
                  {playlists.map((l) => (
                    <li key={l.id}>
                      <button onDoubleClick={() => cmd('playPlaylist', { id: l.id })} onKeyDown={(e) => e.key === 'Enter' && cmd('playPlaylist', { id: l.id })} title="Doble clic para reproducir">
                        <span className="qt1">{l.name}</span>
                        <span className="qt2">{l.ids.length} pistas</span>
                      </button>
                      <button className="qx play" onClick={() => cmd('playPlaylist', { id: l.id })} aria-label={`Reproducir ${l.name}`} title="Reproducir"><Play size={12} /></button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="qempty">Todavía no hay listas. Guarda la cola o crea una desde la ventana completa.</div>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="mini-coverbox">
            <div className="mini-cover big">{cover ? <img src={cover} alt="" draggable={false} /> : <Disc size={48} />}{volLayer}</div>
          </div>
          <div className="mini-text" style={{ padding: '14px 20px 2px' }}>
            <div className="mini-t1 tf" style={{ '--fs': '17px' }}>{t?.title || 'Nada sonando'}</div>
            <div className="mini-t2 tf" style={{ '--fs': '13px' }}>{t?.artist || ''}</div>
            {albumLine && <div className="mini-t3 tf" style={{ '--fs': '12.5px' }}>{albumLine}</div>}
          </div>
        </>
      )}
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
