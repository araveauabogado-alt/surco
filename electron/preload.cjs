const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const h = (_e, data) => cb(data);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

// El puerto del motor de audio se pasa a la página con window.postMessage
// (un MessagePort no puede cruzar contextBridge directamente).
ipcRenderer.on('engine:port', (e) => window.postMessage('surco:engine-port', '*', e.ports));

contextBridge.exposeInMainWorld('surco', {
  engineConnect: () => ipcRenderer.send('engine:connect'),
  init: () => ipcRenderer.invoke('init'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  addFolder: () => ipcRenderer.invoke('folders:add'),
  removeFolder: (f) => ipcRenderer.invoke('folders:remove', f),
  scan: () => ipcRenderer.invoke('library:scan'),
  showInFolder: (id) => ipcRenderer.invoke('shell:show', id),
  onLibrary: on('library:changed'),
  onLibraryDelta: on('library:delta'),
  onCoverMeta: on('covers:meta'),
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  openDataFolder: () => ipcRenderer.invoke('shell:openData'),
  log: (level, msg) => ipcRenderer.send('log', level, msg),
  onScan: on('scan:progress'),
  onTask: on('task:progress'),
  onAccent: on('system:accent'),
  onSettings: on('settings:changed'),

  // Reproductor compartido entre ventanas
  publishState: (state) => ipcRenderer.send('player:state', state),
  command: (cmd) => ipcRenderer.send('player:command', cmd),
  onCommand: on('player:command'),
  onState: on('player:state'),
  publishQueue: (q) => ipcRenderer.send('player:queue', q),
  saveSession: (s) => ipcRenderer.send('session:save', s),
  copyReport: () => ipcRenderer.invoke('report:copy'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: on('update:state'),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  onQueue: on('player:queue'),

  // Listas guardadas
  playlists: () => ipcRenderer.invoke('playlists:list'),
  createPlaylist: (name, ids) => ipcRenderer.invoke('playlists:create', { name, ids }),
  renamePlaylist: (id, name) => ipcRenderer.invoke('playlists:rename', { id, name }),
  deletePlaylist: (id) => ipcRenderer.invoke('playlists:delete', id),
  addToPlaylist: (id, ids) => ipcRenderer.invoke('playlists:add', { id, ids }),
  setPlaylist: (id, ids) => ipcRenderer.invoke('playlists:set', { id, ids }),
  exportPlaylist: (id) => ipcRenderer.invoke('playlists:export', id),
  saveAnalysis: (name, content, kind) => ipcRenderer.invoke('analysis:save', { name, content, kind }),
  importPlaylists: () => ipcRenderer.invoke('playlists:import'),
  onPlaylists: on('playlists:changed'),
  onOpenFiles: on('files:open'),

  // Programa predeterminado
  defaultsStatus: () => ipcRenderer.invoke('defaults:status'),
  registerDefaults: () => ipcRenderer.invoke('defaults:register'),
  openDefaults: () => ipcRenderer.invoke('defaults:open'),
  unregisterDefaults: () => ipcRenderer.invoke('defaults:unregister'),
  openMini: () => ipcRenderer.invoke('mini:open'),
  closeMini: () => ipcRenderer.invoke('mini:close'),
  miniToTray: () => ipcRenderer.invoke('mini:tray'),
  pinMini: (v) => ipcRenderer.invoke('mini:pin', v),
  miniLayout: (l) => ipcRenderer.invoke('mini:layout', l),
  hideTray: () => ipcRenderer.invoke('tray:hide'),

  // Reproducciones y duplicados
  addPlay: (id) => ipcRenderer.invoke('plays:add', id),
  onPlays: on('plays:changed'),

});
