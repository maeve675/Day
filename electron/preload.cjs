const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, callback) {
  const listener = (_event, ...args) => callback(...args)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('desktop', Object.freeze({
  exportBackup: () => ipcRenderer.invoke('day:export-backup'),
  restoreBackup: () => ipcRenderer.invoke('day:restore-backup'),
  onRestored: (callback) => subscribe('day:restored', callback),
  onVisibility: (callback) => subscribe('day:visibility', callback),
  clipboardReady: () => ipcRenderer.invoke('day:clipboard-ready'),
  clipboardAction: (action, id) => ipcRenderer.invoke('day:clipboard-action', action, id),
  onClipboard: (callback) => subscribe('day:clipboard-changed', callback),
  ready: () => ipcRenderer.invoke('day:ready'),
  dispatch: (action) => ipcRenderer.invoke('day:action', action),
  setPanel: (value) => ipcRenderer.invoke('day:panel', value),
  setTopmost: (value) => ipcRenderer.invoke('day:topmost', value),
  setStartup: (value) => ipcRenderer.invoke('day:startup', value),
  startGesture: (edge) => ipcRenderer.send('day:gesture-start', edge),
  stopGesture: () => ipcRenderer.send('day:gesture-stop'),
  onShowFocus: (callback) => subscribe('day:show-focus', callback),
  onSettings: (callback) => subscribe('day:open-settings', callback),
  onStartup: (callback) => subscribe('day:startup-changed', callback),
  onGestureEnd: (callback) => subscribe('day:gesture-ended', callback),
  onState: (callback) => subscribe('day:state', callback),
  onRefresh: (callback) => subscribe('day:refresh', callback),
  focusReady: () => ipcRenderer.invoke('day:focus-ready'),
  focusCommand: (command) => ipcRenderer.invoke('day:focus-command', command),
  onFocus: (callback) => subscribe('day:focus', callback),
  onFocusFinished: (callback) => subscribe('day:focus-finished', callback),
  onFocusError: (callback) => subscribe('day:focus-error', callback),
}))
