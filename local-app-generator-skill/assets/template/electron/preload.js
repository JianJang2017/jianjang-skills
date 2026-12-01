const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nativeDB', {
  dbPath: null,
  async open() {
    const result = await ipcRenderer.invoke('db:open');
    this.dbPath = result.dbPath;
    return result;
  },
  all: (sql, params) => ipcRenderer.invoke('db:all', sql, params),
  run: (sql, params) => ipcRenderer.invoke('db:run', sql, params),
  exec: (sql) => ipcRenderer.invoke('db:exec', sql),
  exportBytes: () => ipcRenderer.invoke('db:exportBytes'),
  importBytes: (bytes) => ipcRenderer.invoke('db:importBytes', bytes),
});
