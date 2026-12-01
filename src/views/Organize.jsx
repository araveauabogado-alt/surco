import { useEffect, useState } from 'react';
import { nf } from '../util.js';

const PRESETS = [
  ['Artista / Año - Álbum', '{artista_album}/{año} - {album}/{n} {titulo}'],
  ['Artista / Álbum', '{artista_album}/{album}/{n} {titulo}'],
  ['Género / Artista / Álbum', '{genero}/{artista_album}/{album}/{n} - {titulo}'],
  ['Por formato', '{formato}/{artista_album} - {album}/{n} {titulo}'],
  ['Con disco', '{artista_album}/{año} - {album}/{disco}-{n} {titulo}']
];
const TOKENS = ['artista', 'artista_album', 'album', 'año', 'n', 'disco', 'titulo', 'genero', 'formato'];

export default function Organize({ api, settings, saveSettings, selectionIds, beforeMove, libVersion }) {
  const [pattern, setPattern] = useState(settings.pattern);
  const [scope, setScope] = useState(selectionIds.length ? 'selection' : 'all');
  const [moves, setMoves] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const ids = scope === 'selection' ? selectionIds : null;

  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const m = await api.planOrganize(pattern, ids);
      if (live) setMoves(m);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [pattern, scope, selectionIds.length, api, libVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadHistory = () => api.organizeHistory().then(setHistory);
  useEffect(() => {
    loadHistory();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = async () => {
    setConfirm(false);
    setBusy(true);
    const resume = beforeMove();
    try {
      const res = await api.applyOrganize(pattern, ids);
      setResult(res);
      await saveSettings({ pattern });
    } finally {
      resume();
      setBusy(false);
      loadHistory();
    }
  };

  const undo = async (id) => {
    setBusy(true);
    const resume = beforeMove();
    try {
      const res = await api.undoOrganize(id);
      setResult({ undone: res.reverted, failed: res.failed });
    } finally {
      resume();
      setBusy(false);
      loadHistory();
    }
  };

  const insert = (tok) => setPattern((p) => p + `{${tok}}`);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 980 }}>
      <p className="dim" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
        Mueve y renombra tus archivos según sus metadatos, dentro de cada carpeta vigilada. Nada se toca hasta que confirmes, y cada operación se puede deshacer.
      </p>
      <label className="field" style={{ fontSize: 13 }}>
        Patrón de carpetas y nombre de archivo
        <input className="textinput mono" style={{ height: 44, fontSize: 14 }} value={pattern} onChange={(e) => setPattern(e.target.value)} spellCheck={false} />
      </label>
      <div className="chips">
        {PRESETS.map(([label, p]) => (
          <button key={label} className={`chip ${pattern === p ? 'on' : ''}`} onClick={() => setPattern(p)}>{label}</button>
        ))}
      </div>
      <div className="tokens">
        <span>Insertar:</span>
        {TOKENS.map((t) => (
          <button key={t} onClick={() => insert(t)}>{`{${t}}`}</button>
        ))}
      </div>
      <div className="chips" style={{ alignItems: 'center' }}>
        <span className="dim">Aplicar a:</span>
        <button className={`chip ${scope === 'all' ? 'on' : ''}`} onClick={() => setScope('all')}>Toda la biblioteca</button>
        <button className={`chip ${scope === 'selection' ? 'on' : ''}`} disabled={!selectionIds.length} onClick={() => setScope('selection')}>
          Selección de Edición masiva ({nf.format(selectionIds.length)})
        </button>
      </div>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn primary" style={{ height: 44 }} disabled={!moves?.length || busy} onClick={() => setConfirm(true)}>
          {busy ? 'Trabajando…' : `Mover ${nf.format(moves?.length || 0)} archivos`}
        </button>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text2)', fontSize: 13 }}>
          <input type="checkbox" className="check" checked={settings.moveSidecars} onChange={(e) => saveSettings({ moveSidecars: e.target.checked })} />
          Llevar carátulas, .cue y .log junto al audio
        </label>
      </div>
      {result && (
        <div className={`note ${result.failed?.length ? 'err' : ''}`} role="status">
          {result.undone != null ? `Se deshizo: ${result.undone} archivos vuelven a su lugar.` : `Listo: ${result.moved} archivos movidos.`}
          {result.failed?.length ? ` ${result.failed.length} no se pudieron mover:` : ''}
          {result.failed?.slice(0, 6).map((f, i) => <div key={i}>{(f.from || f.path || '').split(/[\\/]/).pop()}: {f.error}</div>)}
        </div>
      )}
      <div className="previewlist">
        <div className="ph">
          <span>Vista previa</span>
          <span>{moves ? (moves.length ? `${nf.format(moves.length)} archivos cambian de lugar` : 'Todo ya está ordenado') : 'Calculando…'}</span>
        </div>
        {moves?.slice(0, 150).map((m) => (
          <div className="pr" key={m.from}>
            <span className="from" title={m.from}>{m.fromRel}</span>
            <span className="to" title={m.to}>→ {m.toRel}</span>
          </div>
        ))}
        {moves?.length > 150 && <div className="pr dim">…y {nf.format(moves.length - 150)} más</div>}
      </div>
      {history.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 style={{ margin: '10px 0 0', fontSize: 15 }}>Operaciones recientes</h2>
          {history.map((h) => (
            <div key={h.id} className="folder">
              <span style={{ flex: 1 }}>{new Date(h.at).toLocaleString('es-CL')} · {nf.format(h.count)} archivos</span>
              <button className="btn small" disabled={busy} onClick={() => undo(h.id)}>Deshacer</button>
            </div>
          ))}
        </section>
      )}
      {confirm && (
        <div className="modalback" role="dialog" aria-modal="true" aria-labelledby="cf-title">
          <div className="modal">
            <h2 id="cf-title">¿Mover {nf.format(moves.length)} archivos?</h2>
            <span className="note">Se renombrarán y moverán según el patrón. Las carpetas que queden vacías se eliminan. Podrás deshacerlo desde esta misma pantalla.</span>
            <div className="actions">
              <button className="btn" onClick={() => setConfirm(false)}>Cancelar</button>
              <button className="btn primary" onClick={apply} autoFocus>Mover archivos</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
