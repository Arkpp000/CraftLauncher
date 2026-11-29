const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const { paths, readJson, writeJson, logError } = require("./lib/store");
const { UserError } = require("./lib/errors");
const auth = require("./lib/auth");
const versions = require("./lib/versions");
const instances = require("./lib/instances");
const launch = require("./lib/launch");
const modrinth = require("./lib/modrinth");
const mods = require("./lib/mods");
const skin = require("./lib/skin");
const importer = require("./lib/importer");
const skinlib = require("./lib/skinlib");

let win = null;
const running = new Set();
const send = (ch, data) => win && win.webContents.send(ch, data);
const report = (text, percent) => send("status", { text, percent });

const loadSettings = () => ({ banner: "", ...readJson("settings.json", {}) });
const bannerUrl = (p) => (p && fs.existsSync(p) ? pathToFileURL(p).href : "");

// 例外は画面用のメッセージに直して返す
function handle(ch, fn) {
  ipcMain.handle(ch, async (e, arg) => {
    try {
      return { ok: true, data: await fn(arg) };
    } catch (err) {
      logError(ch, err);
      const message =
        err instanceof UserError
          ? err.message
          : `エラーが発生しました。（${String(err && err.message).slice(0, 120)}）`;
      return { ok: false, message };
    }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 700,
    frame: false,
    transparent: true,
    resizable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
    },
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
}

// 起動と同時に、保存済みアカウントで入り直しておく
let restoring = Promise.resolve();
app.whenReady().then(() => {
  restoring = auth.refresh({ clear: true }).catch(() => {});
  createWindow();
});
app.on("window-all-closed", () => app.quit());

// ---------- 設定・アカウント ----------
handle("settings:get", () => {
  const s = loadSettings();
  return { ...s, bannerUrl: bannerUrl(s.banner) };
});

handle("banner:pick", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "バナー画像を選択",
    properties: ["openFile"],
    filters: [{ name: "画像", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  writeJson("settings.json", { ...loadSettings(), banner: p });
  return { url: bannerUrl(p) };
});

handle("account:get", async () => {
  await restoring;
  return auth.info();
});
handle("account:login", () => auth.login());
handle("account:logout", () => auth.logout());

// ---------- 起動構成・起動 ----------
handle("versions:list", (opts) => versions.listMcVersions(opts));

handle("instances:list", () => instances.list());
handle("instances:create", (data) => instances.create(data));
handle("instances:update", ({ id, name, memory }) => instances.update(id, { name, memory }));
handle("instances:delete", (id) => {
  if (running.has(id)) throw new UserError("起動中の起動構成は削除できません。");
  instances.remove(id);
});

handle("launch", async (id) => {
  const inst = instances.get(id);
  if (!inst) throw new UserError("起動構成が見つかりません。");
  if (running.has(id)) throw new UserError("すでに起動しています。");

  running.add(id);
  try {
    await launch.run(inst, report, (code) => {
      running.delete(id);
      send("closed", { id, code });
    });
    instances.touch(id);
  } catch (err) {
    running.delete(id);
    throw err;
  }
});

// ---------- 他のランチャーから引き継ぎ ----------
handle("import:pick", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "引き継ぐ起動構成のフォルダを選択",
    properties: ["openDirectory"],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return importer.inspect(r.filePaths[0]);
});
handle("import:run", (data) => importer.run(data, report));

handle("logs:open", () => {
  fs.mkdirSync(paths.logs(), { recursive: true });
  return shell.openPath(paths.logs());
});

// ---------- MOD ----------
handle("mods:search", (opts) => modrinth.search(opts));
handle("mods:install", (opts) => mods.install(opts, report));
handle("mods:list", (instId) => mods.listInstalled(instId));
handle("mods:toggle", ({ instId, file, enabled }) => mods.setEnabled(instId, file, enabled));
handle("mods:remove", ({ instId, file }) => mods.remove(instId, file));
handle("mods:upgrade", (opts) => mods.upgrade(opts, report));

// ---------- スキン・マント ----------
handle("skin:get", () => skin.getProfile());

handle("skin:pick", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "スキン画像を選択",
    properties: ["openFile"],
    filters: [{ name: "PNG画像", extensions: ["png"] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const info = skin.readSkinFile(r.filePaths[0]);
  return { path: r.filePaths[0], image: info.image, name: info.name };
});

handle("skin:upload", ({ path: file, variant }) => skin.uploadSkin(file, variant));
handle("skin:upload-data", ({ dataUri, variant }) => skin.uploadSkinBuffer(skin.decodeDataUri(dataUri), variant));

// ペイントで作った画像をPNGで保存
handle("skin:save", async (dataUri) => {
  const buf = skin.decodeDataUri(dataUri);
  const r = await dialog.showSaveDialog(win, {
    title: "スキンを保存",
    defaultPath: "skin.png",
    filters: [{ name: "PNG画像", extensions: ["png"] }],
  });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, buf);
  return true;
});
handle("cape:set", (id) => skin.setCape(id));

// ---------- スキンの保存（ライブラリ） ----------
handle("skinlib:list", () => skinlib.list());
handle("skinlib:add", (data) => skinlib.add(data));
handle("skinlib:rename", (data) => skinlib.rename(data));
handle("skinlib:remove", (id) => skinlib.remove(id));
handle("skinlib:apply", (id) => skinlib.apply(id));

ipcMain.on("win-min", () => win && win.minimize());
ipcMain.on("win-close", () => win && win.close());
