const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const AdmZip = require("adm-zip");
const { download, pool } = require("./http");
const { paths } = require("./store");
const versions = require("./versions");
const javaLib = require("./java");
const auth = require("./auth");
const { UserError } = require("./errors");

const ARCH = { x64: "x64", arm64: "arm64", ia32: "x86" }[process.arch] || "x64";

// ---------- ルール判定 ----------

function ruleMatches(r) {
  if (r.features) return false; // 機能フラグは全部オフ扱い
  if (r.os) {
    if (r.os.name && r.os.name !== "windows") return false;
    if (r.os.arch && r.os.arch !== ARCH) return false;
    if (r.os.version && !new RegExp(r.os.version).test(os.release())) return false;
  }
  return true;
}

function ruleOk(rules) {
  if (!rules || rules.length === 0) return true;
  let ok = false;
  for (const r of rules) if (ruleMatches(r)) ok = r.action === "allow";
  return ok;
}

// ---------- バージョンJSON ----------

// "g:a:v:c" → "g:a:c"（バージョン違いを同一視する用）
function libKey(name) {
  const [g, a, , c] = name.split("@")[0].split(":");
  return `${g}:${a}${c ? ":" + c : ""}`;
}

// mavenの座標からファイルパスを作る
function coordsPath(name) {
  const [coord, ext = "jar"] = name.split("@");
  const [g, a, v, c] = coord.split(":");
  return `${g.replace(/\./g, "/")}/${a}/${v}/${a}-${v}${c ? "-" + c : ""}.${ext}`;
}

// inheritsFrom をたどって1つにまとめる
function loadVersion(id) {
  const file = path.join(paths.root(), "versions", id, `${id}.json`);
  const cur = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!cur.inheritsFrom) return { ...cur, _base: cur.id };

  const parent = loadVersion(cur.inheritsFrom);
  const own = new Set((cur.libraries || []).map((l) => libKey(l.name)));
  const libraries = [
    ...(cur.libraries || []),
    ...(parent.libraries || []).filter((l) => !own.has(libKey(l.name))),
  ];
  const pa = parent.arguments || {};
  const ca = cur.arguments || {};
  return {
    ...parent,
    ...cur,
    libraries,
    arguments: {
      game: [...(pa.game || []), ...(ca.game || [])],
      jvm: [...(pa.jvm || []), ...(ca.jvm || [])],
    },
    _base: parent._base,
  };
}

// ライブラリを「落とすファイル」の一覧にする
function resolveLibs(libs) {
  const out = [];
  for (const lib of libs) {
    if (!ruleOk(lib.rules)) continue;
    const d = lib.downloads;

    if (d && d.artifact) {
      if (d.artifact.url) out.push({ path: d.artifact.path, url: d.artifact.url, sha1: d.artifact.sha1, size: d.artifact.size });
    } else if (!d) {
      // Fabricなど、座標とURLだけのタイプ
      const p = coordsPath(lib.name);
      out.push({ path: p, url: (lib.url || "https://libraries.minecraft.net/") + p, sha1: lib.sha1 });
    }

    // 古い形式のnatives（1.18以前）
    if (lib.natives && lib.natives.windows && d && d.classifiers) {
      const cls = lib.natives.windows.replace("${arch}", process.arch === "ia32" ? "32" : "64");
      const a = d.classifiers[cls];
      if (a) out.push({ path: a.path, url: a.url, sha1: a.sha1, size: a.size, native: true, exclude: (lib.extract && lib.extract.exclude) || [] });
    }
  }
  return out;
}

// ---------- 引数 ----------

