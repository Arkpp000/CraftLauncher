const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { readJson, writeJson, paths } = require("./store");
const { UserError } = require("./errors");
const versions = require("./versions");

const FILE = "instances.json";

const list = () => readJson(FILE, []);
const get = (id) => list().find((i) => i.id === id);

const clampMem = (n) => Math.min(16, Math.max(2, Math.round(Number(n)) || 4));

function cleanName(name) {
  const n = String(name || "").trim();
  if (!n) throw new UserError("名前を入力してください。");
  if (n.length > 30) throw new UserError("名前は30文字以内で入力してください。");
  return n;
}

async function create({ name, mc, type, loader, memory }) {
  const n = cleanName(name);
  if (!mc) throw new UserError("バージョンを選択してください。");
  if (loader !== "fabric" && loader !== "vanilla") throw new UserError("ローダーが正しくありません。");

  const inst = {
    id: crypto.randomUUID(),
    name: n,
    mc: String(mc),
    type: type === "snapshot" ? "snapshot" : "release",
    loader,
    loaderVersion: loader === "fabric" ? await versions.latestFabricLoader() : "",
    memory: clampMem(memory),
    created: Date.now(),
    lastPlayed: 0,
  };
  fs.mkdirSync(path.join(paths.instance(inst.id), "mods"), { recursive: true });
  writeJson(FILE, [...list(), inst]);
  return inst;
}

function update(id, { name, memory }) {
  const all = list();
  const inst = all.find((i) => i.id === id);
  if (!inst) throw new UserError("起動構成が見つかりません。");
  inst.name = cleanName(name);
  inst.memory = clampMem(memory);
  writeJson(FILE, all);
  return inst;
}

function remove(id) {
  writeJson(FILE, list().filter((i) => i.id !== id));
  fs.rmSync(paths.instance(id), { recursive: true, force: true });
}

function touch(id) {
  const all = list();
  const inst = all.find((i) => i.id === id);
  if (inst) {
    inst.lastPlayed = Date.now();
    writeJson(FILE, all);
  }
}

module.exports = { list, get, create, update, remove, touch };
