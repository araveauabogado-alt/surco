import { useEffect, useState } from 'react';
import { applyTheme } from '../theme.js';

// Estado que la ventana principal publica (pista, reproducción, tiempo) + ajustes.
export function useShared(api, boot) {
  const [state, setState] = useState(boot.state);
  const [settings, setSettings] = useState(boot.settings);
  const [accent, setAccent] = useState(boot.accent);
  const [queue, setQueue] = useState(boot.queue || null);
  const [playlists, setPlaylists] = useState(boot.playlists || []);
  useEffect(() => {
    const offs = [api.onState(setState), api.onSettings(setSettings), api.onAccent(setAccent)];
    if (api.onQueue) offs.push(api.onQueue(setQueue), api.onPlaylists(setPlaylists));
    return () => offs.forEach((o) => o());
  }, [api]);
  useEffect(() => {
    applyTheme(settings.theme, accent, settings.accentMode, settings.accentHex);
  }, [settings.theme, accent, settings.accentMode, settings.accentHex]);
  return { state, settings, queue, playlists };
}

// Color promedio de la carátula, oscurecido, para teñir el fondo del mini.
export function useCoverTint(url, fallback) {
  const [tint, setTint] = useState(fallback);
  useEffect(() => {
    if (!url) return setTint(fallback);
    let live = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i];
          g += d[i + 1];
          b += d[i + 2];
        }
        const n = d.length / 4;
        const k = 0.42; // oscurece para que el texto blanco se lea bien
        if (live) setTint(`rgb(${Math.round((r / n) * k)}, ${Math.round((g / n) * k)}, ${Math.round((b / n) * k)})`);
      } catch {
        if (live) setTint(fallback);
      }
    };
    img.onerror = () => live && setTint(fallback);
    img.src = url;
    return () => {
      live = false;
    };
  }, [url, fallback]);
  return tint;
}
