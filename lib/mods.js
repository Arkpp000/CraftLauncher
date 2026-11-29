const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { download, pool } = require("./http");
const mr = require("./modrinth");
const { paths, readJson, writeJson } = require("./store");
const instances = require("./instances");
const { UserError } = require("./errors");

const DAY = 24 * 60 * 60 * 1000;

const modsDir = (inst) => path.join(paths.instance(inst.id), "mods");
const metaFile = (inst) => path.join(paths.instance(inst.id), "mods-meta.json");

function readMeta(inst) {
  try {
    return JSON.parse(fs.readFileSync(metaFile(inst), "utf8"));
  } catch {
    return {};
  }
}
const writeMeta = (inst, m) => {
  fs.mkdirSync(path.dirname(metaFile(inst)), { recursive: true });
  fs.writeFileSync(metaFile(inst), JSON.stringify(m, null, 2));
};

// 正式版を優先して、なければ一番新しいもの
const pickVersion = (list) => list.find((v) => v.version_type === "release") || list[0] || null;

const baseName = (f) => f.replace(/\.disabled$/, "");

function getFabric(id) {
  const inst = instances.get(id);
  if (!inst) throw new UserError("起動構成が見つかりません。");
  if (inst.loader !== "fabric") throw new UserError("MODはFabricの起動構成にのみ導入できます。");
  return inst;
}

// 同じMODの古いファイルを消す
function removeProject(inst, meta, projectId) {
  for (const [file, m] of Object.entries(meta)) {
    if (m.project_id !== projectId) continue;
    for (const f of [file, file + ".disabled"]) {
      try {
        fs.unlinkSync(path.join(modsDir(inst), f));
      } catch {}
    }
    delete meta[file];
  }
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha1");
    fs.createReadStream(file).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
  });
}

// ---------- 導入 ----------

// 起動構成ごとに、このMODが入るか調べる
async function compat(projectId) {
  const vers = await mr.projectVersions(projectId, { loaders: ["fabric"] });
  return instances.list().map((i) => {
    const base = { id: i.id, name: i.name, mc: i.mc, loader: i.loader };
    if (i.loader !== "fabric") return { ...base, ok: false, reason: "Fabricではありません" };
    const ok = vers.some((v) => v.game_versions.includes(i.mc));
    return { ...base, ok, reason: ok ? "" : "このバージョンに対応していません" };
  });
}

async function installInto(inst, rootId, report) {
  const meta = readMeta(inst);
  const have = new Set(Object.values(meta).map((m) => m.project_id));
  const done = [];

  const visit = async (pid, depth) => {
    if (depth > 4 || done.some((d) => d.project_id === pid)) return;
    const v = pickVersion(await mr.projectVersions(pid, { loaders: [inst.loader], gameVersions: [inst.mc] }));
    if (!v) {
      if (depth === 0) throw new UserError("この起動構成に対応する版が見つかりませんでした。");
      return; // 依存先に対応版がないときは、そのまま進める
    }
    const file = v.files.find((f) => f.primary) || v.files[0];
    const name = path.basename(file.filename);
    if (!name.endsWith(".jar")) return;
    const title = (await mr.project(pid)).title;

    report(`${title} を導入しています…`, null);
    removeProject(inst, meta, pid);
    await download(file.url, path.join(modsDir(inst), name), file.hashes && file.hashes.sha1);
    meta[name] = { project_id: pid, version_id: v.id, title, version: v.version_number };
    have.add(pid);
    done.push({ project_id: pid, title, version: v.version_number });

    for (const d of v.dependencies || []) {
      if (d.dependency_type !== "required") continue;
      const depId = d.project_id || (d.version_id ? (await mr.version(d.version_id)).project_id : null);
      if (depId && !have.has(depId)) await visit(depId, depth + 1);
    }
  };

  try {
    await visit(rootId, 0);
  } finally {
    writeMeta(inst, meta);
  }
  return done;
}

