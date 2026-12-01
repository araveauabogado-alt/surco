import { useState } from 'react';
import { DEFAULT_EQ, EQ_LABELS, EQ_PRESETS } from '../eq.js';
import { Close } from '../icons.jsx';

const fmt = (g) => (g > 0 ? '+' : g < 0 ? '−' : '') + Math.abs(g).toFixed(Math.abs(g) % 1 ? 1 : 0);

function curvePath(gains, W, H) {
  const x0 = 24, step = (W - 48) / 9;
  const pts = gains.map((g, i) => [x0 + i * step, H / 2 - g * (H / 2 - 6) / 12]);
  let d = `M0 ${pts[0][1]} L${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const mx = (ax + bx) / 2;
    d += ` C${mx} ${ay} ${mx} ${by} ${bx} ${by}`;
  }
  return d + ` L${W} ${pts[pts.length - 1][1]}`;
}

export default function Equalizer({ eq: eqIn, onChange, onClose }) {
  const eq = { ...DEFAULT_EQ, ...eqIn };
  const [naming, setNaming] = useState(null);
  const set = (patch) => onChange({ ...eq, ...patch });
  const allPresets = [
    ...Object.entries(EQ_PRESETS).map(([k, p]) => ({ key: k, ...p })),
    ...Object.entries(eq.custom || {}).map(([name, p]) => ({ key: `custom:${name}`, name, ...p, custom: true }))
  ];
  const W = 600, H = 90;
  const curve = curvePath(eq.gains, W, H);

  return (
    <div className="eqpanel" role="dialog" aria-label="Ecualizador">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 17, flex: 1 }}>Ecualizador</h2>
        <button className={`switch ${eq.on ? 'on' : ''}`} role="switch" aria-checked={eq.on} aria-label="Activar ecualizador" onClick={() => set({ on: !eq.on })}><span /></button>
        <span className="dim" style={{ width: 80 }}>{eq.on ? 'Activado' : 'Desactivado'}</span>
        <button className="iconbtn" onClick={onClose} aria-label="Cerrar"><Close /></button>
      </div>
      <div className="chips">
        {allPresets.map((p) => (
          <span key={p.key} style={{ display: 'inline-flex' }}>
            <button className={`chip ${eq.preset === p.key ? 'on' : ''}`} onClick={() => set({ preset: p.key, gains: [...p.gains], preamp: p.preamp, on: true })}>{p.name}</button>
            {p.custom && eq.preset === p.key && (
              <button className="chip" aria-label={`Borrar preset ${p.name}`} title="Borrar este preset" onClick={() => { const custom = { ...eq.custom }; delete custom[p.name]; set({ custom, preset: 'custom' }); }}>✕</button>
            )}
          </span>
        ))}
        {eq.preset === 'custom' && <span className="chip on">Personalizado</span>}
      </div>
      <div className="eqbox" style={{ opacity: eq.on ? 1 : 0.5 }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" style={{ height: H }}>
          <line x1="0" y1={H / 2} x2={W} y2={H / 2} stroke="var(--border2)" strokeDasharray="4 4" />
          <path d={`${curve} L${W} ${H / 2} L0 ${H / 2} Z`} fill="var(--accent)" fillOpacity="0.08" />
          <path d={curve} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="eqbands">
          {eq.gains.map((g, i) => (
            <div key={i} className="eqband">
              <span className="mono" style={{ fontSize: 11, color: g ? 'var(--accent)' : 'var(--muted)' }}>{fmt(g)}</span>
              <input
                className="eqs"
                type="range"
                min="-12"
                max="12"
                step="0.5"
                value={g}
                aria-label={`${EQ_LABELS[i]} Hz`}
                onChange={(e) => { const gains = [...eq.gains]; gains[i] = Number(e.target.value); set({ gains, preset: 'custom', on: true }); }}
                onDoubleClick={() => { const gains = [...eq.gains]; gains[i] = 0; set({ gains, preset: 'custom' }); }}
              />
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{EQ_LABELS[i]}</span>
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 260, fontSize: 13, color: 'var(--text2)' }}>
          Preamplificador
          <input className="range" type="range" min="-12" max="0" step="0.5" value={eq.preamp} style={{ '--p': ((eq.preamp + 12) / 12) * 100 + '%' }} onChange={(e) => set({ preamp: Number(e.target.value) })} />
          <span className="mono" style={{ width: 56, textAlign: 'right', color: 'var(--text)' }}>{fmt(eq.preamp)} dB</span>
        </label>
        <button className="btn small" onClick={() => set({ preset: 'flat', gains: [...EQ_PRESETS.flat.gains], preamp: 0 })}>Restablecer</button>
        {naming === null ? (
          <button className="btn small" onClick={() => setNaming('')}>Guardar como preset…</button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); const n = naming.trim(); if (!n) return; set({ custom: { ...eq.custom, [n]: { gains: [...eq.gains], preamp: eq.preamp } }, preset: `custom:${n}` }); setNaming(null); }} style={{ display: 'flex', gap: 6 }}>
            <input className="textinput" autoFocus placeholder="Nombre del preset" value={naming} onChange={(e) => setNaming(e.target.value)} style={{ height: 32, width: 160 }} />
            <button className="btn small primary" type="submit">Guardar</button>
            <button className="btn small" type="button" onClick={() => setNaming(null)}>Cancelar</button>
          </form>
        )}
      </div>
      <span className="note">El preamplificador baja el volumen general para que las bandas subidas no distorsionen. Doble clic en una banda la deja en 0. Apagado, el audio sale sin procesar.</span>
    </div>
  );
}
