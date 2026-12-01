import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioUrl, coverUrl } from './util.js';
import { applyEq, createEqGraph } from './eq.js';

// Reproductor basado en un único elemento <audio>. La cola guarda ids de pista.
export function usePlayer(tracksById, settings, saveSettings, onPlayed = () => {}) {
  const audio = useMemo(() => {
    const a = new Audio();
    a.crossOrigin = 'anonymous'; // necesario para pasar el audio por el ecualizador
    a.preload = 'auto';
    return a;
  }, []);
  const eqGraph = useRef(null);
  const eq = settings.eq;
  const [queue, setQueue] = useState([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(settings.volume ?? 0.8);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState('off'); // off | all | one
  const [error, setError] = useState(null);
  const state = useRef({});
  const counted = useRef(null); // id de la pista ya contada en esta reproducción
  state.current = { queue, index, repeat, shuffle };

  const current = index >= 0 ? tracksById.get(queue[index]) : null;

  const gainFor = useCallback(
    (t) => {
      const mode = settings.replayGain;
      const db = mode === 'album' ? t?.replayGainAlbum ?? t?.replayGainTrack : mode === 'track' ? t?.replayGainTrack : null;
      return db == null ? 1 : Math.min(1, Math.pow(10, db / 20));
    },
    [settings.replayGain]
  );

  useEffect(() => {
    audio.volume = Math.max(0, Math.min(1, volume * gainFor(current)));
  }, [volume, current, gainFor, audio]);

  // Ecualizador: la cadena de Web Audio se crea la primera vez que se activa.
  useEffect(() => {
    if (eq?.on && !eqGraph.current) {
      try {
        eqGraph.current = createEqGraph(audio);
      } catch (e) {
        console.error('No se pudo activar el ecualizador', e);
      }
    }
    applyEq(eqGraph.current, eq);
  }, [eq, audio]);

  const load = useCallback(
    (q, i, autoplay = true) => {
      const t = tracksById.get(q[i]);
      if (!t) return;
      setError(null);
      counted.current = null;
      audio.src = audioUrl(t.id);
      if (eqGraph.current?.ctx.state === 'suspended') eqGraph.current.ctx.resume();
      if (autoplay) audio.play().catch(() => {});
    },
    [audio, tracksById]
  );

  const playList = useCallback(
    (ids, start = 0) => {
      let q = [...ids];
      let i = start;
      if (state.current.shuffle) {
        const first = q[start];
        q = shuffled(q.filter((_, k) => k !== start));
        q.unshift(first);
        i = 0;
      }
      setQueue(q);
      setIndex(i);
      load(q, i);
    },
    [load]
  );

  const step = useCallback(
    (dir, auto = false) => {
      const { queue: q, index: i, repeat: r } = state.current;
      if (!q.length) return;
      if (auto && r === 'one') {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        return;
      }
      if (dir < 0 && audio.currentTime > 3) {
        audio.currentTime = 0;
        return;
      }
      let n = i + dir;
      if (n >= q.length) {
        if (r === 'all') n = 0;
        else {
          setPlaying(false);
          return;
        }
      }
      if (n < 0) n = 0;
      setIndex(n);
      load(q, n);
    },
    [audio, load]
  );

  const toggle = useCallback(() => {
    if (!audio.src) {
      if (state.current.queue.length) load(state.current.queue, Math.max(0, state.current.index));
      return;
    }
    if (eqGraph.current?.ctx.state === 'suspended') eqGraph.current.ctx.resume();
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }, [audio, load]);

  const seek = useCallback((s) => {
    if (Number.isFinite(s)) audio.currentTime = s;
  }, [audio]);

  const setVolume = useCallback(
    (v) => {
      setVolumeState(v);
      clearTimeout(state.current.volTimer);
      state.current.volTimer = setTimeout(() => saveSettings({ volume: v }), 400);
    },
    [saveSettings]
  );

  // Windows bloquea los archivos abiertos: antes de escribir etiquetas o mover
  // archivos se suelta el que está sonando y luego se retoma en el mismo punto.
  const release = useCallback(
    (ids) => {
      const cur = state.current.queue[state.current.index];
      if (!cur || (ids && !ids.includes(cur))) return () => {};
      const at = audio.currentTime;
      const wasPlaying = !audio.paused;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      return () => {
        const q = state.current.queue;
        const i = state.current.index;
        const t = tracksById.get(q[i]);
        if (!t) return;
        audio.src = audioUrl(t.id) + `?v=${Date.now()}`;
        audio.currentTime = at;
        if (wasPlaying) audio.play().catch(() => {});
      };
    },
    [audio, tracksById]
  );

  const onPlayedRef = useRef(onPlayed);
  onPlayedRef.current = onPlayed;
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const handlers = {
      play: () => setPlaying(true),
      pause: () => setPlaying(false),
      timeupdate: () => {
        setTime(audio.currentTime);
        // Cuenta una reproducción al pasar 30 s o la mitad de la pista.
        const { queue: q, index: i } = state.current;
        const id = q[i];
        if (id && counted.current !== id && (audio.currentTime > 30 || (audio.duration && audio.currentTime > audio.duration / 2))) {
          counted.current = id;
          onPlayedRef.current(id);
        }
      },
      durationchange: () => setDuration(audio.duration || 0),
      ended: () => stepRef.current(1, true),
      error: () => {
        if (!audio.getAttribute('src')) return;
        setError('No se pudo reproducir este archivo (formato no compatible o archivo movido).');
        setPlaying(false);
      }
    };
    for (const [ev, fn] of Object.entries(handlers)) audio.addEventListener(ev, fn);
    return () => {
      for (const [ev, fn] of Object.entries(handlers)) audio.removeEventListener(ev, fn);
    };
  }, [audio]);

  // Teclas multimedia y controles del sistema (Windows los muestra en el panel de volumen).
  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: current.artist, album: current.album, artwork: [] });
    // Windows solo acepta carátulas http/https/data/blob: se pasa la miniatura como blob.
    let blobUrl;
    let live = true;
    if (current.coverId) {
      fetch(coverUrl(current.coverId, 0, true))
        .then((r) => (r.ok ? r.blob() : null))
        .then((b) => {
          if (!b || !live) return;
          blobUrl = URL.createObjectURL(b);
          navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: current.artist, album: current.album, artwork: [{ src: blobUrl, sizes: '320x320', type: 'image/jpeg' }] });
        })
        .catch(() => {});
    }
    navigator.mediaSession.setActionHandler('play', toggle);
    navigator.mediaSession.setActionHandler('pause', toggle);
    navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
    return () => {
      live = false;
      if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    };
  }, [current, toggle, step]);

  return { audio, queue, setQueue, index, current, playing, time, duration, volume, shuffle, repeat, error, playList, step, toggle, seek, setVolume, setShuffle, setRepeat, release };
}

function shuffled(a) {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}
