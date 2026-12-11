const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('trayMenu', Object.freeze({
  onOpen: callback => ipcRenderer.on('day:tray-state', (_event, state) => callback(state)),
  expand: expanded => ipcRenderer.send('day:tray-expand', expanded),
  act: action => ipcRenderer.send('day:tray-action', action),
}))
