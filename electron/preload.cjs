const { contextBridge, ipcRenderer } = require("electron");
const invoke = async (channel, ...args) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const listen = (channel, fn) => {
  const cb = (_, data) => fn(data);
  ipcRenderer.on(channel, cb);
  return () => ipcRenderer.removeListener(channel, cb);
};
contextBridge.exposeInMainWorld("iridium", {
  saveRecording: (b) => invoke("recording:save", b),
  exportPdf: (d) => invoke("note:pdf", d),
  init: () => invoke("app:init"),
  chooseVault: () => invoke("vault:choose"),
  openRecent: (p) => invoke("vault:recent", p),
  demo: () => invoke("vault:demo"),
  read: (p) => invoke("file:read", p),
  search: (query) => invoke("vault:search", query),
  rebuildIndex: () => invoke("vault:rebuild"),
  save: (d) => invoke("file:save", d),
  create: (p, t, f) => invoke("file:create", p, t, f),
  rename: (a, b, l) => invoke("file:rename", a, b, l),
  remove: (p) => invoke("file:remove", p),
  history: (p) => invoke("file:history", p),
  trash: () => invoke("trash:list"),
  restoreTrash: (id) => invoke("trash:restore", id),
  settings: (p) => invoke("settings:save", p),
  importFiles: () => invoke("file:import"),
  reveal: (p) => invoke("file:reveal", p),
  revealVault: () => invoke("vault:reveal"),
  external: (u) => invoke("link:external", u),
  minimize: () => invoke("window:minimize"),
  maximize: () => invoke("window:maximize"),
  close: () => invoke("window:close"),
  closeReady: () => invoke("window:closeReady"),
  exportVault: () => invoke("vault:export"),
  exportNote: (d) => invoke("note:export", d),
  onChanged: (fn) => listen("vault:changed", fn),
  onIssue: (fn) => listen("vault:issue", fn),
  onBeforeClose: (fn) => listen("app:before-close", fn),
});
