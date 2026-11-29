const { getJson, postJson } = require("./http");

const API = "https://api.modrinth.com/v2";

// 値はJSONにして、URL用に変換する
const qs = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(typeof v === "string" ? v : JSON.stringify(v))}`)
    .join("&");

async function search({ query, offset = 0 }) {
  const facets = [
    ["project_type:mod"],
    ["categories:fabric"],
    ["client_side:required", "client_side:optional"], // サーバー専用は除く
  ];
  const r = await getJson(
    `${API}/search?${qs({ query, facets, limit: 20, offset, index: query ? "relevance" : "downloads" })}`
  );
  return {
    total: r.total_hits,
    hits: r.hits.map((h) => ({
      id: h.project_id,
      title: h.title,
      description: h.description,
      icon: h.icon_url || "",
      author: h.author,
      downloads: h.downloads,
    })),
  };
}

// 新しい順で返ってくる
const projectVersions = (id, { loaders, gameVersions } = {}) =>
  getJson(`${API}/project/${encodeURIComponent(id)}/version?${qs({ loaders, game_versions: gameVersions })}`);

const project = (id) => getJson(`${API}/project/${encodeURIComponent(id)}`);
const version = (id) => getJson(`${API}/version/${encodeURIComponent(id)}`);

// ファイルのSHA-1から、どのMODか調べる
const versionsFromHashes = (hashes) => postJson(`${API}/version_files`, { hashes, algorithm: "sha1" });

async function projectTitles(ids) {
  if (ids.length === 0) return {};
  const list = await getJson(`${API}/projects?${qs({ ids })}`);
  return Object.fromEntries(list.map((p) => [p.id, p.title]));
}

module.exports = { search, projectVersions, project, version, versionsFromHashes, projectTitles };
