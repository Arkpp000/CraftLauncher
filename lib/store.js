const { app } = require("electron");
const fs = require("fs");
const path = require("path");

const base = () => app.getPath("userData");

const paths = {
  root: () => path.join(base(), "minecraft"), // 共有の素材置き場
  runtime: () => path.join(base(), "runtime"), // Java置き場
  logs: () => path.join(base(), "logs"),
  instance: (id) => {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("bad id");
    return path.join(base(), "instances", id);
  },
  file: (name) => path.join(base(), name),
};

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(paths.file(name), "utf8"));
  } catch {
    return fallback;
  }
}

// 書き込み途中で壊れないように、いったん別名で書く
function writeJson(name, data) {
  const file = paths.file(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

function logError(tag, err) {
  try {
    fs.mkdirSync(paths.logs(), { recursive: true });
    const line = `[${new Date().toISOString()}] ${tag}: ${err && err.stack ? err.stack : err}\n`;
    fs.appendFileSync(path.join(paths.logs(), "launcher.log"), line);
  } catch {}
}

module.exports = { paths, readJson, writeJson, logError };
