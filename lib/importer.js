const fs = require("fs");
const path = require("path");
const { paths } = require("./store");
const instances = require("./instances");
const { UserError } = require("./errors");

// コピーしないもの（ゲームフォルダ直下だけ）
const SKIP = new Set(["logs", "crash-reports", ".fabric", "webcache2", "cache"]);

const exists = (...p) => fs.existsSync(path.join(...p));
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(...p), "utf8"));
const isGameDir = (d) => ["saves", "mods", "options.txt", "resourcepacks", "config"].some((n) => exists(d, n));

// 対応していないローダーは、Vanillaとして引き継ぐ
function withLoader(base, loader, loaderName) {
  if (!loader || loader === "vanilla") return { ...base, loader: "vanilla" };
  if (loader === "fabric") return { ...base, loader: "fabric" };
  return {
    ...base,
    loader: "vanilla",
    warning: `元のローダー（${loaderName || loader}）には対応していないため、Vanillaとして引き継ぎます。MODは動作しません。`,
  };
}

function fromPrism(dir) {
  const pack = exists(dir, "mmc-pack.json") ? readJson(dir, "mmc-pack.json") : { components: [] };
  const find = (uid) => (pack.components || []).find((c) => c.uid === uid);
  let name = path.basename(dir);
  if (exists(dir, "instance.cfg")) {
    const m = fs.readFileSync(path.join(dir, "instance.cfg"), "utf8").match(/^name=(.*)$/m);
    if (m && m[1].trim()) name = m[1].trim();
  }
  const game = ["minecraft", ".minecraft"].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p)) || dir;
  const mc = find("net.minecraft") && find("net.minecraft").version;

  let loader = "vanilla";
  let loaderName = "";
  if (find("net.fabricmc.fabric-loader")) loader = "fabric";
  else if (find("org.quiltmc.quilt-loader")) (loader = "quilt"), (loaderName = "Quilt");
  else if (find("net.neoforged")) (loader = "neoforge"), (loaderName = "NeoForge");
  else if (find("net.minecraftforge")) (loader = "forge"), (loaderName = "Forge");

  return withLoader({ source: "Prism Launcher / MultiMC", gameDir: game, name, mc: mc || "" }, loader, loaderName);
}

function fromCurseForge(dir) {
  const j = readJson(dir, "minecraftinstance.json");
  const bl = j.baseModLoader && j.baseModLoader.name ? String(j.baseModLoader.name).toLowerCase() : "";
  let loader = "vanilla";
  let loaderName = "";
  if (bl.startsWith("fabric")) loader = "fabric";
  else if (bl.startsWith("neoforge")) (loader = "neoforge"), (loaderName = "NeoForge");
  else if (bl.startsWith("forge")) (loader = "forge"), (loaderName = "Forge");
  else if (bl.startsWith("quilt")) (loader = "quilt"), (loaderName = "Quilt");
  const mc = j.gameVersion || (j.baseModLoader && j.baseModLoader.minecraftVersion) || "";
  return withLoader({ source: "CurseForge", gameDir: dir, name: j.name || path.basename(dir), mc }, loader, loaderName);
}

function fromModrinth(dir) {
  const j = readJson(dir, "profile.json");
  const md = j.metadata || j;
  const loader = String(md.loader || "vanilla").toLowerCase();
  return withLoader(
    { source: "Modrinth App", gameDir: dir, name: md.name || path.basename(dir), mc: md.game_version || "" },
    loader,
    loader
  );
}

// 選ばれたフォルダを調べて、引き継ぎ情報を返す
function inspect(picked) {
  let dir = picked;
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UserError("フォルダを選択してください。");

  // Prismの minecraft / .minecraft フォルダを選ばれた場合は、1つ上を見る
  const parent = path.dirname(dir);
  const bn = path.basename(dir).toLowerCase();
  if ((bn === "minecraft" || bn === ".minecraft") && (exists(parent, "mmc-pack.json") || exists(parent, "instance.cfg"))) {
    dir = parent;
  }

  let found = null;
  try {
    if (exists(dir, "mmc-pack.json") || exists(dir, "instance.cfg")) found = fromPrism(dir);
    else if (exists(dir, "minecraftinstance.json")) found = fromCurseForge(dir);
    else if (exists(dir, "profile.json")) found = fromModrinth(dir);
  } catch {
    found = null; // 読めなかったら、普通のゲームフォルダ扱いにする
  }

  if (!found) {
    const game = [dir, path.join(dir, ".minecraft"), path.join(dir, "minecraft")].find((d) => fs.existsSync(d) && isGameDir(d));
    if (!game) throw new UserError("Minecraftのゲームフォルダが見つかりませんでした。起動構成のフォルダを選択してください。");
    const hasMods = exists(game, "mods") && fs.readdirSync(path.join(game, "mods")).some((f) => f.endsWith(".jar"));
    const label = path.basename(game).replace(/^\./, "");
    found = {
      source: "ゲームフォルダ",
      gameDir: game,
      name: label === "minecraft" ? "引き継ぎ" : label,
      mc: "",
      loader: hasMods ? "fabric" : "vanilla",
    };
  }
  return { ...found, name: String(found.name).slice(0, 30) };
}

async function run({ gameDir, name, mc, type, loader, memory }, report) {
  if (!gameDir || !fs.existsSync(gameDir) || !fs.statSync(gameDir).isDirectory()) {
    throw new UserError("引き継ぎ元のフォルダが見つかりません。");
  }
  const inst = await instances.create({ name, mc, type, loader, memory });
  const dest = paths.instance(inst.id);
  try {
    report("ファイルをコピーしています…（ワールドが大きいと時間がかかります）", null);
    await fs.promises.cp(gameDir, dest, {
      recursive: true,
      force: true,
      filter: (src) => !(path.dirname(src) === gameDir && SKIP.has(path.basename(src))),
    });
  } catch (e) {
    instances.remove(inst.id);
    throw e;
  }
  return inst;
}

module.exports = { inspect, run };