// 導入先が決まっていなければ「選んでください」を返す
async function install({ projectId, instanceId }, report) {
  const options = await compat(projectId);
  let target = null;

  if (instanceId) {
    target = options.find((o) => o.id === instanceId);
    if (!target || !target.ok) throw new UserError("選択した起動構成には対応していません。");
  } else {
    const last = readJson("settings.json", {}).modTarget;
    if (last && Date.now() - last.at < DAY) {
      const o = options.find((x) => x.id === last.id);
      if (o && o.ok) target = o; // 前回から1日以内ならそこへ
    }
    if (!target) return { status: "choose", options };
  }

  const inst = getFabric(target.id);
  const installed = await installInto(inst, projectId, report);
  writeJson("settings.json", { ...readJson("settings.json", {}), modTarget: { id: inst.id, at: Date.now() } });
  return { status: "installed", instance: { id: inst.id, name: inst.name }, installed };
}

// ---------- 一覧・ON/OFF・削除 ----------

function safeFile(instId, file) {
  const inst = getFabric(instId);
  if (path.basename(file) !== file) throw new UserError("ファイル名が正しくありません。");
  return { inst, full: path.join(modsDir(inst), file) };
}

function listInstalled(instId) {
  const inst = getFabric(instId);
  const dir = modsDir(inst);
  fs.mkdirSync(dir, { recursive: true });
  const meta = readMeta(inst);
  return fs
    .readdirSync(dir)
    .filter((f) => /\.jar(\.disabled)?$/.test(f))
    .map((f) => {
      const m = meta[baseName(f)];
      return { file: f, enabled: !f.endsWith(".disabled"), title: m ? m.title : baseName(f), version: m ? m.version : "" };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

function setEnabled(instId, file, enabled) {
  const { full } = safeFile(instId, file);
  const next = enabled ? baseName(full) : baseName(full) + ".disabled";
  if (next !== full) fs.renameSync(full, next);
}

function remove(instId, file) {
  const { inst, full } = safeFile(instId, file);
  fs.rmSync(full, { force: true });
  const meta = readMeta(inst);
  delete meta[baseName(file)];
  writeMeta(inst, meta);
}

// ---------- 一括アップグレード・移行 ----------

async function upgrade({ fromId, toId }, report) {
  const from = getFabric(fromId);
  const to = getFabric(toId);
  const same = from.id === to.id;

  const dir = modsDir(from);
  fs.mkdirSync(dir, { recursive: true });
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".jar"));
  if (files.length === 0) throw new UserError("移行元にMODがありません。");

  report("MODを調べています…", null);
  const hashOf = {};
  for (const f of files) hashOf[f] = await sha1File(path.join(dir, f));
  const found = await mr.versionsFromHashes(Object.values(hashOf));

  const unknown = [];
  const projects = new Map(); // project_id → { file, version }
  for (const f of files) {
    const v = found[hashOf[f]];
    if (v) projects.set(v.project_id, { file: f, version: v });
    else unknown.push(f);
  }

  const titles = await mr.projectTitles([...projects.keys()]);
  const tmeta = readMeta(to);
  const result = { updated: [], latest: [], skipped: [], unknown };
  let n = 0;

  await pool([...projects.entries()], 4, async ([pid, src]) => {
    const title = titles[pid] || src.file;
    const v = pickVersion(await mr.projectVersions(pid, { loaders: [to.loader], gameVersions: [to.mc] }));
    report(`${title} を確認しています… ${++n}/${projects.size}`, (n / projects.size) * 100);

    if (!v) return result.skipped.push(title);
    if (same && src.version.id === v.id) return result.latest.push(title);

    const file = v.files.find((f) => f.primary) || v.files[0];
    const name = path.basename(file.filename);
    if (!name.endsWith(".jar")) return result.skipped.push(title);

    removeProject(to, tmeta, pid);
    await download(file.url, path.join(modsDir(to), name), file.hashes && file.hashes.sha1);
    if (same && src.file !== name) fs.rmSync(path.join(dir, src.file), { force: true });
    tmeta[name] = { project_id: pid, version_id: v.id, title, version: v.version_number };
    result.updated.push({ title, from: src.version.version_number, to: v.version_number });
  });

  writeMeta(to, tmeta);
  return { ...result, target: to.name };
}

module.exports = { install, listInstalled, setEnabled, remove, upgrade, _test: { compat } };
