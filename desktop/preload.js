const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pharmacia", {
  call: (method, payload) => ipcRenderer.invoke("pharmacia:call", method, payload),
});
