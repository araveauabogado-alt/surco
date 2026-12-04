import { useDeferredValue, useMemo, useState } from 'react';
import Cover from '../components/Cover.jsx';
import { albumKey, compareText, nf } from '../util.js';
import { fold } from '../../electron/textkey.js';
import { EMPTY_RULES, buildGroups, collectGenres, genreKey, planOf, toMta, toPlanText } from '../genres.js';

// Análisis › Géneros. Solo diagnóstico: Surco agrupa las variantes de cada género y
// deja decidir la forma correcta; los cambios se aplican fuera (acción de Mp3tag).
export default function Genres({ tracks, albums, rules: saved, saveRules, openAlbum, showInFolder, api }) {
  const rules = { ...EMPTY_RULES, ...(saved || {}) };
  const entries = useMemo(() => collectGenres(tracks, albumKey), [tracks]);
  const groups = useMemo(() => buildGroups(entries, rules), [entries, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(() => planOf(groups), [groups]);
  const albumsByKey = useMemo(() => new Map(albums.map((a) => [a.key, a])), [albums]);
  const pathOf = useMemo(() => {
    const m = new Map(tracks.map((t) => [t.id, t.path]));
    return (id) => m.get(id);
  }, [tracks]);

  const [filter, setFilter] = useState('variants');
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);
  const [sel, setSel] = useState(null);
  const [msg, setMsg] = useState('');

  const withVariants = groups.filter((g) => g.members.length > 1);
  const visible = useMemo(() => {
    let l = filter === 'variants' ? groups.filter((g) => g.members.length > 1 || g.custom) : filter === 'pending' ? groups.filter((g) => g.pending && !g.ok) : groups;
    if (dq.trim()) {
      const f = fold(dq.trim());
      const k = genreKey(dq);
      l = l.filter((g) => g.id === k || g.members.some((m) => fold(m.value).includes(f)) || fold(g.canon).includes(f));
    }
    return l.sort((a, b) => (filter === 'all' ? b.tracks - a.tracks : b.pending - a.pending || b.tracks - a.tracks) || compareText(a.canon, b.canon));
  }, [groups, filter, dq]);
  const cur = groups.find((g) => g.id === sel) || null;

  const set = (patch) => saveRules({ ...rules, ...patch });
  const setCanon = (g, value) => {
    const canon = { ...rules.canon };
    if (!value || value === g.suggested) delete canon[g.id];
    else canon[g.id] = value;
    set({ canon });
  };
  const toggleDetach = (value) => {
    const detach = { ...rules.detach };
    if (detach[value]) delete detach[value];
    else detach[value] = true;
    set({ detach });
  };
  const keepApart = (g) => {
    const detach = { ...rules.detach };
    for (const m of g.members) if (m.value !== g.canon) detach[m.value] = true;
    set({ detach });
  };
  const mergeInto = (g, target) => {
    if (!target || target === g.id) return;
    set({ merge: { ...rules.merge, [g.id]: target } });
    setSel(target);
  };
  const unmerge = (id) => {
    const merge = { ...rules.merge };
    delete merge[id];
    set({ merge });
  };
  const toggleOk = (g) => {
    const ok = { ...rules.ok };
    if (ok[g.id]) delete ok[g.id];
    else ok[g.id] = true;
    set({ ok });
  };

  const total = plan.reduce((n, p) => n + p.tracks.length, 0);
  const save = async (kind) => {
    if (!plan.length) return;
    const r = await api.saveAnalysis('Surco · Homologar géneros', kind === 'mta' ? toMta(plan) : toPlanText(plan, pathOf), kind);
    if (r?.ok) setMsg(kind === 'mta'
      ? 'Acción guardada. Cópiala a %APPDATA%\\Mp3tag\\data\\actions, reinicia Mp3tag, selecciona tus canciones y ejecuta Acciones › «Surco · Homologar géneros». Surco verá los cambios solo.'
      : 'Lista guardada.');
  };

  // Grupos unidos a mano dentro del actual (para poder deshacerlo).
  const mergedHere = cur ? Object.entries(rules.merge).filter(([, to]) => to === cur.id).map(([from]) => from) : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0, flex: 1 }}>
      <span className="note">
        Surco agrupa las variantes de cada género (mayúsculas, guiones, «&», ancho completo, japonés) y propone la forma más usada. Tú decides; tus decisiones se guardan en Surco y nunca en los archivos. Los cambios se aplican en bloque con una acción de Mp3tag.
      </span>
      <div className="gen-plan">
        <div>
          <strong>{nf.format(plan.length)} cambios · {nf.format(total)} pistas</strong>
          <span className="dim"> · {nf.format(groups.length)} géneros, {nf.format(withVariants.length)} con variantes</span>
        </div>
        <span style={{ flex: 1 }} />
        <button className="btn small" onClick={() => save('txt')} disabled={!plan.length}>Exportar lista</button>
        <button className="btn primary small" onClick={() => save('mta')} disabled={!plan.length}>Crear acción de Mp3tag</button>
      </div>
      {msg && <span className="note" role="status" style={{ color: 'var(--text)' }}>{msg} <button className="linkish" onClick={() => setMsg('')}>Cerrar</button></span>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className={`chip ${filter === 'variants' ? 'on' : ''}`} onClick={() => setFilter('variants')}>Con variantes ({nf.format(withVariants.length)})</button>
        <button className={`chip ${filter === 'pending' ? 'on' : ''}`} onClick={() => setFilter('pending')}>Por revisar ({nf.format(groups.filter((g) => g.pending && !g.ok).length)})</button>
        <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>Todos ({nf.format(groups.length)})</button>
        <span style={{ flex: 1 }} />
        <input className="textinput" style={{ width: 240 }} placeholder="Buscar género…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar género" />
      </div>
      <div style={{ display: 'flex', gap: 16, minHeight: 0, flex: 1 }}>
        <div className="tablewrap" style={{ flex: 1, overflow: 'auto', minWidth: 0 }} role="listbox" aria-label="Géneros">
          {!visible.length && <span className="note" style={{ padding: 16, display: 'block' }}>Nada que mostrar con este filtro.</span>}
          {visible.map((g) => (
            <button
              key={g.id}
              role="option"
              aria-selected={sel === g.id}
              className={`trow gen-row ${sel === g.id ? 'sel' : ''}`}
              onClick={() => setSel(g.id)}
            >
              <span style={{ minWidth: 0 }}>
                <span className="gen-canon">{g.canon}{g.custom && <span className="afbadge muted" style={{ marginLeft: 8 }}>propia</span>}</span>
                <span className="gen-vars">
                  {g.members.filter((m) => m.value !== g.canon).map((m) => (
                    <span key={m.value} className="afbadge warn">{m.value} · {nf.format(m.tracks.length)}</span>
                  ))}
                </span>
              </span>
              <span className="dim mono" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{nf.format(g.tracks)} pistas</span>
              <span style={{ whiteSpace: 'nowrap' }}>
                {g.pending ? <span className="afbadge warn">{nf.format(g.pending)} a cambiar</span> : <span className="afbadge ok">homologado</span>}
                {g.ok && g.pending > 0 && <span className="afbadge muted" style={{ marginLeft: 6 }}>revisado</span>}
              </span>
            </button>
          ))}
        </div>
        {cur && (
          <aside className="panel gen-panel" aria-label={`Detalle de ${cur.canon}`}>
            <h2>{cur.canon}</h2>
            <span className="dim" style={{ fontSize: 12 }}>{nf.format(cur.tracks)} pistas · {nf.format(cur.albums.size)} álbumes</span>
            <label className="field">
              Forma correcta
              <input
                key={cur.id + cur.canon}
                defaultValue={cur.canon}
                onBlur={(e) => setCanon(cur, e.target.value.trim())}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
            </label>
            <div className="field">
              Variantes
              {cur.members.map((m) => (
                <div key={m.value} className="gen-member">
                  <input type="radio" name="canon" checked={cur.canon === m.value} onChange={() => setCanon(cur, m.value)} aria-label={`Usar «${m.value}»`} />
                  <span style={{ flex: 1, minWidth: 0, color: 'var(--text)' }}>{m.value}</span>
                  <span className="dim mono" style={{ fontSize: 11 }}>{nf.format(m.tracks.length)}</span>
                  {cur.members.length > 1 && (
                    <button className="btn small" onClick={() => toggleDetach(m.value)} title="Dejarlo como un género distinto">Sacar</button>
                  )}
                </div>
              ))}
              {Object.keys(rules.detach).filter((v) => entries.some((e) => e.value === v && e.key === cur.id.replace(/^=/, ''))).map((v) => (
                <div key={v} className="gen-member dim">
                  <span style={{ flex: 1 }}>{v} (separado)</span>
                  <button className="btn small" onClick={() => toggleDetach(v)}>Volver a unir</button>
                </div>
              ))}
              {mergedHere.map((id) => (
                <div key={id} className="gen-member dim">
                  <span style={{ flex: 1 }}>Unido a mano: {id.replace(/^=/, '')}</span>
                  <button className="btn small" onClick={() => unmerge(id)}>Separar</button>
                </div>
              ))}
            </div>
            <label className="field">
              Unir con otro género
              <select className="textinput" value="" onChange={(e) => mergeInto(cur, e.target.value)}>
                <option value="">Elegir…</option>
                {groups.filter((g) => g.id !== cur.id).sort((a, b) => compareText(a.canon, b.canon)).map((g) => (
                  <option key={g.id} value={g.id}>{g.canon} ({nf.format(g.tracks)})</option>
                ))}
              </select>
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {cur.members.length > 1 && <button className="btn small" onClick={() => keepApart(cur)}>No unir</button>}
              <button className="btn small" onClick={() => toggleOk(cur)}>{cur.ok ? 'Quitar «revisado»' : 'Marcar revisado'}</button>
            </div>
            <div className="field" style={{ minHeight: 0 }}>
              Álbumes afectados
              {[...cur.albums].map((k) => albumsByKey.get(k)).filter(Boolean)
                .filter((a) => cur.changes.length === 0 || a.tracks.some((t) => cur.changes.some((m) => m.tracks.includes(t.id))))
                .slice(0, 60)
                .map((a) => (
                  <div key={a.key} className="gen-album">
                    <Cover id={a.coverId} className="qcover" style={{ width: 32, height: 32 }} />
                    <button className="linkish" onClick={() => openAlbum(a.key)} style={{ flex: 1, minWidth: 0, textAlign: 'left' }} title="Abrir álbum">
                      <span style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text)' }}>{a.title}</span>
                      <span className="dim" style={{ display: 'block', fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.artist} · {[...new Set(a.tracks.map((t) => t.genre))].join(' | ')}</span>
                    </button>
                    <button className="btn small" onClick={() => showInFolder(a.tracks[0].id)} title="Mostrar en carpeta">Carpeta</button>
                  </div>
                ))}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
