const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("baymaxDesktop", {
  setAlwaysOnTop: (on) => ipcRenderer.invoke("pin", on),
  isAlwaysOnTop: () => ipcRenderer.invoke("pinned"),
  setMode: (mode) => ipcRenderer.invoke("set-mode", mode),
  minimize: () => ipcRenderer.invoke("minimize"),
  resize: (width, height) => ipcRenderer.invoke("resize", width, height),
  getSize: () => ipcRenderer.invoke("size"),
  close: () => ipcRenderer.invoke("close"),
  open: (kind, target, dryRun) => ipcRenderer.invoke("open", kind, target, dryRun),
});
