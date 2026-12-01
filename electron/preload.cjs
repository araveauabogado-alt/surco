const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const h = (_e, data) => cb(data);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('surco', {
  init: () => ipcRenderer.invoke('init'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  addFolder: () => ipcRenderer.invoke('folders:add'),
  removeFolder: (f) => ipcRenderer.invoke('folders:remove', f),
  scan: () => ipcRenderer.invoke('library:scan'),
  pickImage: () => ipcRenderer.invoke('dialog:pickImage'),
  writeTags: (items, cover) => ipcRenderer.invoke('tags:write', { items, cover }),
  planOrganize: (pattern, ids) => ipcRenderer.invoke('organize:plan', { pattern, ids }),
  applyOrganize: (pattern, ids) => ipcRenderer.invoke('organize:apply', { pattern, ids }),
  organizeHistory: () => ipcRenderer.invoke('organize:history'),
  undoOrganize: (id) => ipcRenderer.invoke('organize:undo', id),
  showInFolder: (id) => ipcRenderer.invoke('shell:show', id),
  onLibrary: on('library:changed'),
  onScan: on('scan:progress'),
  onTask: on('task:progress'),
  onAccent: on('system:accent')
});
