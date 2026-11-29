const { Auth } = require("msmc");
const { safeStorage } = require("electron");
const fs = require("fs");
const { paths, logError } = require("./store");
const { UserError } = require("./errors");

let session = null; // { mc, name }

const tokenFile = () => paths.file("account.bin");

// 更新トークンはWindowsの暗号化領域に入れる
function saveToken(token) {
  if (!safeStorage.isEncryptionAvailable()) return;
  fs.writeFileSync(tokenFile(), safeStorage.encryptString(token));
}

function loadToken() {
  try {
    return safeStorage.decryptString(fs.readFileSync(tokenFile()));
  } catch {
    return null;
  }
}

function clearToken() {
  try {
    fs.unlinkSync(tokenFile());
  } catch {}
}

const info = () => ({ loggedIn: !!session, name: session ? session.name : "" });

async function fromXbox(xbox) {
  const mc = await xbox.getMinecraft();
  if (!mc.profile) {
    throw new UserError("このアカウントでは Minecraft: Java Edition を所有していることを確認できませんでした。");
  }
  session = { mc, name: mc.profile.name };
  try {
    saveToken(xbox.save());
  } catch (e) {
    logError("saveToken", e);
  }
}

async function login() {
  let xbox;
  try {
    xbox = await new Auth("select_account").launch("electron");
  } catch {
    throw new UserError("ログインがキャンセルされたか、失敗しました。");
  }
  await fromXbox(xbox);
  return info();
}

// 保存したトークンで入り直す。失敗しても今のセッションは残す
async function refresh({ clear }) {
  const t = loadToken();
  if (!t) return info();
  try {
    await fromXbox(await new Auth("select_account").refresh(t));
  } catch (e) {
    logError("refresh", e);
    if (clear) {
      clearToken();
      session = null;
    }
  }
  return info();
}

function logout() {
  session = null;
  clearToken();
  return info();
}

// 起動用のユーザー情報
function mclcUser() {
  return session ? session.mc.mclc() : null;
}

// Mojang API用のアクセストークン
function token() {
  return session ? session.mc.mcToken : null;
}

module.exports = { login, refresh, logout, info, mclcUser, token };
