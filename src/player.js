import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { coverUrl } from './util.js';
import { Engine } from './engine.js';

// Reproductor sobre el motor gapless. La cola guarda ids de pista.
export function usePlayer(tracksById, settings, saveSettings, onPlayed = () => {}, api) {
  const [queue, setQueue] = useState([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [volume, setVolumeState] = useState(settings.volume ?? 0.8);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState('off'); // off | all | one
  const [error, setError] = useState(null);
  const state = useRef({});
  const counted = useRef(null);
  const lastTime = useRef(0);
  state.current = { queue, index, repeat, shuffle, tracksById };

  const current = index >= 0 ? tracksById.get(queue[index]) : null;
  const duration = current?.duration || 0;

  // Índice de la pista que va después según repetir/aleatorio.
  const nextIndex = (q, i, r) => {
    if (i < 0 || !q.length) return -1;
    if (r === 'one') return i;
    if (i + 1 < q.length) return i + 1;
    return r === 'all' ? 0 : -1;
  };

  const engine = useMemo(
    () =>
      new Engine(api, {
        onTime: (t) => {
          // Como mucho 4 actualizaciones por segundo: la interfaz no necesita más.
          const now = performance.now();
          if (now - lastTime.current < 250) return;
          lastTime.current = now;
          setTime(t);
          const { queue: q, index: i } = state.current;
          const id = q[i];
          const tr = state.current.tracksById.get(id);
          if (id && counted.current !== id && (t > 30 || (tr?.duration && t > tr.duration / 2))) {
            counted.current = id;
            onPlayedRef.current(id);
          }
        },
        onStarted: () => {
          // La siguiente pista empezó sin corte: se avanza el índice y se le dice al
          // motor cuál viene después.
          const { queue: q, index: i, repeat: r, tracksById: byId } = state.current;
          const n = nextIndex(q, i, r);
          counted.current = null;
          setTime(0);
          if (n < 0) return null;
          state.current = { ...state.current, index: n };
          setIndex(n);
          const nn = nextIndex(q, n, r);
          return nn >= 0 ? byId.get(q[nn]) || null : null;
        },
        onEnded: () => setPlaying(false),
        onError: (msg) => setError(msg),
        onState: (p) => setPlaying(p)
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const onPlayedRef = useRef(onPlayed);
  onPlayedRef.current = onPlayed;

  const gainFor = useCallback(
    (t) => {
      const mode = settings.replayGain;
      const db = mode === 'album' ? t?.replayGainAlbum ?? t?.replayGainTrack : mode === 'track' ? t?.replayGainTrack : null;
      return db == null ? 1 : Math.min(1, Math.pow(10, db / 20));
    },
    [settings.replayGain]
  );

  useEffect(() => {
    engine.ready.then(() => engine.setVolume(Math.max(0, Math.min(1, volume * gainFor(current)))));
  }, [volume, current, gainFor, engine]);

  useEffect(() => {
    engine.ready.then(() => engine.setEq(settings.eq));
  }, [settings.eq, engine]);

  // Mantiene preparada la pista siguiente (para el empalme sin silencio).
  useEffect(() => {
    const n = nextIndex(queue, index, repeat);
    engine.setNext(n >= 0 ? tracksById.get(queue[n]) : null);
  }, [queue, index, repeat, tracksById, engine]);

  const load = useCallback(
    (q, i, autoplay = true, start = 0) => {
      const t = state.current.tracksById.get(q[i]);
      if (!t) return;
      setError(null);
      counted.current = null;
      setTime(start);
      engine.play(t, start, autoplay);
    },
    [engine]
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
      state.current = { ...state.current, queue: q, index: i };
      setQueue(q);
      setIndex(i);
      load(q, i);
    },
    [load]
  );

  const step = useCallback(
    (dir) => {
      const { queue: q, index: i, repeat: r } = state.current;
      if (!q.length) return;
      if (dir < 0 && engine.position() > 3) {
        setTime(0);
        engine.seek(0);
        return;
      }
      let n = i + dir;
      if (n >= q.length) {
        if (r !== 'all') return; // en la última pista, «siguiente» no hace nada
        n = 0;
      }
      if (n < 0) n = 0;
      state.current = { ...state.current, index: n };
      setIndex(n);
      load(q, n, true);
    },
    [engine, load]
  );

  const toggle = useCallback(() => {
    const { queue: q, index: i } = state.current;
    if (!engine.cur || engine.finished) {
      if (q.length) load(q, Math.max(0, i));
      return;
    }
    if (engine.paused) engine.resume();
    else engine.pause();
  }, [engine, load]);

  const seek = useCallback(
    (s) => {
      if (Number.isFinite(s)) {
        setTime(s);
        engine.seek(s);
      }
    },
    [engine]
  );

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
  const release = useCallback((ids) => engine.release(ids), [engine]);

  // Teclas multimedia y controles del sistema (Windows solo acepta carátulas blob/http).
  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: current.artist, album: current.album, artwork: [] });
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

  useEffect(() => {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  }, [playing]);

  return { queue, setQueue, index, current, playing, time, duration, volume, shuffle, repeat, error, playList, step, toggle, seek, setVolume, setShuffle, setRepeat, release };
}

function shuffled(a) {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}
