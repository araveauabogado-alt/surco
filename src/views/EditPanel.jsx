import { useEffect, useMemo, useState } from 'react';
import { capitalize, coverUrl, titleFromFilename } from '../util.js';

const FIELDS = [
  ['artist', 'Artista'],
  ['albumArtist', 'Artista del álbum'],
  ['album', 'Álbum'],
  ['year', 'Año', 'num'],
  ['genre', 'Género'],
  ['discNo', 'Disco', 'num'],
  ['trackTotal', 'Total de pistas', 'num']
];
const SINGLE = [
  ['title', 'Título'],
  ['trackNo', 'N.º de pista', 'num']
];
const MIXED = Symbol('mixed');
const str = (v) => (v === null || v === undefined ? '' : String(v));

export default function EditPanel({ selected, onSave, pickImage }) {
  const selKey = selected.map((t) => t.id).join('|');
  const single = selected.length === 1;
  const fields = single ? [...SINGLE, ...FIELDS] : FIELDS;

  const common = useMemo(() => {
    const out = {};
    for (const [k] of [...SINGLE, ...FIELDS]) {
      const vals = new Set(selected.map((t) => str(t[k])));
      out[k] = vals.size === 1 ? [...vals][0] : MIXED;
    }
    return out;
  }, [selKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const [values, setValues] = useState({});
  const [perTrack, setPerTrack] = useState({});
  const [cover, setCover] = useState(undefined); // undefined: sin cambio; null: quitar; string: ruta nueva
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    setValues({});
    setPerTrack({});
    setCover(undefined);
    setResult(null);
  }, [selKey]);

  const dirtyCount = Object.keys(values).length + Object.keys(perTrack).length + (cover !== undefined ? 1 : 0);

  const valueOf = (t, k) => perTrack[t.id]?.[k] ?? (k in values ? values[k] : str(t[k]));

  const addPerTrack = (fn) => {
    const next = { ...perTrack };
    selected.forEach((t, i) => {
      const ch = fn(t, i);
      if (ch) next[t.id] = { ...(next[t.id] || {}), ...ch };
    });
    setPerTrack(next);
  };

  const tools = [
    ['Numerar pistas', () => addPerTrack((t, i) => ({ trackNo: String(i + 1), trackTotal: String(selected.length) }))],
    ['Título desde nombre de archivo', () => addPerTrack((t) => ({ title: titleFromFilename(t.path) }))],
    ['Capitalizar', () => addPerTrack((t) => {
      const ch = {};
      for (const k of ['title', 'artist', 'albumArtist', 'album']) {
        const v = valueOf(t, k);
        if (v && capitalize(v) !== v) ch[k] = capitalize(v);
      }
      return Object.keys(ch).length ? ch : null;
    })]
  ];

  const save = async () => {
    setSaving(true);
    setResult(null);
    const items = selected
      .map((t) => ({ id: t.id, changes: { ...values, ...(perTrack[t.id] || {}) } }))
      .filter((it) => Object.keys(it.changes).length || cover !== undefined);
    try {
      const res = await onSave(items, cover);
      setResult(res);
      if (!res.failed.length) {
        setValues({});
        setPerTrack({});
        setCover(undefined);
      }
    } catch (e) {
      setResult({ ok: [], failed: [{ path: '', error: String(e.message || e) }] });
    }
    setSaving(false);
  };

  const sampleCover = selected.find((t) => t.coverId)?.coverId;
  const pendingTracks = Object.keys(perTrack).length;

  return (
    <aside className="panel" aria-label="Editar metadatos">
      <h2>{single ? '1 pista seleccionada' : `${selected.length} pistas seleccionadas`}</h2>
      <div className="coverdrop">
        <div className="cover">
          {cover ? <span>Nueva carátula</span> : cover === null ? <span>Sin carátula</span> : sampleCover ? <img src={coverUrl(sampleCover)} alt="" /> : <span>Sin carátula</span>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button className="btn small" onClick={async () => { const p = await pickImage(); if (p) setCover(p); }}>Elegir imagen…</button>
          <button className="btn small" onClick={() => setCover(null)} disabled={cover === null}>Quitar carátula</button>
          {cover && <span className="note" title={cover}>Se incrustará en {selected.length} archivos</span>}
        </div>
      </div>
      {fields.map(([k, label, type]) => {
        const dirty = k in values;
        const mixed = common[k] === MIXED;
        return (
          <label key={k} className={`field ${dirty ? 'dirty' : ''}`}>
            {label}
            <input
              value={dirty ? values[k] : mixed ? '' : common[k]}
              placeholder={mixed ? '(varios valores)' : ''}
              inputMode={type === 'num' ? 'numeric' : undefined}
              onChange={(e) => setValues({ ...values, [k]: type === 'num' ? e.target.value.replace(/\D/g, '') : e.target.value })}
            />
          </label>
        );
      })}
      <div className="tools">
        {tools.map(([label, fn]) => (
          <button key={label} className="btn small" onClick={fn}>{label}</button>
        ))}
      </div>
      {pendingTracks > 0 && (
        <span className="note warn">
          Cambios individuales pendientes en {pendingTracks} {pendingTracks === 1 ? 'pista' : 'pistas'}.{' '}
          <button className="btn small" style={{ height: 24 }} onClick={() => setPerTrack({})}>Descartar</button>
        </span>
      )}
      <span className="note">Los campos en verde se escribirán en todas las pistas seleccionadas. Un campo vacío borra ese dato.</span>
      <button className="btn primary" style={{ height: 44, justifyContent: 'center' }} disabled={!dirtyCount || saving} onClick={save}>
        {saving ? 'Guardando…' : `Guardar en ${selected.length} ${selected.length === 1 ? 'archivo' : 'archivos'}`}
      </button>
      {result && (
        <div className={`note ${result.failed.length ? 'err' : ''}`} role="status">
          {result.ok.length} guardados{result.failed.length ? `, ${result.failed.length} con error:` : '.'}
          {result.failed.slice(0, 5).map((f) => (
            <div key={f.path}>{f.path.split(/[\\/]/).pop()}: {f.error}</div>
          ))}
        </div>
      )}
    </aside>
  );
}
