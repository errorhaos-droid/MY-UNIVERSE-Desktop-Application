'use strict';
// Узкий мост: интерфейс не получает ipcRenderer, Node.js или доступ к БД.
const { contextBridge, ipcRenderer } = require('electron');

const unwrap = r => {
  if (!r || !r.ok) throw new Error((r && r.error) || 'Неизвестная ошибка');
  return r.data;
};

contextBridge.exposeInMainWorld('universe', {
  call: async (name, ...args) => unwrap(await ipcRenderer.invoke('svc:call', String(name), ...args)),
  pickCover: async () => unwrap(await ipcRenderer.invoke('svc:pickCover')),
  tmdb: async (name, ...args) => unwrap(await ipcRenderer.invoke('tmdb:call', String(name), ...args)),
  updates: async action => unwrap(await ipcRenderer.invoke('updates:call', String(action))),
  onUpdateState: callback => {
    if (typeof callback !== 'function') throw new TypeError('Ожидается функция обратного вызова');
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('updates:state', listener);
    return () => ipcRenderer.removeListener('updates:state', listener);
  },
});
