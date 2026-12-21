// 只暴露数据库文件、附件（按 file_id）和迁移前备份（按文件名）的读写接口，渲染进程拿不到 Node 和文件系统的其他能力
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nativeStore', {
  info: () => ipcRenderer.invoke('store:info'),
  load: () => ipcRenderer.invoke('store:load'),
  save: (bytes) => ipcRenderer.invoke('store:save', bytes),
  openDir: () => ipcRenderer.invoke('store:openDir'),
  fileSave: (id, bytes) => ipcRenderer.invoke('file:save', id, bytes),
  fileLoad: (id) => ipcRenderer.invoke('file:load', id),
  fileRemove: (id) => ipcRenderer.invoke('file:remove', id),
  fileList: () => ipcRenderer.invoke('file:list'),
  backupSave: (name, bytes) => ipcRenderer.invoke('backup:save', name, bytes),
  backupLoad: (name) => ipcRenderer.invoke('backup:load', name),
  backupRemove: (name) => ipcRenderer.invoke('backup:remove', name),
  backupList: () => ipcRenderer.invoke('backup:list'),
});
