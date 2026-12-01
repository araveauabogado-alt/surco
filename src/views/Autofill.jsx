import { useEffect, useMemo, useState } from 'react';
import Cover from '../components/Cover.jsx';
import { nf } from '../util.js';

const MISSING_LABEL = { year: 'año', genre: 'género', albumArtist: 'artista del álbum', trackNo: 'n.º de pista', trackTotal: 'total de pistas', cover: 'carátula' };

function badgeOf(p, status) {
  if (status === 'done') return ['Aplicado', 'ok'];
  if (status === 'skip') return ['Omitido', 'muted'];
  if (!p) return ['…', 'muted'];
  if (p.remote === 'pending') return ['En cola', 'muted'];
  if (p.remote === 'error') return ['Sin conexión', 'warn'];
  if (!p.fields.length) return ['Nada que agregar', 'muted'];
  if (!p.releaseId) return ['Local', 'ok'];
  return [`${p.score} %`, p.score >= 90 ? 'ok' : 'warn'];
}

export default function Autofill({ api }) {
  const [albums, setAlbums] = useState(null); // lista de álbumes con datos faltantes
  const [props, setProps] = useState({}); // id → propuesta
  const [status, setStatus] = useState({}); // id → done | skip
  const [off, setOff] = useState({}); // "id:campo" → desmarcado
  const [sel, setSel] = useState(null);
  const [progress, setProgress] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [history, setHistory] = useState([]);
  const [filter, setFilter] = useState('pending'); // pending | all

  useEffect(() => {
    const offs = [
      api.onAutofillResult((p) => setProps((s) => ({ ...s, [p.id]: p }))),
      // Las propuestas locales nunca reemplazan un resultado de MusicBrainz que ya llegó.
      api.onAutofillResults((list) => setProps((s) => ({ ...Object.fromEntries(list.map((p) => [p.id, p])), ...s }))),
      api.onAutofillProgress((p) => setProgress(p))
    ];
    api.autofillHistory().then(setHistory);
    return () => {
      offs.forEach((o) => o());
      api.autofillCancel();
    };
  }, [api]);

  const start = async () => {
    setMsg(null);
    setProps({});
    setStatus({});
    setOff({});
    setProgress({ done: 0, total: 0, running: true });
    const list = await api.autofillStart();
    setAlbums(list);
    setSel(list[0]?.id || null);
  };

  const visible = useMemo(() => {
    if (!albums) return [];
    return albums.filter((a) => filter === 'all' || (!status[a.id] && (!props[a.id] || props[a.id].fields.length)));
  }, [albums, props, status, filter]);

  const p = sel ? props[sel] : null;
  const selAlbum = albums?.find((a) => a.id === sel);
  const keysOn = p ? p.fields.filter((f) => !off[`${p.id}:${f.key}`]).map((f) => f.key) : [];

  const next = () => {
    const i = visible.findIndex((a) => a.id === sel);
    const n = visible[i + 1] || visible[i - 1];
    setSel(n ? n.id : null);
  };

  const apply = async (items) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.autofillApply(items);
      setStatus((s) => ({ ...s, ...Object.fromEntries(items.map((it) => [it.id, 'done'])) }));
      setMsg(r.failed.length ? `Se completaron ${nf.format(r.tracks)} pistas; ${r.failed.length} con error (${r.failed[0].error}).` : `Listo: ${nf.format(r.tracks)} pistas de ${nf.format(r.albums)} ${r.albums === 1 ? 'álbum' : 'álbumes'}.`);
      api.autofillHistory().then(setHistory);
    } finally {
      setBusy(false);
    }
  };

  const keysOf = (x) => x.fields.filter((f) => !off[`${x.id}:${f.key}`]).map((f) => f.key);
  const isHigh = (x) => !status[x.id] && x.remote === 'done' && x.releaseId && x.score >= 90 && x.fields.length;
  const isLocal = (x) => !status[x.id] && x.remote === 'none' && x.fields.length;
  const approve = (pred) => {
    const items = Object.values(props).filter(pred).map((x) => ({ id: x.id, keys: keysOf(x) })).filter((it) => it.keys.length);
    if (items.length) apply(items);
  };

  const pickCandidate = async (releaseId) => {
    setBusy(true);
    const np = await api.autofillCandidate(sel, releaseId);
    if (np) setProps((s) => ({ ...s, [np.id]: np }));
    setBusy(false);
  };

  const highCount = Object.values(props).filter(isHigh).length;
  const localCount = Object.values(props).filter(isLocal).length;
  const pendingRemote = Object.values(props).filter((x) => x.remote === 'pending').length;

  if (!albums) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 760 }}>
        <p className="dim" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
          Surco revisa qué álbumes tienen datos faltantes (año, género, artista del álbum, números de pista o carátula), los busca en <strong style={{ color: 'var(--text)' }}>MusicBrainz</strong> y en <strong style={{ color: 'var(--text)' }}>Cover Art Archive</strong>, y deduce lo que puede del nombre de la carpeta. Te muestra cada cambio y <strong style={{ color: 'var(--text)' }}>nada se escribe hasta que lo apruebes</strong>. Todo se puede deshacer.
        </p>
        <span className="note">MusicBrainz permite una consulta por segundo: con muchos álbumes la búsqueda tarda, pero puedes ir revisando a medida que llegan los resultados. Solo se completan datos vacíos; lo que ya tienes no se reemplaza.</span>
        <div><button className="btn primary" style={{ height: 44 }} onClick={start}>Buscar datos faltantes</button></div>
        {history.length > 0 && <History history={history} api={api} setHistory={setHistory} setMsg={setMsg} />}
        {msg && <span className="note" role="status">{msg}</span>}
      </div>
    );
  }

  return (
    <div className="afwrap">
      <div className="head" style={{ alignItems: 'center' }}>
        <div className="chips" style={{ alignItems: 'center' }}>
          <button className={`chip ${filter === 'pending' ? 'on' : ''}`} onClick={() => setFilter('pending')}>Pendientes</button>
          <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>Todos ({nf.format(albums.length)})</button>
          {progress?.running ? (
            <span className="dim" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              MusicBrainz: {nf.format(progress.done)} de {nf.format(progress.total)}…
              <button className="btn small" onClick={() => api.autofillCancel()}>Detener</button>
            </span>
          ) : (
            <span className="dim">{progress?.cancelled ? `Búsqueda detenida (${nf.format(pendingRemote)} sin consultar).` : 'Búsqueda terminada.'} <button className="btn small" onClick={start}>Buscar de nuevo</button></span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" disabled={!localCount || busy} onClick={() => approve(isLocal)} title="Álbumes que se completan sin internet (total de pistas, números desde el nombre de archivo, año de la carpeta…)">Aprobar los {nf.format(localCount)} locales</button>
          <button className="btn" disabled={!highCount || busy} onClick={() => approve(isHigh)}>Aprobar los {nf.format(highCount)} con coincidencia ≥ 90 %</button>
        </div>
      </div>
      {msg && <span className="note" role="status">{msg}</span>}

      <div className="aflayout">
        <div className="aflist" role="listbox" aria-label="Álbumes con datos faltantes">
          {!visible.length && <div className="note" style={{ padding: 16 }}>{progress?.running ? 'Esperando resultados…' : 'No quedan álbumes pendientes.'}</div>}
          {visible.map((a) => {
            const [b, kind] = badgeOf(props[a.id], status[a.id]);
            return (
              <button key={a.id} role="option" aria-selected={sel === a.id} className={`afitem ${sel === a.id ? 'on' : ''}`} onClick={() => setSel(a.id)}>
                <Cover id={a.coverId} className="cover" style={{ width: 40, borderRadius: 5, flexShrink: 0 }} label={<span />} />
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="aft1">{a.title}</span>
                  <span className="aft2">{a.artist} · faltan: {a.missing.map((m) => MISSING_LABEL[m]).join(', ')}</span>
                </span>
                <span className={`afbadge ${kind}`}>{b}</span>
              </button>
            );
          })}
        </div>

        <div className="afdetail">
          {!selAlbum ? (
            <span className="note">Elige un álbum de la lista.</span>
          ) : !p ? (
            <span className="note">Buscando «{selAlbum.title}»…</span>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                {p.cover && !p.coverId ? <img src={p.cover.url} alt="" className="afcover" /> : <Cover id={p.coverId} className="cover" style={{ width: 64, borderRadius: 6 }} label={<span />} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>{p.title} — {p.artist}</div>
                  <div className="mono dim" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.dir}>{p.dir}</div>
                </div>
                <span className={`afbadge ${badgeOf(p, status[p.id])[1]}`}>{badgeOf(p, status[p.id])[0]}</span>
              </div>

              <label className="field" style={{ fontSize: 12 }}>
                Resultado elegido
                {p.candidates?.length ? (
                  <select className="textinput" value={p.releaseId || ''} disabled={busy} onChange={(e) => pickCandidate(e.target.value)}>
                    {!p.releaseId && <option value="">Ninguno con suficiente coincidencia</option>}
                    {p.candidates.map((c) => (
                      <option key={c.id} value={c.id}>{c.score} % · {c.label}</option>
                    ))}
                  </select>
                ) : (
                  <span className="textinput" style={{ display: 'flex', alignItems: 'center' }}>{p.error ? `No se pudo consultar MusicBrainz (${p.error}). Solo se proponen deducciones locales.` : p.match}</span>
                )}
              </label>

              {p.remote === 'pending' && <span className="note">En cola para consultar MusicBrainz (año, género o carátula). Mientras tanto ya puedes aplicar lo que se dedujo sin internet.</span>}
              {p.fields.length ? (
                <div className="aftable">
                  <div className="afrow afhead"><span /><span>Campo</span><span>Actual</span><span>Propuesto</span><span>Origen</span></div>
                  {p.fields.map((f) => {
                    const k = `${p.id}:${f.key}`;
                    const on = !off[k];
                    return (
                      <label key={f.key} className="afrow" style={{ background: on ? 'var(--selRow)' : 'transparent' }}>
                        <input type="checkbox" className="check" checked={on} onChange={() => setOff((s) => ({ ...s, [k]: !s[k] }))} />
                        <span style={{ color: 'var(--text2)' }}>{f.label}</span>
                        <span style={{ color: 'var(--faint)' }} className="ell">{f.current}</span>
                        <span style={{ fontWeight: 500 }} className="ell">{f.proposed}</span>
                        <span className="dim">{f.source}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <span className="note">No hay nada que agregar para este álbum con la información disponible.</span>
              )}

              <div style={{ marginTop: 'auto', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <button className="btn primary" style={{ height: 42 }} disabled={!keysOn.length || busy || status[p.id] === 'done'} onClick={async () => { await apply([{ id: p.id, keys: keysOn }]); next(); }}>
                  {busy ? 'Guardando…' : keysOn.length ? `Aplicar ${keysOn.length} ${keysOn.length === 1 ? 'cambio' : 'cambios'}` : 'Nada seleccionado'}
                </button>
                <button className="btn" style={{ height: 42 }} disabled={busy} onClick={() => { setStatus((s) => ({ ...s, [p.id]: 'skip' })); next(); }}>Omitir este álbum</button>
                <span style={{ flex: 1 }} />
                <span className="note">Fuentes: MusicBrainz · Cover Art Archive · carpeta y nombres de archivo.</span>
              </div>
            </>
          )}
        </div>
      </div>
      {history.length > 0 && <History history={history} api={api} setHistory={setHistory} setMsg={setMsg} />}
    </div>
  );
}

function History({ history, api, setHistory, setMsg }) {
  const [busy, setBusy] = useState(false);
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 style={{ margin: '6px 0 0', fontSize: 15 }}>Cambios aplicados</h2>
      {history.slice(0, 5).map((h) => (
        <div key={h.id} className="folder">
          <span style={{ flex: 1 }}>{new Date(h.at).toLocaleString('es-CL')} · {nf.format(h.albums)} {h.albums === 1 ? 'álbum' : 'álbumes'} · {nf.format(h.tracks)} pistas</span>
          <button
            className="btn small"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await api.autofillUndo(h.id);
              setMsg(`Se deshizo: ${nf.format(r.reverted)} pistas vuelven a como estaban.`);
              setHistory(await api.autofillHistory());
              setBusy(false);
            }}
          >
            Deshacer
          </button>
        </div>
      ))}
    </section>
  );
}
