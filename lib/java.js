const fs = require("fs");
const path = require("path");
const { getJson, download, pool } = require("./http");
const { paths } = require("./store");
const { UserError } = require("./errors");

const ALL = "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";
const PLATFORM = { x64: "windows-x64", arm64: "windows-arm64", ia32: "windows-x86" };

// Mojang公式のJavaを落として、javaw.exeのパスを返す
async function ensureJava(component, onProgress) {
  if (process.platform !== "win32") {
    throw new UserError("現在はWindowsのみ対応しています。");
  }
  const dir = path.join(paths.runtime(), component);
  const javaw = path.join(dir, "bin", "javaw.exe");
  const ready = path.join(dir, ".ready");
  if (fs.existsSync(ready) && fs.existsSync(javaw)) return javaw;

  const all = await getJson(ALL);
  const entry = all[PLATFORM[process.arch] || "windows-x64"]?.[component]?.[0];
  if (!entry) throw new UserError("このバージョン用のJavaを取得できませんでした。");

  const manifest = await getJson(entry.manifest.url);
  const files = Object.entries(manifest.files).filter(([, f]) => f.type === "file");

  let done = 0;
  onProgress(0, files.length);
  await pool(files, 8, async ([rel, f]) => {
    const dest = path.resolve(dir, rel);
    if (!dest.startsWith(path.resolve(dir) + path.sep)) throw new Error("不正なパス");
    const raw = f.downloads.raw;
    let ok = false;
    try {
      ok = fs.statSync(dest).size === raw.size;
    } catch {}
    if (!ok) await download(raw.url, dest, raw.sha1);
    onProgress(++done, files.length);
  });

  fs.writeFileSync(ready, entry.version?.name || "ok");
  return javaw;
}

module.exports = { ensureJava };