const sub = (s, vars) => s.replace(/\$\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

function expandArgs(list, vars) {
  const out = [];
  for (const a of list) {
    if (typeof a === "string") {
      out.push(sub(a, vars));
    } else if (ruleOk(a.rules)) {
      for (const x of Array.isArray(a.value) ? a.value : [a.value]) out.push(sub(x, vars));
    }
  }
  return out;
}

// ---------- ダウンロード ----------

function isOk(file, size) {
  try {
    const st = fs.statSync(file);
    return size != null ? st.size === size : st.size > 0;
  } catch {
    return false;
  }
}

async function fetchAll(items, label, report) {
  const todo = items.filter((i) => !isOk(i.dest, i.size));
  if (todo.length === 0) return;
  let done = 0;
  report(`${label} 0/${todo.length}`, 0);
  await pool(todo, 16, async (i) => {
    await download(i.url, i.dest, i.sha1);
    done++;
    report(`${label} ${done}/${todo.length}`, (done / todo.length) * 100);
  });
}

function extractNatives(file, dir, exclude) {
  const zip = new AdmZip(file);
  for (const e of zip.getEntries()) {
    if (e.isDirectory) continue;
    if (exclude.some((x) => e.entryName.startsWith(x))) continue;
    fs.writeFileSync(path.join(dir, path.basename(e.entryName)), e.getData());
  }
}

// 必要なファイルを全部そろえて、起動に使う情報を返す
async function prepare(v, report) {
  const root = paths.root();
  const base = v._base;

  const client = v.downloads && v.downloads.client;
  if (!client) throw new UserError("このバージョンは起動に対応していません。");
  const clientJar = path.join(root, "versions", base, `${base}.jar`);
  await fetchAll([{ dest: clientJar, url: client.url, sha1: client.sha1, size: client.size }], "本体を確認しています…", report);

  const libs = resolveLibs(v.libraries || []);
  await fetchAll(
    libs.map((l) => ({ dest: path.join(root, "libraries", l.path), url: l.url, sha1: l.sha1, size: l.size })),
    "ライブラリを確認しています…",
    report
  );

  // natives置き場（新しい版は空のままでOK）
  const nativesDir = path.join(root, "versions", v.id, "natives");
  fs.mkdirSync(nativesDir, { recursive: true });
  for (const l of libs.filter((x) => x.native)) {
    extractNatives(path.join(root, "libraries", l.path), nativesDir, l.exclude);
  }

  // アセット
  const assetsRoot = path.join(root, "assets");
  const idx = v.assetIndex;
  const idxFile = path.join(assetsRoot, "indexes", `${idx.id}.json`);
  await fetchAll([{ dest: idxFile, url: idx.url, sha1: idx.sha1, size: idx.size }], "アセット情報を確認しています…", report);
  const index = JSON.parse(fs.readFileSync(idxFile, "utf8"));
  const objs = new Map();
  for (const o of Object.values(index.objects)) {
    const h2 = o.hash.slice(0, 2);
    objs.set(o.hash, {
      dest: path.join(assetsRoot, "objects", h2, o.hash),
      url: `https://resources.download.minecraft.net/${h2}/${o.hash}`,
      sha1: o.hash,
      size: o.size,
    });
  }
  await fetchAll([...objs.values()], "アセットを確認しています…", report);

  // ログ設定
  let logArg = null;
  const lc = v.logging && v.logging.client;
  if (lc && lc.file) {
    const dest = path.join(assetsRoot, "log_configs", lc.file.id);
    await fetchAll([{ dest, url: lc.file.url, sha1: lc.file.sha1, size: lc.file.size }], "ログ設定を確認しています…", report);
    logArg = lc.argument.replace("${path}", dest);
  }

  const cp = new Set(libs.filter((x) => !x.native).map((l) => path.join(root, "libraries", l.path)));
  cp.add(clientJar);
  return { classpath: [...cp].join(path.delimiter), nativesDir, assetsRoot, logArg };
}

// ---------- 起動 ----------

function buildArgs({ v, p, user, instDir, memory }) {
  const root = paths.root();
  const vars = {
    auth_player_name: user.name,
    auth_uuid: user.uuid,
    auth_access_token: user.access_token,
    auth_session: user.access_token,
    auth_xuid: (user.meta && user.meta.xuid) || "",
    clientid: "",
    user_type: "msa",
    user_properties: "{}",
    version_name: v.id,
    version_type: v.type || "release",
    game_directory: instDir,
    assets_root: p.assetsRoot,
    game_assets: p.assetsRoot,
    assets_index_name: v.assetIndex.id,
    natives_directory: p.nativesDir,
    library_directory: path.join(root, "libraries"),
    classpath: p.classpath,
    classpath_separator: path.delimiter,
    launcher_name: "CraftLauncher",
    launcher_version: "1.0",
  };

  let jvm = expandArgs(v.arguments.jvm, vars);
  if (!jvm.includes(p.classpath)) {
    jvm = [`-Djava.library.path=${p.nativesDir}`, "-cp", p.classpath, ...jvm];
  }
  if (p.logArg) jvm.push(p.logArg);
  const game = expandArgs(v.arguments.game, vars);

  return [`-Xmx${memory}G`, "-Xms1G", ...jvm, v.mainClass, ...game];
}

async function run(inst, report, onClose) {
  await auth.refresh({ clear: false });
  const user = auth.mclcUser();
  if (!user) throw new UserError("先にMicrosoftアカウントでログインしてください。");

  report("バージョン情報を確認しています…", null);
  const vanillaFile = await versions.ensureVanillaJson(inst.mc);
  const vanilla = JSON.parse(fs.readFileSync(vanillaFile, "utf8"));
  const component = (vanilla.javaVersion && vanilla.javaVersion.component) || "jre-legacy";

  const javaPath = await javaLib.ensureJava(component, (d, t) =>
    report(`Javaを準備しています… ${d}/${t}`, t ? (d / t) * 100 : null)
  );

  let versionId = inst.mc;
  if (inst.loader === "fabric") {
    report("Fabricを準備しています…", null);
    versionId = await versions.ensureFabricProfile(inst.mc, inst.loaderVersion);
  }

  const v = loadVersion(versionId);
  const p = await prepare(v, report);

  const instDir = paths.instance(inst.id);
  fs.mkdirSync(instDir, { recursive: true });
  const args = buildArgs({ v, p, user, instDir, memory: inst.memory });

  report("Minecraftを起動しています…", null);
  fs.mkdirSync(paths.logs(), { recursive: true });
  const log = fs.createWriteStream(path.join(paths.logs(), `${inst.id}.log`), { flags: "w" });
  log.write(`[CraftLauncher] ${new Date().toISOString()} ${inst.name} / ${versionId}\n`);
  log.write(`[CraftLauncher] java: ${javaPath}\n[CraftLauncher] main: ${v.mainClass}\n`);

  const proc = spawn(javaPath, args, { cwd: instDir, windowsHide: true });
  proc.stdout.on("data", (d) => log.write(d));
  proc.stderr.on("data", (d) => log.write(d));
  proc.on("close", (code) => {
    log.end(`\n[CraftLauncher] exit ${code}\n`);
    onClose(code);
  });
  await new Promise((resolve, reject) => {
    proc.once("spawn", resolve);
    proc.once("error", reject);
  });
}

module.exports = { run, _test: { loadVersion, resolveLibs, expandArgs, ruleOk, coordsPath } };
