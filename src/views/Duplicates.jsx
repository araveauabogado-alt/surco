import { useEffect, useMemo, useState } from 'react';
import { fmtBytes, nf } from '../util.js';

const MODES = [
  ['audio', 'Huella acústica', 'Compara cómo suena cada pista: encuentra la misma grabación aunque esté en otro formato, con otro nombre o con etiquetas distintas. La primera vez tarda (alrededor de 1 segundo por pista candidata); después se guarda.'],
  ['tags', 'Etiquetas', 'Mismo artista y título, con duración parecida. Instantáneo, pero no detecta copias mal etiquetadas.'],
  ['hash', 'Archivo idéntico', 'Archivos exactamente iguales, byte a byte (copias repetidas en distintas carpetas).']
];

export default function Duplicates({ api, tracksById, player }) {
  const [mode, setMode] = useState('audio');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null); // { groups: [{ids, keep}], errors }
  const [keep, setKeep] = useState({}); // índice de grupo → id a conservar
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => api.onDupesProgress((p) => setProgress(p)), [api]);

  const groups = useMemo(() => (result?.groups || []).map((g) => ({ ...g, tracks: g.ids.map((id) => tracksById.get(id)).filter(Boolean) })).filter((g) => g.tracks.length > 1), [result, tracksById]);

  const run = async () => {
    setRunning(true);
    setProgress(null);
    setDone(null);
    const res = await api.findDupes(mode);
    setRunning(false);
    if (res.cancelled) return;
    setResult(res);
    setKeep(Object.fromEntries(res.groups.map((g, i) => [i, g.keep])));
  };

  const toRemove = groups.flatMap((g, i) => g.tracks.filter((t) => t.id !== (keep[i] ?? g.keep)));
  const bytes = toRemove.reduce((s, t) => s + (t.size || 0), 0);

  const trash = async () => {
    setConfirm(false);
    const ids = toRemove.map((t) => t.id);
    const merge = {};
    groups.forEach((g, i) => g.tracks.forEach((t) => t.id !== (keep[i] ?? g.keep) && (merge[t.id] = keep[i] ?? g.keep)));
    const resume = player.release(ids);
    const res = await api.trash(ids, merge);
    resume();
    setDone(res);
    setResult(null);
  };

  const info = MODES.find((m) => m[0] === mode);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1100 }}>
      <div className="chips" style={{ alignItems: 'center' }}>
        <span className="dim">Comparar por:</span>
        {MODES.map(([k, label]) => (
          <button key={k} className={`chip ${mode === k ? 'on' : ''}`} onClick={() => { setMode(k); setResult(null); }} disabled={running}>{label}</button>
        ))}
      </div>
      <span className="note" style={{ fontSize: 13 }}>{info[2]}</span>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={run} disabled={running}>{running ? 'Buscando…' : result ? 'Buscar de nuevo' : 'Buscar duplicados'}</button>
        {running && mode === 'audio' && <button className="btn" onClick={() => api.cancelDupes()}>Cancelar</button>}
        {running && progress?.total > 0 && (
          <div style={{ flex: 1, minWidth: 220, maxWidth: 420 }}>
            <div className="dim">{mode === 'audio' ? 'Analizando el sonido' : 'Comparando archivos'}: {nf.format(progress.done)} de {nf.format(progress.total)}</div>
            <div className="progress"><div style={{ width: (progress.done / progress.total) * 100 + '%' }} /></div>
          </div>
        )}
      </div>

      {done && (
        <div className={`note ${done.failed.length ? 'err' : ''}`} role="status">
          {nf.format(done.trashed)} {done.trashed === 1 ? 'archivo enviado' : 'archivos enviados'} a la papelera de Windows (puedes recuperarlos desde ahí).
          {done.failed.slice(0, 5).map((f) => <div key={f.path}>{f.path.split(/[\\/]/).pop()}: {f.error}</div>)}
        </div>
      )}

      {result && (
        <>
          <div className="head" style={{ alignItems: 'flex-end' }}>
            <span style={{ color: 'var(--text2)' }}>
              {groups.length ? `${nf.format(groups.length)} ${groups.length === 1 ? 'grupo' : 'grupos'} · ${nf.format(groups.reduce((s, g) => s + g.tracks.length, 0))} archivos · ${fmtBytes(bytes)} recuperables` : 'No se encontraron duplicados.'}
            </span>
            {groups.length > 0 && (
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn" onClick={() => setKeep(Object.fromEntries(groups.map((g, i) => [i, g.keep])))}>Conservar la mejor calidad en todos</button>
                <button className="btn primary" disabled={!toRemove.length} onClick={() => setConfirm(true)}>Mover {nf.format(toRemove.length)} a la papelera</button>
              </div>
            )}
          </div>
          {result.errors?.length > 0 && <span className="note warn">{result.errors.length} archivos no se pudieron analizar (por ejemplo: {result.errors[0].path.split(/[\\/]/).pop()}).</span>}
          {groups.map((g, i) => {
            const kept = keep[i] ?? g.keep;
            const head = g.tracks.find((t) => t.id === kept) || g.tracks[0];
            return (
              <section key={g.ids.join()} className="previewlist">
                <div className="ph" style={{ textTransform: 'none', letterSpacing: 0, fontSize: 13, color: 'var(--text)' }}>
                  <span><strong>{head.title}</strong> <span className="dim">· {head.artist || 'Artista desconocido'}</span></span>
                  <span className="dim">{g.tracks.length} copias</span>
                </div>
                {g.tracks.map((t) => {
                  const on = t.id === kept;
                  return (
                    <label key={t.id} className="duprow" style={{ background: on ? 'var(--selRow)' : 'transparent' }}>
                      <input type="radio" name={`g${i}`} className="check" checked={on} onChange={() => setKeep({ ...keep, [i]: t.id })} />
                      <span className="mono" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: on ? 'var(--text)' : 'var(--muted)' }} title={t.path}>{t.path}</span>
                      <span className="mono" style={{ width: 110, color: 'var(--text2)' }}>{t.format}</span>
                      <span className="mono" style={{ width: 70, textAlign: 'right', color: 'var(--muted)' }}>{fmtBytes(t.size || 0)}</span>
                      <span style={{ width: 80, fontSize: 12, color: on ? 'var(--accent)' : 'var(--muted)' }}>{on ? 'Conservar' : 'Descartar'}</span>
                    </label>
                  );
                })}
              </section>
            );
          })}
          {groups.length > 0 && <span className="note">Las reproducciones de los archivos descartados se suman al que conservas.</span>}
        </>
      )}

      {confirm && (
        <div className="modalback" role="dialog" aria-modal="true" aria-labelledby="dp-title">
          <div className="modal">
            <h2 id="dp-title">¿Enviar {nf.format(toRemove.length)} archivos a la papelera?</h2>
            <span className="note">Se liberan {fmtBytes(bytes)}. Los archivos quedan en la papelera de reciclaje de Windows y puedes restaurarlos desde ahí.</span>
            <div className="actions">
              <button className="btn" onClick={() => setConfirm(false)}>Cancelar</button>
              <button className="btn primary" onClick={trash} autoFocus>Enviar a la papelera</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
