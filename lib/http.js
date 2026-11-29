const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HEADERS = { "User-Agent": "CraftLauncher/1.0" };

async function getJson(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

// 失敗したら3回までやり直す
async function download(url, dest, sha1) {
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (sha1 && crypto.createHash("sha1").update(buf).digest("hex") !== sha1) {
        throw new Error(`ハッシュ不一致: ${url}`);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, buf);
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// 同時に limit 個まで並列で回す
async function pool(items, limit, worker) {
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}

module.exports = { getJson, postJson, download, pool };
