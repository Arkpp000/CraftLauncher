const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { paths, readJson, writeJson } = require("./store");
const skin = require("./skin");
const { UserError } = require("./errors");

// 保存したスキンの置き場（skins/ に画像、skins.json に名前など）
const FILE = "skins.json";
const MAX = 100;

const dir = () => paths.file("skins");
const index = () => readJson(FILE, []);

function pngPath(id) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("bad id");
  return path.join(dir(), `${id}.png`);
}

function cleanName(name) {
  const n = String(name || "").trim();
  if (!n) throw new UserError("名前を入力してください。");
  if (n.length > 30) throw new UserError("名前は30文字以内で入力してください。");
  return n;
}

function list() {
  return index().map((e) => {
    let image = "";
    try {
      image = "data:image/png;base64," + fs.readFileSync(pngPath(e.id)).toString("base64");
    } catch {}
    return { ...e, image };
  });
}

function add({ name, variant, dataUri }) {
  const buf = skin.decodeDataUri(dataUri);
  const all = index();
  if (all.length >= MAX) throw new UserError(`保存できるスキンは${MAX}個までです。`);
  const entry = {
    id: crypto.randomUUID(),
    name: cleanName(name),
    variant: variant === "SLIM" ? "SLIM" : "CLASSIC",
    created: Date.now(),
  };
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(pngPath(entry.id), buf);
  writeJson(FILE, [...all, entry]);
  return entry;
}

function rename({ id, name }) {
  const all = index();
  const e = all.find((x) => x.id === id);
  if (!e) throw new UserError("スキンが見つかりません。");
  e.name = cleanName(name);
  writeJson(FILE, all);
}

function remove(id) {
  writeJson(FILE, index().filter((x) => x.id !== id));
  fs.rmSync(pngPath(id), { force: true });
}

async function apply(id) {
  const e = index().find((x) => x.id === id);
  if (!e) throw new UserError("スキンが見つかりません。");
  await skin.uploadSkinBuffer(fs.readFileSync(pngPath(id)), e.variant);
}

module.exports = { list, add, rename, remove, apply };
