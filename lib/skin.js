const fs = require("fs");
const path = require("path");
const auth = require("./auth");
const { UserError } = require("./errors");

const API = "https://api.minecraftservices.com/minecraft/profile";

// 401ならトークンを更新して、1回だけやり直す
async function call(method, url, body, headers = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = auth.token();
    if (!token) throw new UserError("先にMicrosoftアカウントでログインしてください。");
    const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body });
    if (res.status === 401 && attempt === 0) {
      await auth.refresh({ clear: false });
      continue;
    }
    if (!res.ok) throw new UserError(`Mojangのサーバーに受け付けてもらえませんでした。（${res.status}）`);
    return res;
  }
}

async function toDataUri(url) {
  try {
    const res = await fetch(url.replace(/^http:/, "https:"));
    const buf = Buffer.from(await res.arrayBuffer());
    return "data:image/png;base64," + buf.toString("base64");
  } catch {
    return "";
  }
}

async function getProfile() {
  const p = await (await call("GET", API)).json();
  const skin = (p.skins || []).find((s) => s.state === "ACTIVE") || (p.skins || [])[0];
  const capes = await Promise.all(
    (p.capes || []).map(async (c) => ({
      id: c.id,
      alias: c.alias || "Cape",
      active: c.state === "ACTIVE",
      image: await toDataUri(c.url),
    }))
  );
  return {
    name: p.name,
    variant: skin ? skin.variant : "CLASSIC",
    skin: skin ? await toDataUri(skin.url) : "",
    capes,
  };
}

// PNGの中身をチェックする（64x64 か 64x32）
function checkPng(buf) {
  const isPng = buf.length > 24 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!isPng) throw new UserError("PNG画像を選択してください。");
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== 64 || (h !== 64 && h !== 32)) {
    throw new UserError(`スキン画像のサイズは 64×64 である必要があります。（選択された画像: ${w}×${h}）`);
  }
  return buf;
}

function readSkinFile(file) {
  const buf = checkPng(fs.readFileSync(file));
  return { buf, image: "data:image/png;base64," + buf.toString("base64"), name: path.basename(file) };
}

// 画面から来る data:image/png;base64,... を戻す
function decodeDataUri(uri) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(uri || ""));
  if (!m) throw new UserError("画像データが正しくありません。");
  return checkPng(Buffer.from(m[1], "base64"));
}

async function uploadSkinBuffer(buf, variant) {
  const form = new FormData();
  form.append("variant", variant === "SLIM" ? "slim" : "classic");
  form.append("file", new Blob([buf], { type: "image/png" }), "skin.png");
  await call("POST", `${API}/skins`, form);
}

const uploadSkin = (file, variant) => uploadSkinBuffer(readSkinFile(file).buf, variant);

async function setCape(id) {
  if (id) {
    await call("PUT", `${API}/capes/active`, JSON.stringify({ capeId: id }), { "Content-Type": "application/json" });
  } else {
    await call("DELETE", `${API}/capes/active`);
  }
}

module.exports = { getProfile, readSkinFile, decodeDataUri, uploadSkin, uploadSkinBuffer, setCape };
