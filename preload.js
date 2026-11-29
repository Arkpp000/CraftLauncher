const { contextBridge, ipcRenderer } = require("electron");

const events = ["status", "closed"];
const call = (ch) => (arg) => ipcRenderer.invoke(ch, arg);

contextBridge.exposeInMainWorld("api", {
  getSettings: call("settings:get"),
  pickBanner: call("banner:pick"),
  getAccount: call("account:get"),
  login: call("account:login"),
  logout: call("account:logout"),
  getMcVersions: call("versions:list"),
  listInstances: call("instances:list"),
  createInstance: call("instances:create"),
  updateInstance: call("instances:update"),
  deleteInstance: call("instances:delete"),
  launch: call("launch"),
  openLogs: call("logs:open"),
  searchMods: call("mods:search"),
  installMod: call("mods:install"),
  listMods: call("mods:list"),
  toggleMod: call("mods:toggle"),
  removeMod: call("mods:remove"),
  upgradeMods: call("mods:upgrade"),
  getSkin: call("skin:get"),
  pickSkin: call("skin:pick"),
  uploadSkin: call("skin:upload"),
  setCape: call("cape:set"),
  uploadSkinData: call("skin:upload-data"),
  saveSkin: call("skin:save"),
  pickImport: call("import:pick"),
  runImport: call("import:run"),
  listSkinLib: call("skinlib:list"),
  addSkin: call("skinlib:add"),
  renameSkin: call("skinlib:rename"),
  removeSkin: call("skinlib:remove"),
  applySavedSkin: call("skinlib:apply"),
  minimize: () => ipcRenderer.send("win-min"),
  close: () => ipcRenderer.send("win-close"),
  on: (ch, fn) => {
    if (events.includes(ch)) ipcRenderer.on(ch, (_, d) => fn(d));
  },
});
