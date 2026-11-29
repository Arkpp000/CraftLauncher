const fs = require("fs");
const path = require("path");
const { getJson, download } = require("./http");
const { paths } = require("./store");

const MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const FABRIC = "https://meta.fabricmc.net/v2/versions";
const MIN_RELEASE_TIME = "2019-04-23"; // 1.14以降だけ対応

let cache = { at: 0, data: null };

async function manifest() {
  if (cache.data && Date.now() - cache.at < 10 * 60 * 1000) return cache.data;
  cache = { at: Date.now(), data: await getJson(MANIFEST) };
  return cache.data;
}

async function fabricGameSet() {
  const list = await getJson(`${FABRIC}/game`);
  return new Set(list.map((v) => v.version));
}

async function listMcVersions({ snapshots, loader }) {
  const m = await manifest();
  let list = m.versions.filter(
    (v) =>
      (v.type === "release" || (snapshots && v.type === "snapshot")) &&
      v.releaseTime >= MIN_RELEASE_TIME
  );
  if (loader === "fabric") {
    const set = await fabricGameSet();
    list = list.filter((v) => set.has(v.id));
  }
  return list.map((v) => ({ id: v.id, type: v.type }));
}

// 本家のバージョンJSONを保存して、パスを返す
async function ensureVanillaJson(id) {
  const file = path.join(paths.root(), "versions", id, `${id}.json`);
  if (fs.existsSync(file)) return file;
  const m = await manifest();
  const v = m.versions.find((x) => x.id === id);
  if (!v) throw new Error(`バージョンが見つかりません: ${id}`);
  await download(v.url, file, v.sha1);
  return file;
}

async function latestFabricLoader() {
  const list = await getJson(`${FABRIC}/loader`);
  const pick = list.find((l) => l.stable) || list[0];
  return pick.version;
}

// Fabricのプロファイルを保存して、バージョンIDを返す
async function ensureFabricProfile(mc, loaderVersion) {
  const id = `fabric-loader-${loaderVersion}-${mc}`;
  const file = path.join(paths.root(), "versions", id, `${id}.json`);
  if (fs.existsSync(file)) return id;
  const url = `${FABRIC}/loader/${encodeURIComponent(mc)}/${encodeURIComponent(loaderVersion)}/profile/json`;
  const profile = await getJson(url);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(profile, null, 2));
  return id;
}

module.exports = {
  listMcVersions,
  ensureVanillaJson,
  latestFabricLoader,
  ensureFabricProfile,
};
