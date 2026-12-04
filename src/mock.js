// API simulada para trabajar la interfaz en el navegador, sin Electron.
const ALBUMS = [
  ['Los Faros del Sur', 'Costa interior', 2019, 'Indie', ['Marea baja', 'Faro apagado', 'Costa interior', 'Muelle 7', 'Niebla', 'Arena'], 'FLAC', 24, 96000],
  ['Vera Molina', 'Hora azul', 2021, 'Folk', ['Primer aviso', 'Hora azul', 'Ventanal', 'Café frío'], 'FLAC', 16, 44100],
  ['Club Atacama', 'Ruido blanco', 2017, '', ['Estática', 'Salar', 'Frecuencia'], 'ALAC', 24, 48000],
  ['Ensamble Norte', 'Cartografía', 2023, 'Clásica', ['Meridiano', 'Paralelo', 'Escala'], 'FLAC', 24, 192000],
  ['Tomás Ibar', 'Sal y cobre', null, 'Rock', ['Cobre', 'Sal', 'Fundición'], 'MP3', null, 44100]
];

export function createMockApi() {
  let n = 0;
  const tracks = ALBUMS.flatMap(([artist, album, year, genre, titles, codec, bits, sr], ai) =>
    titles.map((title, i) => ({
      id: `t${n++}`,
      path: `C:\\Users\\demo\\Música\\${artist}\\${album}\\${String(i + 1).padStart(2, '0')} ${title}.${codec === 'MP3' ? 'mp3' : codec === 'ALAC' ? 'm4a' : 'flac'}`,
      title, artist, albumArtist: artist, album, year, genre, trackNo: i + 1, discNo: 1, duration: 180 + ((i * 37) % 120),
      codec, lossless: codec !== 'MP3', bitsPerSample: bits, sampleRate: sr, bitrate: codec === 'MP3' ? 320000 : null,
      format: codec === 'MP3' ? 'MP3 320' : `${codec} ${bits}/${sr / 1000}`, size: 30e6, mtime: Date.now() - ai * 1e7, coverId: null
    }))
  );
  let settings = { folders: ['C:\\Users\\demo\\Música'], theme: 'dark', volume: 0.8, replayGain: 'off' };
  const noop = () => () => {};
  return {
    init: async () => ({ settings, tracks, accent: '#0067C0', platform: 'web', plays: {}, state: null }),
    setSettings: async (p) => (settings = { ...settings, ...p }),
    addFolder: async () => settings,
    removeFolder: async () => settings,
    scan: async () => ({}),
    showInFolder: async () => {},
    onLibrary: noop, engineConnect: () => {}, onLibraryDelta: noop, onCoverMeta: noop, exportBackup: async () => ({ ok: false }), importBackup: async () => ({ ok: false }), openDataFolder: async () => {}, log: () => {}, onScan: noop, onTask: noop, onAccent: noop, onSettings: noop, onState: noop, onCommand: noop, onPlays: noop,
    publishState: () => {}, command: () => {}, openMini: async () => {}, closeMini: async () => {}, miniToTray: async () => {}, saveAnalysis: async () => ({ ok: false }), pinMini: async () => {}, miniLayout: async () => {}, hideTray: async () => {},
    addPlay: async () => {}, findDupes: async () => ({ groups: [], errors: [] }), cancelDupes: async () => {}, trash: async () => ({ trashed: 0, failed: [] })
  };
}
