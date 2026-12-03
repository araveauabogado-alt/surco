import logotipo from '../../build/brand/surco-logotipo.svg';
import { fmtBytes, nf } from '../util.js';

const NAV = [
  ['albums', 'Álbumes'],
  ['artists', 'Artistas'],
  ['playlists', 'Listas'],
  ['tracks', 'Edición masiva'],
  ['autofill', 'Completar datos'],
  ['organize', 'Organizar archivos'],
  ['dupes', 'Duplicados'],
  ['settings', 'Ajustes']
];

export default function Sidebar({ view, go, stats, scan, folders }) {
  const active = view === 'album' ? 'albums' : view === 'artist' ? 'artists' : view;
  return (
    <nav className="sidebar" aria-label="Secciones">
      <div className="brand"><img src={logotipo} alt="Surco" draggable={false} /></div>
      <div className="navgroup">
        <span className="navlabel">Biblioteca</span>
        {NAV.map(([k, label]) => (
          <button key={k} className={`navbtn ${active === k ? 'on' : ''}`} onClick={() => go(k)} aria-current={active === k ? 'page' : undefined}>
            {label}
            {k === 'tracks' && stats.incomplete > 0 && <span className="count" title="Pistas con datos incompletos">{nf.format(stats.incomplete)}</span>}
          </button>
        ))}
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
        {stats.incomplete > 0 && <div style={{ color: 'var(--warn)' }}>{nf.format(stats.incomplete)} con datos incompletos</div>}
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
