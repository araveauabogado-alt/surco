import logotipo from '../../build/brand/surco-logotipo.svg';
import { useEffect, useState } from 'react';
import { fmtBytes, nf } from '../util.js';

const NAV = [
  ['albums', 'Álbumes'],
  ['artists', 'Artistas'],
  ['playlists', 'Listas']
];
// «Análisis» es un menú desplegable; sus datos (p. ej. pistas incompletas) solo se ven abierto.
export const ANALYSIS = [
  ['analysis', 'Resumen'],
  ['genres', 'Géneros'],
  ['missing', 'Datos faltantes']
];
const isAnalysis = (v) => ANALYSIS.some(([k]) => k === v);

export default function Sidebar({ view, go, stats, scan, folders }) {
  const active = view === 'album' ? 'albums' : view === 'artist' ? 'artists' : view;
  const [open, setOpen] = useState(isAnalysis(active));
  useEffect(() => {
    if (isAnalysis(active)) setOpen(true);
  }, [active]);
  const navBtn = ([k, label], sub = false) => (
    <button key={k} className={`navbtn ${sub ? 'sub' : ''} ${active === k ? 'on' : ''}`} onClick={() => go(k)} aria-current={active === k ? 'page' : undefined}>
      {label}
      {k === 'missing' && stats.incomplete > 0 && <span className="count" title="Pistas con datos incompletos">{nf.format(stats.incomplete)}</span>}
    </button>
  );
  return (
    <nav className="sidebar" aria-label="Secciones">
      <div className="brand"><img src={logotipo} alt="Surco" draggable={false} /></div>
      <div className="navgroup">
        <span className="navlabel">Biblioteca</span>
        {NAV.map((n) => navBtn(n))}
        <button
          className={`navbtn navfold ${open ? 'open' : ''} ${isAnalysis(active) && !open ? 'on' : ''}`}
          aria-expanded={open}
          onClick={() => {
            if (!open) {
              setOpen(true);
              if (!isAnalysis(active)) go('analysis');
            } else setOpen(false);
          }}
        >
          Análisis
          <svg className="chev" aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        {open && ANALYSIS.map((n) => navBtn(n, true))}
        {navBtn(['settings', 'Ajustes'])}
      </div>
      <div className="navgroup">
        <span className="navlabel">Carpetas vigiladas</span>
        {folders.length ? (
          folders.map((f) => (
            <span key={f} className="mono" style={{ padding: '6px 10px', color: 'var(--text2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f}>
              {f}
            </span>
          ))
        ) : (
          <span className="dim" style={{ padding: '0 10px' }}>Ninguna todavía</span>
        )}
      </div>
      <div className="stats" aria-live="polite">
        <div><strong>{nf.format(stats.tracks)} pistas · {nf.format(stats.albums)} álbumes</strong></div>
        <div>{fmtBytes(stats.bytes)}</div>
        {open && stats.incomplete > 0 && <div style={{ color: 'var(--warn)' }}>{nf.format(stats.incomplete)} con datos incompletos</div>}
        {scan?.running && (
          <>
            <div>Leyendo… {scan.total ? `${nf.format(scan.done)} de ${nf.format(scan.total)}` : ''}</div>
            <div className="progress"><div style={{ width: scan.total ? (scan.done / scan.total) * 100 + '%' : '15%' }} /></div>
          </>
        )}
      </div>
    </nav>
  );
}
