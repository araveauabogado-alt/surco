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
  const [mode, setMode] = useState(settings.organizeMode || 'folders');
  const [pattern, setPattern] = useState(settings.pattern);
  const [renameFiles, setRenameFiles] = useState(!!settings.renameFiles);
  const [scope, setScope] = useState(selectionIds.length ? 'selection' : 'all');
  const [planRes, setPlanRes] = useState(null); // { rows, files, skipped }
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const ids = scope === 'selection' ? selectionIds : null;
  const opts = { mode, pattern, ids, renameFiles };

  useEffect(() => {
    let live = true;
    setPlanRes(null);
    const t = setTimeout(async () => {
      const r = await api.planOrganize(opts);
      if (live) setPlanRes(r);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [mode, pattern, renameFiles, scope, selectionIds.length, api, libVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadHistory = () => api.organizeHistory().then(setHistory);
  useEffect(() => {
    loadHistory();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pickMode = (m) => {
    setMode(m);
    saveSettings({ organizeMode: m });
  };

  const apply = async () => {
    setConfirm(false);
    setBusy(true);
    const resume = beforeMove();
    try {
      setResult(await api.applyOrganize(opts));
      if (mode === 'pattern') await saveSettings({ pattern });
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

  const rows = planRes?.rows || [];
  const dirs = rows.filter((r) => r.isDir).length;
  const summary = !planRes
    ? 'Calculando…'
    : !rows.length
      ? 'Todo ya está ordenado'
      : [dirs ? `${nf.format(dirs)} ${dirs === 1 ? 'carpeta se renombra' : 'carpetas se renombran'}` : null, rows.length - dirs ? `${nf.format(rows.length - dirs)} ${rows.length - dirs === 1 ? 'archivo cambia' : 'archivos cambian'} de lugar` : null].filter(Boolean).join(' · ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 980 }}>
      <div className="chips" style={{ alignItems: 'center' }}>
        <span className="dim">Modo:</span>
        <button className={`chip ${mode === 'folders' ? 'on' : ''}`} onClick={() => pickMode('folders')}>Carpetas «Artista del álbum - Álbum»</button>
        <button className={`chip ${mode === 'pattern' ? 'on' : ''}`} onClick={() => pickMode('pattern')}>Patrón personalizado</button>
      </div>

      {mode === 'folders' ? (
        <>
          <p className="dim" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
            Cada álbum va en una carpeta llamada <span className="mono" style={{ color: 'var(--text)' }}>Artista del álbum - Álbum</span>. Las carpetas que ya cumplen ese formato <strong style={{ color: 'var(--text)' }}>no se tocan</strong> (da igual mayúsculas, tildes o un agregado como «(2019)» o «[FLAC]»). Las que no, se renombran en su mismo lugar con todo su contenido, y los archivos sueltos se agrupan en una carpeta nueva.
          </p>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text2)', fontSize: 13 }}>
            <input type="checkbox" className="check" checked={renameFiles} onChange={(e) => { setRenameFiles(e.target.checked); saveSettings({ renameFiles: e.target.checked }); }} />
            Renombrar también los archivos como <span className="mono">01 Título</span>
          </label>
        </>
      ) : (
        <>
          <p className="dim" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>Mueve y renombra carpetas y archivos según un patrón, dentro de cada carpeta vigilada.</p>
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
              <button key={t} onClick={() => setPattern((p) => p + `{${t}}`)}>{`{${t}}`}</button>
            ))}
          </div>
        </>
      )}

      <div className="chips" style={{ alignItems: 'center' }}>
        <span className="dim">Aplicar a:</span>
        <button className={`chip ${scope === 'all' ? 'on' : ''}`} onClick={() => setScope('all')}>Toda la biblioteca</button>
        <button className={`chip ${scope === 'selection' ? 'on' : ''}`} disabled={!selectionIds.length} onClick={() => setScope('selection')}>
          Selección de Edición masiva ({nf.format(selectionIds.length)})
        </button>
      </div>

      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn primary" style={{ height: 44 }} disabled={!rows.length || busy} onClick={() => setConfirm(true)}>
          {busy ? 'Trabajando…' : 'Aplicar cambios'}
        </button>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text2)', fontSize: 13 }}>
          <input type="checkbox" className="check" checked={settings.moveSidecars} onChange={(e) => saveSettings({ moveSidecars: e.target.checked })} />
          Llevar carátulas, .cue y .log junto al audio
        </label>
      </div>
      {result && (
        <div className={`note ${result.failed?.length ? 'err' : ''}`} role="status">
          {result.undone != null ? `Se deshizo: ${nf.format(result.undone)} archivos vuelven a su lugar.` : `Listo: ${nf.format(result.moved)} archivos en su lugar.`}
          {result.failed?.length ? ` ${result.failed.length} no se pudieron mover:` : ''}
          {result.failed?.slice(0, 6).map((f, i) => <div key={i}>{(f.from || f.path || '').split(/[\\/]/).pop()}: {f.error}</div>)}
        </div>
      )}

      <div className="previewlist">
        <div className="ph">
          <span>Vista previa</span>
          <span>{summary}</span>
        </div>
        {rows.slice(0, 200).map((m) => (
          <div className="pr" key={m.from}>
            <span className="from" title={m.from}>{m.isDir ? `Carpeta: ${m.fromRel}` : m.fromRel}</span>
            <span className="to" title={m.to}>→ {m.toRel}{m.isDir ? `  (${nf.format(m.count)} ${m.count === 1 ? 'pista' : 'pistas'})` : ''}</span>
          </div>
        ))}
        {rows.length > 200 && <div className="pr dim">…y {nf.format(rows.length - 200)} más</div>}
      </div>
      {planRes?.skipped > 0 && <span className="note warn">{nf.format(planRes.skipped)} pistas no tienen nombre de álbum y no se tocan. Complétalas en Edición masiva.</span>}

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
            <h2 id="cf-title">¿Aplicar los cambios?</h2>
            <span className="note">{summary} ({nf.format(planRes.files)} archivos en total). Las carpetas que queden vacías se eliminan. Podrás deshacerlo desde esta misma pantalla.</span>
            <div className="actions">
              <button className="btn" onClick={() => setConfirm(false)}>Cancelar</button>
              <button className="btn primary" onClick={apply} autoFocus>Aplicar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
