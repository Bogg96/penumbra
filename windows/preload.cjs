const { contextBridge, ipcRenderer, webUtils } = require('electron')
contextBridge.exposeInMainWorld('api', {
  call: (ch, ...a) => ipcRenderer.invoke('api', ch, ...a),
  send: (ch, ...a) => ipcRenderer.send('msg', ch, ...a),
  on: f => ipcRenderer.on('push', (_, t, d) => f(t, d)),
  pathOf: f => webUtils.getPathForFile(f)
})
