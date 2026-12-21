// 只暴露数据库文件的读写接口，渲染进程拿不到 Node 和文件系统的其他能力
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nativeStore', {
  info: () => ipcRenderer.invoke('store:info'),
  load: () => ipcRenderer.invoke('store:load'),
  save: (bytes) => ipcRenderer.invoke('store:save', bytes),
  openDir: () => ipcRenderer.invoke('store:openDir'),
});
