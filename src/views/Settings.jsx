import { useEffect, useState } from 'react';
import { THEMES, ACCENTS, palette, parseHex, autoAccent, luminance } from '../theme.js';
import logo from '../../build/brand/surco-icon.svg';

function Toggle({ label, hint, on, set }) {
  return (
    <div className="toggle">
      <div>
        <div style={{ fontWeight: 500 }}>{label}</div>
        <div className="dim" style={{ fontSize: 13, marginTop: 3 }}>{hint}</div>
      </div>
      <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)}><span /></button>
    </div>
  );
}

export default function Settings({ api, settings, saveSettings, setSettings, accent, platform, scan, libInfo, trackCount, about, showHelp, update, undoTags }) {
  const closeAction = settings.closeAction || (settings.closeToTray ? 'tray' : 'minimize');
  const [backupMsg, setBackupMsg] = useState(null);
  const mode = settings.accentMode || 'auto';
  const [hexDraft, setHexDraft] = useState(settings.accentHex || '');
  const hexOk = parseHex(hexDraft);
  return (
    <div className="settings">
      <section>
        <h2>Carpetas vigiladas</h2>
        <span className="note">Surco lee la música de estas carpetas y detecta en tiempo real los archivos nuevos, movidos o borrados.</span>
        {settings.folders.map((f) => (
          <div key={f} className="folder">
            <span className="mono" title={f}>{f}</span>
            <button className="btn small danger" onClick={async () => setSettings(await api.removeFolder(f))}>Quitar</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn" onClick={async () => setSettings(await api.addFolder())}>+ Añadir carpeta</button>
          <button className="btn" disabled={!settings.folders.length || scan?.running} onClick={() => api.scan()}>{scan?.running ? 'Leyendo…' : 'Volver a leer todo'}</button>
        </div>
        {scan && !scan.running && scan.errors?.length > 0 && (
          <span className="note warn">{scan.errors.length} archivos no se pudieron leer (por ejemplo: {scan.errors[0].path.split(/[\\/]/).pop()}).</span>
        )}
      </section>

      <section>
        <h2>Tema</h2>
        <div className="themes">
          {THEMES.map((t) => {
            const p = palette(t.id, accent);
            return (
              <button key={t.id} className={`themecard ${settings.theme === t.id ? 'on' : ''}`} onClick={() => saveSettings({ theme: t.id })} aria-pressed={settings.theme === t.id}>
                <div className="swatch" style={{ background: p.bg, border: `1px solid ${p.border}` }}>
                  <i style={{ width: '30%', background: p.panel }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <i style={{ height: 10, width: '70%', background: p.text }} />
                    <i style={{ height: 26, background: p.border2 }} />
                    <i style={{ height: 8, width: '40%', background: t.id === 'light' ? p.accent : 'var(--accent)' }} />
                  </div>
                </div>
                <span style={{ fontSize: 13, fontWeight: 500 }}>{t.name}</span>
              </button>
            );
          })}
        </div>
        {settings.theme === 'win' && (
          <span className="note">
            {platform === 'win32'
              ? 'Sigue el color de énfasis de Configuración › Personalización › Colores y cambia en vivo si lo modificas.'
              : 'El color de énfasis del sistema solo se lee en Windows; aquí se usa el azul predeterminado.'}{' '}
            Color actual: <span className="mono" style={{ color: 'var(--accent)' }}>{accent}</span>
          </span>
        )}
      </section>

      <section>
        <h2>Reflejos</h2>
        <span className="note">Color de los botones, la selección y el avance. Automático sigue el color de énfasis de Windows; también puedes escribir un color HEX.</span>
        <div className="accents">
          {ACCENTS.map((a) => {
            const c = a.hex || autoAccent(accent);
            return (
              <button key={a.id} className={`accentcard ${mode === a.id ? 'on' : ''}`} onClick={() => saveSettings({ accentMode: a.id })} aria-pressed={mode === a.id}>
                <i style={{ background: c }} />
                <span style={{ fontWeight: 600 }}>{a.name}</span>
                <span className="dim" style={{ fontSize: 12 }}>{a.note || a.hex}</span>
              </button>
            );
          })}
        </div>
        <div className={`accentcustom ${mode === 'custom' ? 'on' : ''}`}>
          <i style={{ background: hexOk || 'var(--border2)' }} />
          <label htmlFor="accenthex" style={{ fontWeight: 600 }}>Personalizado</label>
          <input
            id="accenthex"
            className="textinput mono"
            value={hexDraft}
            placeholder="#RRGGBB"
            maxLength={7}
            spellCheck={false}
            onFocus={() => hexOk && mode !== 'custom' && saveSettings({ accentMode: 'custom', accentHex: hexOk })}
            onChange={(e) => {
              const v = e.target.value;
              setHexDraft(v);
              const ok = parseHex(v);
              if (ok) saveSettings({ accentMode: 'custom', accentHex: ok });
            }}
          />
          <span className="dim" style={{ fontSize: 12 }}>
            {!hexOk ? 'Formato: #RRGGBB' : luminance(hexOk) < 0.25 ? 'Poco contraste: se aclara para los botones' : 'Válido'}
          </span>
        </div>
      </section>

      <section>
        <h2>Reproducción</h2>
        <div className="chips" style={{ alignItems: 'center' }}>
          <span className="dim">ReplayGain:</span>
          {[['off', 'Desactivado'], ['track', 'Por pista'], ['album', 'Por álbum']].map(([k, l]) => (
            <button key={k} className={`chip ${settings.replayGain === k ? 'on' : ''}`} onClick={() => saveSettings({ replayGain: k })}>{l}</button>
          ))}
        </div>
        <span className="note">Usa las etiquetas REPLAYGAIN de tus archivos para igualar el volumen entre pistas o álbumes.</span>
        <Toggle label="Continuar donde quedó" hint="Al abrir Surco (también tras un cierre inesperado) vuelve la última cola, en pausa en la misma posición." on={settings.resumeSession !== false} set={(v) => saveSettings({ resumeSession: v })} />
      </section>

      <section>
        <h2>Ventanas</h2>
        <div className="chips" style={{ alignItems: 'center' }}>
          <span className="dim">Al cerrar la ventana:</span>
          {[['minimize', 'Minimizar a la barra de tareas'], ['tray', 'Seguir en la bandeja'], ['quit', 'Salir']].map(([k, l]) => (
            <button key={k} className={`chip ${closeAction === k ? 'on' : ''}`} onClick={() => saveSettings({ closeAction: k })}>{l}</button>
          ))}
        </div>
        <span className="note">Al minimizar o pasar a la bandeja la música no se detiene. Para salir del todo, usa «Salir» en el menú del ícono de la bandeja.</span>
        <Toggle label="Reproductor mini siempre encima" hint="También se cambia con la chincheta del mini o con Ctrl+Alt+T." on={settings.miniPinned} set={(v) => api.pinMini(v)} />
      </section>

      <TagHistory api={api} undoTags={undoTags} />

      {platform === 'win32' && <DefaultApp api={api} registered={!!settings.defaultRegistered} />}

      <section>
        <h2>Respaldo y diagnóstico</h2>
        <span className="note">
          La biblioteca se guarda sola mientras se lee y al cerrar, con una copia de seguridad de la versión anterior y respaldos diarios de los últimos 5 días.
          {libInfo?.loadSource && libInfo.loadSource !== 'main' && libInfo.loadSource !== 'empty' ? ' Esta vez se abrió desde una copia de respaldo porque el archivo principal estaba dañado.' : ''}
        </span>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn" onClick={async () => { const r = await api.exportBackup(); if (r.ok) setBackupMsg(`Respaldo guardado (${r.tracks.toLocaleString('es-CL')} pistas): ${r.file}`); }}>Exportar respaldo…</button>
          <button className="btn" onClick={async () => { const r = await api.importBackup(); if (r && !r.ok && r.error) setBackupMsg(r.error); }}>Importar respaldo…</button>
          <button className="btn" onClick={() => api.openDataFolder()}>Abrir carpeta de datos y registros</button>
          <button className="btn" onClick={async () => { const r = await api.copyReport(); if (r?.ok) setBackupMsg(`Informe copiado al portapapeles${r.errors ? ` (${r.errors} avisos o errores en el registro)` : ''}. Pégalo en el chat cuando algo falle.`); }}>Copiar informe</button>
        </div>
        <span className="note">Importar reemplaza la biblioteca, los ajustes y las reproducciones actuales, y reinicia Surco. {trackCount ? `Ahora hay ${trackCount.toLocaleString('es-CL')} pistas en la biblioteca.` : ''}</span>
        {backupMsg && <span className="note" role="status">{backupMsg}</span>}
      </section>

      <section>
        <h2>Organización</h2>
        <Toggle label="Llevar archivos acompañantes" hint="Al mover un álbum completo, también se mueven sus carátulas, .cue y .log." on={settings.moveSidecars} set={(v) => saveSettings({ moveSidecars: v })} />
      </section>
      <section>
        <h2>Acerca de Surco</h2>
        <div className="about">
          <img src={logo} alt="" />
          <div>
            <div style={{ fontWeight: 600, fontSize: 16 }}>Surco {about?.version}</div>
            <div className="ver">Electron {about?.versions?.electron} · Chromium {about?.versions?.chrome} · Node {about?.versions?.node}</div>
            <div className="dim" style={{ fontSize: 13, marginTop: 4 }}>Reproductor y organizador de música hecho a medida. Parte del ecosistema Surco (Windows, Surco TV y Surco móvil).</div>
          </div>
        </div>
        <Toggle label="Actualizar automáticamente" hint="Revisa GitHub al abrir y cada 6 horas, descarga en segundo plano e instala al cerrar Surco." on={settings.autoUpdate !== false} set={(v) => saveSettings({ autoUpdate: v })} />
        <span className="note" role="status">{updateText(update)}</span>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {update?.status === 'ready' ? (
            <button className="btn primary" onClick={() => api.installUpdate()}>Reiniciar e instalar {update.version}</button>
          ) : (
            <button className="btn" onClick={() => api.checkUpdate()} disabled={update?.status === 'dev' || update?.status === 'checking' || update?.status === 'downloading'}>Buscar actualizaciones</button>
          )}
          <button className="btn" onClick={showHelp}>Atajos de teclado (F1)</button>
          <button className="btn" onClick={() => api.openExternal?.('https://github.com/araveauabogado-alt/surco/blob/main/CHANGELOG.md')}>Novedades de cada versión</button>
        </div>
      </section>
    </div>
  );
}

// Programa predeterminado para audio (Windows): registrar y elegir en Configuración.
function DefaultApp({ api, registered }) {
  const [st, setSt] = useState(null);
  const [msg, setMsg] = useState(null);
  const refresh = () => api.defaultsStatus().then(setSt).catch(() => {});
  useEffect(() => {
    refresh();
    // Al volver de Configuración de Windows se actualiza el estado.
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const n = st?.exts?.length || 0;
  const text = !st ? 'Revisando…' : n === st.total ? 'Surco abre todos los formatos de audio.' : n ? `Surco abre ${n} de ${st.total} formatos: ${st.exts.join(', ')}.` : registered || st.registered ? 'Surco está registrado, pero Windows todavía usa otro programa para el audio.' : 'Windows usa otro programa para abrir el audio.';
  return (
    <section>
      <h2>Programa predeterminado</h2>
      <span className="note">{text}</span>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn" onClick={async () => { const r = await api.registerDefaults(); setMsg(r.ok ? 'Se abrió Configuración de Windows: elige Surco en cada formato (o en «Establecer predeterminado»).' : r.error); refresh(); }}>
          {registered ? 'Elegir en Windows…' : 'Registrar y elegir en Windows…'}
        </button>
        {(registered || st?.registered) && <button className="btn" onClick={async () => { const r = await api.unregisterDefaults(); setMsg(r.ok ? 'Registro quitado. Windows volverá a preguntar con qué abrir esos archivos.' : r.error); refresh(); }}>Quitar registro</button>}
      </div>
      <span className="note">Windows no deja que un programa se ponga predeterminado solo: Surco se registra para tu usuario y tú lo eliges. Al abrir archivos que no están en la biblioteca, se reproducen sin agregarlos.</span>
      {msg && <span className="note" role="status">{msg}</span>}
    </section>
  );
}

function updateText(u) {
  if (!u || u.status === 'idle') return 'Las actualizaciones se revisan unos segundos después de abrir.';
  if (u.status === 'dev') return 'Versión de desarrollo: sin actualizaciones automáticas.';
  if (u.status === 'checking') return 'Buscando actualizaciones…';
  if (u.status === 'current') return `Estás en la última versión${u.checkedAt ? ` (revisado ${new Date(u.checkedAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })})` : ''}.`;
  if (u.status === 'downloading') return `Descargando Surco ${u.version || ''}… ${u.progress || 0} %`;
  if (u.status === 'ready') return `Surco ${u.version} está descargada y se instalará al cerrar.`;
  if (u.status === 'error') return `No se pudo revisar: ${u.error}`;
  return '';
}

// Cambios de etiquetas recientes (los últimos 20), con «Deshacer».
function TagHistory({ api, undoTags }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    api.tagHistory?.().then(setItems);
    return api.onTagHistory?.(setItems);
  }, [api]);
  if (!items?.length) return null;
  return (
    <section>
      <h2>Cambios de etiquetas recientes</h2>
      <span className="note">Se guardan los últimos 20, con el valor exacto que tenía cada campo (y la carátula, si cambió).</span>
      <div className="taghist">
        {items.map((h) => (
          <div key={h.id} className="taghist-row">
            <span>{h.label}</span>
            <span className="dim">{new Date(h.at).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            {h.undone ? <span className="dim">Deshecho</span> : <button className="btn small" onClick={() => undoTags(h.id)}>Deshacer</button>}
          </div>
        ))}
      </div>
    </section>
  );
}
