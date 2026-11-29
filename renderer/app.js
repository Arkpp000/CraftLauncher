const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const state = {
  page: "home",
  settings: { bannerUrl: "" },
  account: { loggedIn: false, name: "" },
  instances: [],
  running: new Set(),
  busy: false, // 起動準備の最中
};

// MODタブの状態
const mods = { tab: "search", query: "", hits: [], total: 0, loading: false, busy: false, instId: "", fromId: "", toId: "" };
// スキンタブの状態
const skin = { tab: "manage", lib: [], pendingLoad: null, data: null, pendingFile: null, pendingCape: undefined, variant: "CLASSIC", viewer: null };

const loaderLabel = (l) => (l === "fabric" ? "Fabric" : "Vanilla");
const fabricInstances = () => state.instances.filter((i) => i.loader === "fabric");

// ---------- トースト ----------
let toastTimer;
function toast(text, ms = 0, percent = null) {
  clearTimeout(toastTimer);
  $("#toastText").textContent = text;
  $("#toastBar").style.width = percent == null ? "0%" : `${Math.round(percent)}%`;
  $("#toastBarWrap").classList.toggle("hidden", percent == null);
  $("#toast").classList.remove("hidden");
  if (ms) toastTimer = setTimeout(() => $("#toast").classList.add("hidden"), ms);
}
const hideToast = () => $("#toast").classList.add("hidden");

// ---------- ページ ----------
const placeholder = (title, text) => `<div class="placeholder"><h1>${title}</h1><p>${text}</p></div>`;

const pages = {
  home() {
    const recent = [...state.instances]
      .sort((a, b) => (b.lastPlayed || b.created) - (a.lastPlayed || a.created))
      .slice(0, 4);
    const cards = recent.length
      ? recent
          .map(
            (i) => `<button class="inst-card" data-action="launch" data-id="${i.id}" ${state.running.has(i.id) || state.busy ? "disabled" : ""}>
              <b>${loaderLabel(i.loader)} ${esc(i.mc)}</b>
              <span>${esc(i.name)}${state.running.has(i.id) ? "（起動中）" : ""}</span>
            </button>`
          )
          .join("")
      : `<div class="empty">起動構成がありません。<br>「起動構成」タブから作成してください。</div>`;

    return `
      <div class="banner" id="banner">
        <div class="banner-shade"></div>
        <div class="banner-text"><h1>Minecraft</h1><p>Java Edition</p></div>
        <button class="chip" data-action="banner">🖼 バナーを変更</button>
      </div>
      <div class="panel">
        <h2>直近の起動構成</h2>
        ${cards}
      </div>`;
  },

  instances() {
    const cards = state.instances.length
      ? state.instances
          .map(
            (i) => `<div class="big-card">
              <div class="t"><span class="tag ${i.loader}">${loaderLabel(i.loader)}</span>${esc(i.mc)}</div>
              <div class="n">${esc(i.name)}</div>
              <div class="m">メモリ ${i.memory} GB</div>
              <div class="card-btns">
                <button class="btn play sm" data-action="launch" data-id="${i.id}" ${state.running.has(i.id) || state.busy ? "disabled" : ""}>${state.running.has(i.id) ? "起動中" : "起動"}</button>
                <button class="btn sm" data-action="edit" data-id="${i.id}">編集</button>
                <button class="btn sm" data-action="delete" data-id="${i.id}">削除</button>
              </div>
            </div>`
          )
          .join("")
      : `<div class="empty">まだ起動構成がありません。<br>「＋ 新規作成」から作ってみましょう。</div>`;

    return `
      <div class="page-head">
        <h1>起動構成</h1>
        <div class="head-btns">
          <button class="btn" data-action="import">他のランチャーから引き継ぐ</button>
          <button class="btn" data-action="logs">ログフォルダ</button>
          <button class="btn dark" data-action="new">＋ 新規作成</button>
        </div>
      </div>
      <div class="grid">${cards}</div>`;
  },

  mods() {
    const tabs = [["search", "検索"], ["installed", "導入済み"], ["upgrade", "アップグレード"]]
      .map(([k, l]) => `<button class="tab ${mods.tab === k ? "active" : ""}" data-action="mod-tab" data-tab="${k}">${l}</button>`)
      .join("");
    return `
      <div class="page-head"><h1>MOD導入</h1><div class="tabs">${tabs}</div></div>
      <div id="modBody">${modBody()}</div>`;
  },

  skin() {
    const tabs = [["manage", "変更"], ["library", "ライブラリ"], ["paint", "ペイント"]]
      .map(([k, l]) => `<button class="tab ${skin.tab === k ? "active" : ""}" data-action="skin-tab" data-tab="${k}">${l}</button>`)
      .join("");
    const body = skin.tab === "paint" ? paintBody() : skin.tab === "library" ? libraryBody() : manageBody();
    return `<div class="page-head"><h1>スキン・マント</h1><div class="tabs">${tabs}</div></div>${body}`;
  },

  bedrock: () => placeholder("Bedrock Edition", "準備中です。"),
};

function render() {
  document.querySelectorAll(".nav").forEach((b) => b.classList.toggle("active", b.dataset.page === state.page));
  if (state.page !== "skin") {
    destroyViewer();
    Paint.unmount();
  }
  $("#view").innerHTML = pages[state.page]();
  if (state.page === "home") applyBanner();
  if (state.page === "mods") afterMods();
  if (state.page === "skin") initSkin();
}

// 起動まわりの更新で、MODやスキンの画面を壊さないための軽い更新
function refresh() {
  if (state.page === "home" || state.page === "instances") render();
}

function applyBanner() {
  const b = $("#banner");
  if (b && state.settings.bannerUrl) b.style.backgroundImage = `url("${state.settings.bannerUrl}")`;
}

function renderAccount() {
  const a = state.account;
  $("#account").innerHTML = a.loggedIn
    ? `<div class="acc-name"><i class="dot"></i>${esc(a.name)}</div><button class="link" data-action="logout">ログアウト</button>`
    : `<button class="login-btn" data-action="login">Microsoftでログイン</button>`;
}

async function reloadInstances() {
  const r = await api.listInstances();
  state.instances = r.ok ? r.data : [];
}

// ---------- 起動・アカウント ----------
async function launchInstance(id) {
  if (state.busy || state.running.has(id)) return;
  if (!state.account.loggedIn) {
    toast("先にMicrosoftアカウントでログインしてください。", 4000);
    return;
  }
  state.busy = true;
  state.running.add(id);
  refresh();

  const r = await api.launch(id);
  state.busy = false;
  if (!r.ok) {
    state.running.delete(id);
    toast(r.message, 7000);
  } else {
    toast("Minecraftを起動しました。", 3000);
    await reloadInstances();
  }
  refresh();
}

async function doLogin() {
  toast("ログイン画面を開いています…");
  const r = await api.login();
  if (r.ok) {
    state.account = r.data;
    renderAccount();
    toast(`${r.data.name} としてログインしました。`, 3000);
    if (state.page === "skin") render();
  } else {
    toast(r.message, 5000);
  }
}

async function doLogout() {
  const ok = await askConfirm({
    title: "ログアウト",
    message: "ログアウトしますか？\n保存されているログイン情報も削除され、次回はMicrosoftアカウントでのログインが必要になります。",
    ok: "ログアウトする",
    danger: true,
  });
  if (!ok) return;
  const r = await api.logout();
  if (r.ok) state.account = r.data;
  renderAccount();
  if (state.page === "skin") render();
}

async function pickBanner() {
  const r = await api.pickBanner();
  if (r.ok && r.data) {
    state.settings.bannerUrl = r.data.url;
    applyBanner();
  }
}

async function deleteInstance(id) {
  const inst = state.instances.find((i) => i.id === id);
  if (!inst) return;
  const ok = await askConfirm({
    title: "起動構成を削除",
    message: `「${inst.name}」を削除しますか？\nワールドやMODもすべて削除されます。この操作は元に戻せません。`,
    ok: "削除する",
    danger: true,
  });
  if (!ok) return;
  const r = await api.deleteInstance(id);
  if (!r.ok) {
    toast(r.message, 5000);
    return;
  }
  await reloadInstances();
  refresh();
}

// ---------- ダイアログ ----------
function openModal(html) {
  const m = $("#modal");
  m.innerHTML = `<div class="dialog">${html}</div>`;
  m.classList.remove("hidden");
}
const closeModal = () => $("#modal").classList.add("hidden");

// ---------- 確認・入力ダイアログ（独自UI。最前面に重ねて出す） ----------
function askDialog(html, setup) {
  return new Promise((resolve) => {
    const el = $("#confirm");
    el.innerHTML = `<div class="dialog small">${html}</div>`;
    el.classList.remove("hidden");
    const done = (v) => {
      el.classList.add("hidden");
      el.innerHTML = "";
      el.onclick = null;
      document.removeEventListener("keydown", onKey, true);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        done(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    el.onclick = (e) => {
      if (e.target === el) done(null); // まわりをクリックで閉じる
    };
    setup(done);
  });
}

function askConfirm({ title, message, ok = "OK", cancel = "キャンセル", danger = false }) {
  return askDialog(
    `<h2>${esc(title)}</h2>
     <p class="msg">${esc(message).replace(/\n/g, "<br>")}</p>
     <div class="dlg-btns">
       <button class="btn" id="aNo">${esc(cancel)}</button>
       <button class="btn ${danger ? "danger" : "dark"}" id="aYes">${esc(ok)}</button>
     </div>`,
    (done) => {
      $("#aNo").onclick = () => done(false);
      $("#aYes").onclick = () => done(true);
      (danger ? $("#aNo") : $("#aYes")).focus(); // 危ない操作は、キャンセル側に最初のフォーカス
    }
  ).then((v) => v === true);
}

function askText({ title, label, value = "", ok = "保存", max = 30 }) {
  return askDialog(
    `<h2>${esc(title)}</h2>
     <div class="lbl">${esc(label)}</div>
     <input type="text" id="aText" maxlength="${max}" value="${esc(value)}">
     <div class="err" id="aErr"></div>
     <div class="dlg-btns">
       <button class="btn" id="aNo">キャンセル</button>
       <button class="btn dark" id="aYes">${esc(ok)}</button>
     </div>`,
    (done) => {
      const submit = () => {
        const v = $("#aText").value.trim();
        if (!v) return ($("#aErr").textContent = "名前を入力してください。");
        done(v);
      };
      $("#aNo").onclick = () => done(null);
      $("#aYes").onclick = submit;
      $("#aText").onkeydown = (e) => e.key === "Enter" && submit();
      $("#aText").focus();
      $("#aText").select();
    }
  );
}

// スキンの名前と腕の太さを聞く
function askSkinInfo({ name, variant }) {
  return askDialog(
    `<h2>スキンを保存</h2>
     <div class="lbl">名前</div>
     <input type="text" id="aText" maxlength="30" value="${esc(name)}">
     <div class="lbl">腕の太さ</div>
     <div class="seg">
       <label><input type="radio" name="avar" value="CLASSIC" ${variant !== "SLIM" ? "checked" : ""}><span>Classic</span></label>
       <label><input type="radio" name="avar" value="SLIM" ${variant === "SLIM" ? "checked" : ""}><span>Slim</span></label>
     </div>
     <div class="err" id="aErr"></div>
     <div class="dlg-btns">
       <button class="btn" id="aNo">キャンセル</button>
       <button class="btn dark" id="aYes">保存</button>
     </div>`,
    (done) => {
      const submit = () => {
        const v = $("#aText").value.trim();
        if (!v) return ($("#aErr").textContent = "名前を入力してください。");
        done({ name: v, variant: document.querySelector('input[name="avar"]:checked').value });
      };
      $("#aNo").onclick = () => done(null);
      $("#aYes").onclick = submit;
      $("#aText").onkeydown = (e) => e.key === "Enter" && submit();
      $("#aText").focus();
      $("#aText").select();
    }
  );
}

function memoryField(value) {
  return `<div class="lbl">メモリ <span class="tag accent" id="fMemLabel">${value} GB</span></div>
    <input type="range" id="fMem" min="2" max="16" value="${value}">`;
}

function bindMemory() {
  $("#fMem").oninput = () => ($("#fMemLabel").textContent = `${$("#fMem").value} GB`);
}

function openCreate() {
  openModal(`
    <h2>起動構成を作成</h2>
    <div class="lbl">名前</div>
    <input type="text" id="fName" maxlength="30" placeholder="例: Carrot Craft">
    <div class="lbl">ローダー</div>
    <div class="seg">
      <label><input type="radio" name="loader" value="fabric" checked><span>Fabric</span></label>
      <label><input type="radio" name="loader" value="vanilla"><span>Vanilla</span></label>
    </div>
    <div class="lbl">バージョン</div>
    <select id="fVer"></select>
    <label class="chk"><input type="checkbox" id="fSnap">スナップショットも表示</label>
    ${memoryField(4)}
    <div class="err" id="fErr"></div>
    <div class="dlg-btns">
      <button class="btn" id="fCancel">キャンセル</button>
      <button class="btn dark" id="fOk">作成</button>
    </div>`);
  bindMemory();

  const loader = () => document.querySelector('input[name="loader"]:checked').value;
  let seq = 0; // 連続で切り替えたとき、古い結果を捨てる用

  async function loadVersions() {
    const my = ++seq;
    const sel = $("#fVer");
    $("#fErr").textContent = "";
    $("#fOk").disabled = true;
    sel.innerHTML = "<option>読み込み中…</option>";
    const r = await api.getMcVersions({ snapshots: $("#fSnap").checked, loader: loader() });
    if (my !== seq) return;
    if (!r.ok || r.data.length === 0) {
      sel.innerHTML = "";
      $("#fErr").textContent = "バージョン一覧を取得できませんでした。インターネット接続をご確認ください。";
      return;
    }
    sel.innerHTML = r.data
      .map((v) => `<option value="${esc(v.id)}" data-type="${v.type}">${esc(v.id)}${v.type === "snapshot" ? "（スナップショット）" : ""}</option>`)
      .join("");
    $("#fOk").disabled = false;
  }

  document.querySelectorAll('input[name="loader"]').forEach((r) => (r.onchange = loadVersions));
  $("#fSnap").onchange = loadVersions;
  $("#fCancel").onclick = closeModal;
  $("#fOk").onclick = async () => {
    const sel = $("#fVer");
    $("#fOk").disabled = true;
    const r = await api.createInstance({
      name: $("#fName").value,
      mc: sel.value,
      type: sel.selectedOptions[0] ? sel.selectedOptions[0].dataset.type : "release",
      loader: loader(),
      memory: Number($("#fMem").value),
    });
    if (!r.ok) {
      $("#fErr").textContent = r.message;
      $("#fOk").disabled = false;
      return;
    }
    await reloadInstances();
    closeModal();
    refresh();
  };
  loadVersions();
  $("#fName").focus();
}

function openEdit(id) {
  const inst = state.instances.find((i) => i.id === id);
  if (!inst) return;
  openModal(`
    <h2>起動構成を編集</h2>
    <div class="lbl">名前</div>
    <input type="text" id="fName" maxlength="30" value="${esc(inst.name)}">
    <div class="lbl">バージョン</div>
    <div class="fixed">${loaderLabel(inst.loader)} ${esc(inst.mc)}（変更する場合は新しく作成してください）</div>
    ${memoryField(inst.memory)}
    <div class="err" id="fErr"></div>
    <div class="dlg-btns">
      <button class="btn" id="fCancel">キャンセル</button>
      <button class="btn dark" id="fOk">保存</button>
    </div>`);
  bindMemory();
  $("#fCancel").onclick = closeModal;
  $("#fOk").onclick = async () => {
    const r = await api.updateInstance({ id, name: $("#fName").value, memory: Number($("#fMem").value) });
    if (!r.ok) {
      $("#fErr").textContent = r.message;
      return;
    }
    await reloadInstances();
    closeModal();
    refresh();
  };
}

// ---------- MOD ----------
const fmtNum = (n) => (n >= 10000 ? `${Math.round(n / 1000) / 10}万` : String(n));

function instanceOptions(selected) {
  return fabricInstances()
    .map((i) => `<option value="${i.id}" ${i.id === selected ? "selected" : ""}>${esc(i.name)}（Fabric ${esc(i.mc)}）</option>`)
    .join("");
}

function hitsHtml() {
  if (mods.loading && mods.hits.length === 0) return `<div class="empty">読み込み中…</div>`;
  if (mods.hits.length === 0) return `<div class="empty">MODが見つかりませんでした。</div>`;
  const cards = mods.hits
    .map(
      (h) => `<div class="mod-card">
        ${h.icon ? `<img class="mod-icon" src="${esc(h.icon)}" alt="">` : `<div class="mod-icon"></div>`}
        <div class="mod-info">
          <b>${esc(h.title)}</b><span class="by">${esc(h.author)} ・ ${fmtNum(h.downloads)} DL</span>
          <p>${esc(h.description)}</p>
        </div>
        <button class="btn dark sm" data-action="mod-install" data-pid="${esc(h.id)}" data-title="${esc(h.title)}">導入</button>
      </div>`
    )
    .join("");
  const more =
    mods.hits.length < mods.total
      ? `<button class="btn more" data-action="mod-more" ${mods.loading ? "disabled" : ""}>もっと見る</button>`
      : "";
  return cards + more;
}

function modBody() {
  if (mods.tab === "search") {
    return `<div class="searchbar">
        <input type="text" id="modQ" placeholder="MODを検索（Modrinth）" value="${esc(mods.query)}">
        <button class="btn dark" data-action="mod-search">検索</button>
      </div>
      <div id="modHits">${hitsHtml()}</div>`;
  }
  if (fabricInstances().length === 0) {
    return `<div class="empty">Fabricの起動構成がありません。<br>先に「起動構成」タブで作成してください。</div>`;
  }
  if (mods.tab === "installed") {
    if (!fabricInstances().some((i) => i.id === mods.instId)) mods.instId = fabricInstances()[0].id;
    return `<div class="searchbar"><select id="modInst">${instanceOptions(mods.instId)}</select></div>
      <div id="modList"></div>`;
  }
  const first = fabricInstances()[0].id;
  if (!fabricInstances().some((i) => i.id === mods.fromId)) mods.fromId = first;
  if (!fabricInstances().some((i) => i.id === mods.toId)) mods.toId = mods.fromId;
  return `<div class="upgrade-box">
      <div class="note">移行元のMOD（ONのもの）を、移行先のバージョン用の最新版にして導入します。<br>同じ起動構成を選ぶと、その中のMODを最新版に更新します。</div>
      <div class="lbl">移行元</div><select id="modFrom">${instanceOptions(mods.fromId)}</select>
      <div class="lbl">移行先</div><select id="modTo">${instanceOptions(mods.toId)}</select>
      <button class="btn dark" data-action="mod-upgrade">最新版で更新・移行</button>
    </div>`;
}

function afterMods() {
  if (mods.tab === "search" && mods.hits.length === 0 && !mods.loading) searchMods(true);
  if (mods.tab === "installed") loadInstalled();
}

async function searchMods(reset) {
  if (mods.loading) return;
  if (reset) {
    const q = $("#modQ");
    if (q) mods.query = q.value.trim();
    mods.hits = [];
    mods.total = 0;
  }
  mods.loading = true;
  if ($("#modHits")) $("#modHits").innerHTML = hitsHtml();
  const r = await api.searchMods({ query: mods.query, offset: mods.hits.length });
  mods.loading = false;
  if (r.ok) {
    mods.hits = mods.hits.concat(r.data.hits);
    mods.total = r.data.total;
  } else {
    toast(r.message, 5000);
  }
  if ($("#modHits")) $("#modHits").innerHTML = hitsHtml();
}

async function loadInstalled() {
  const el = $("#modList");
  if (!el) return;
  el.innerHTML = `<div class="empty">読み込み中…</div>`;
  const r = await api.listMods(mods.instId);
  if (!$("#modList")) return;
  if (!r.ok) {
    $("#modList").innerHTML = `<div class="empty">${esc(r.message)}</div>`;
    return;
  }
  $("#modList").innerHTML = r.data.length
    ? r.data
        .map(
          (m) => `<div class="mod-row ${m.enabled ? "" : "off"}">
            <div class="mi">${esc(m.title)}<span>${esc(m.version)}</span></div>
            <button class="btn sm ${m.enabled ? "on" : "off"}" data-action="mod-toggle" data-file="${esc(m.file)}" data-enabled="${m.enabled}">${m.enabled ? "ON" : "OFF"}</button>
            <button class="btn sm" data-action="mod-del" data-file="${esc(m.file)}">削除</button>
          </div>`
        )
        .join("")
    : `<div class="empty">この起動構成にMODは入っていません。</div>`;
}

async function deleteMod(file) {
  const ok = await askConfirm({
    title: "MODを削除",
    message: `「${file.replace(/\.disabled$/, "")}」を削除しますか？`,
    ok: "削除する",
    danger: true,
  });
  if (!ok) return;
  const r = await api.removeMod({ instId: mods.instId, file });
  if (!r.ok) toast(r.message, 5000);
  loadInstalled();
}

async function installMod(pid, title, instanceId) {
  if (mods.busy) return;
  mods.busy = true;
  toast("対応状況を確認しています…");
  const r = await api.installMod({ projectId: pid, instanceId });
  mods.busy = false;
  if (!r.ok) {
    toast(r.message, 6000);
    return;
  }
  if (r.data.status === "choose") {
    hideToast();
    openChoose(pid, title, r.data.options);
    return;
  }
  const deps = r.data.installed.length - 1;
  toast(`「${title}」を導入しました。（${r.data.instance.name}${deps > 0 ? ` ／ 必要なMOD ${deps}件も導入` : ""}）`, 5000);
}

// 導入先の選択（対応していない起動構成は灰色）
function openChoose(pid, title, options) {
  const firstOk = options.find((o) => o.ok);
  const rows = options.length
    ? options
        .map(
          (o) => `<label class="opt ${o.ok ? "" : "disabled"}">
            <input type="radio" name="target" value="${o.id}" ${o.ok ? "" : "disabled"} ${firstOk && firstOk.id === o.id ? "checked" : ""}>
            <span>${esc(o.name)}（${loaderLabel(o.loader)} ${esc(o.mc)}）</span>
            ${o.ok ? "" : `<small>${esc(o.reason)}</small>`}
          </label>`
        )
        .join("")
    : `<div class="empty">起動構成がありません。</div>`;
  openModal(`
    <h2>導入先を選択</h2>
    <div class="fixed">「${esc(title)}」を入れる起動構成を選んでください。</div>
    <div style="margin-top:14px">${rows}</div>
    ${firstOk ? "" : `<div class="err">このMODに対応する起動構成がありません。</div>`}
    <div class="dlg-btns">
      <button class="btn" id="cCancel">キャンセル</button>
      <button class="btn dark" id="cOk" ${firstOk ? "" : "disabled"}>導入</button>
    </div>`);
  $("#cCancel").onclick = closeModal;
  $("#cOk").onclick = () => {
    const sel = document.querySelector('input[name="target"]:checked');
    if (!sel) return;
    closeModal();
    installMod(pid, title, sel.value);
  };
}

async function upgradeMods() {
  if (mods.busy) return;
  const from = state.instances.find((i) => i.id === mods.fromId);
  const to = state.instances.find((i) => i.id === mods.toId);
  if (!from || !to) return;
  const msg =
    from.id === to.id
      ? `「${to.name}」のMODを最新版に更新します。よろしいですか？`
      : `「${from.name}」のMODを、「${to.name}」（${to.mc}）用の最新版として導入します。よろしいですか？`;
  const ok = await askConfirm({
    title: from.id === to.id ? "MODを最新版に更新" : "MODを移行",
    message: msg,
    ok: "実行する",
  });
  if (!ok) return;

  mods.busy = true;
  toast("MODを調べています…");
  const r = await api.upgradeMods({ fromId: from.id, toId: to.id });
  mods.busy = false;
  hideToast();
  if (!r.ok) {
    toast(r.message, 6000);
    return;
  }
  const d = r.data;
  const list = (title, items) =>
    items.length ? `<h3>${title}（${items.length}件）</h3><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  openModal(`
    <h2>完了しました</h2>
    <div class="result">
      ${list("更新・導入", d.updated.map((u) => `${u.title}　${u.from} → ${u.to}`))}
      ${list("すでに最新", d.latest)}
      ${list("対応版がなく、導入できなかったMOD", d.skipped)}
      ${list("Modrinthにないため対象外のファイル", d.unknown)}
      ${d.updated.length + d.latest.length + d.skipped.length + d.unknown.length === 0 ? "<p>対象のMODがありませんでした。</p>" : ""}
    </div>
    <div class="dlg-btns"><button class="btn dark" id="rOk">閉じる</button></div>`);
  $("#rOk").onclick = closeModal;
}

// ---------- スキン・マント ----------
function destroyViewer() {
  if (skin.viewer) {
    skin.viewer.dispose();
    skin.viewer = null;
  }
}

function createViewer() {
  destroyViewer();
  const canvas = $("#skinCanvas");
  if (!canvas || !window.skinview3d) return;
  const v = new skinview3d.SkinViewer({ canvas, width: 300, height: 420 });
  v.autoRotate = true;
  v.autoRotateSpeed = 0.6;
  v.animation = new skinview3d.WalkingAnimation();
  skin.viewer = v;
}

const activeCapeId = () => {
  const c = skin.data && skin.data.capes.find((x) => x.active);
  return c ? c.id : null;
};
const selectedCapeId = () => (skin.pendingCape !== undefined ? skin.pendingCape : activeCapeId());

function updatePreview() {
  const v = skin.viewer;
  if (!v || !skin.data) return;
  const img = skin.pendingFile ? skin.pendingFile.image : skin.data.skin;
  if (img) v.loadSkin(img, { model: skin.variant === "SLIM" ? "slim" : "default" });
  const cape = skin.data.capes.find((c) => c.id === selectedCapeId());
  if (cape && cape.image) v.loadCape(cape.image);
  else v.resetCape();
}

function renderCapes() {
  const el = $("#capeList");
  if (!el || !skin.data) return;
  const sel = selectedCapeId();
  const tiles = skin.data.capes.map(
    (c) => `<button class="cape-tile ${c.id === sel ? "sel" : ""} ${c.active ? "cur" : ""}" data-action="cape-select" data-id="${esc(c.id)}">
      <div class="cape-img" style="background-image:url('${c.image}')"></div>${esc(c.alias)}</button>`
  );
  const none = `<button class="cape-tile ${sel === null ? "sel" : ""} ${activeCapeId() === null ? "cur" : ""}" data-action="cape-select" data-id="">
    <div class="cape-img cape-none">なし</div>マントなし</button>`;
  el.innerHTML = skin.data.capes.length ? none + tiles.join("") : `<span class="fixed">所持しているマントがありません。</span>`;
  const apply = $("#btnCapeApply");
  if (apply) apply.disabled = selectedCapeId() === activeCapeId();
}

async function loadSkinProfile() {
  const r = await api.getSkin();
  if (!r.ok) {
    toast(r.message, 6000);
    return;
  }
  skin.data = r.data;
  skin.variant = r.data.variant === "SLIM" ? "SLIM" : "CLASSIC";
  skin.pendingFile = null;
  skin.pendingCape = undefined;
  if (state.page !== "skin") return;
  const radio = document.querySelector(`input[name="variant"][value="${skin.variant}"]`);
  if (radio) radio.checked = true;
  if ($("#skinFile")) $("#skinFile").textContent = "未選択";
  if ($("#btnSkinApply")) $("#btnSkinApply").disabled = true;
  renderCapes();
  updatePreview();
}

function initSkin() {
  if (skin.tab === "paint") return mountPaint();
  if (skin.tab === "library") return loadLibrary();
  if (!state.account.loggedIn) return;
  createViewer();
  loadSkinProfile();
}

function manageBody() {
  if (!state.account.loggedIn) return placeholder("スキン・マント", "先にMicrosoftアカウントでログインしてください。<br>ペイントは、ログインしなくても使えます。");
  return `
    <div class="skin-wrap">
      <div class="skin-stage"><canvas id="skinCanvas" width="300" height="420"></canvas></div>
      <div class="skin-side">
        <div class="box">
          <h3>スキン</h3>
          <div class="row"><button class="btn" data-action="skin-pick">PNGを選ぶ</button><span class="fixed" id="skinFile">未選択</span></div>
          <div class="seg">
            <label><input type="radio" name="variant" value="CLASSIC" checked><span>Classic（太い腕）</span></label>
            <label><input type="radio" name="variant" value="SLIM"><span>Slim（細い腕）</span></label>
          </div>
          <button class="btn dark" id="btnSkinApply" data-action="skin-apply" disabled>スキンを適用</button>
        </div>
        <div class="box">
          <h3>マント</h3>
          <div class="capes" id="capeList"><span class="fixed">読み込み中…</span></div>
          <button class="btn dark" id="btnCapeApply" data-action="cape-apply" disabled>マントを適用</button>
        </div>
        <div class="note">マントは、お持ちのものの切り替えのみ対応しています。</div>
      </div>
    </div>`;
}

// ---------- ペイント ----------
function paintBody() {
  const sw = ["#111111", "#3a3a3f", "#6e6e75", "#a8a8ae", "#dcdce0", "#ffffff", "#8fc8ee", "#4a90c8", "#f1c9a5", "#d9a066", "#8d5524", "#5b3a1e", "#c0392b", "#e67e22", "#f1c40f", "#27ae60", "#2980b9", "#8e44ad"]
    .map((c) => `<button class="sw" data-color="${c}" style="background:${c}" title="${c}"></button>`)
    .join("");
  const tools = [["pen", "ペン"], ["eraser", "消しゴム"], ["fill", "塗りつぶし"], ["picker", "スポイト"]]
    .map(([k, l]) => `<button class="tool" data-tool="${k}">${l}</button>`)
    .join("");
  return `
    <div class="paint-wrap">
      <div class="paint-main">
        <div class="paint-tools">
          ${tools}
          <select id="pSize" title="ブラシの大きさ"><option value="1">1px</option><option value="2">2px</option><option value="3">3px</option></select>
          <span class="gap"></span>
          <button class="tool" data-pact="undo" title="Ctrl+Z">元に戻す</button>
          <button class="tool" data-pact="redo" title="Ctrl+Y">やり直す</button>
        </div>
        <div class="paint-stage"><canvas id="paintCanvas" width="448" height="448"></canvas></div>
        <div class="note">透明のままだと、ゲーム内で黒く見える部分があります。胴体・腕・脚などの内側は、色を塗っておくのがおすすめです。</div>
      </div>
      <div class="paint-side">
        <div class="box">
          <h3>色</h3>
          <div class="row"><input type="color" id="pColor" value="#111111"><span class="fixed">好きな色を選べます</span></div>
          <div class="swatches">${sw}</div>
          <div class="fixed">最近使った色</div>
          <div class="swatches" id="pRecent"></div>
        </div>
        <div class="box">
          <h3>レイヤー</h3>
          <div class="seg seg3">
            <label><input type="radio" name="ptarget" value="all" checked><span>全体</span></label>
            <label><input type="radio" name="ptarget" value="inner"><span>内側のみ</span></label>
            <label><input type="radio" name="ptarget" value="outer"><span>外側のみ</span></label>
          </div>
          <label class="chk"><input type="checkbox" id="pHide">外側のレイヤーを非表示にする</label>
          <label class="chk"><input type="checkbox" id="pGuide" checked>パーツのガイドを表示</label>
        </div>
        <div class="box">
          <h3>プレビュー</h3>
          <div class="paint-preview"><canvas id="paintPreview" width="220" height="300"></canvas></div>
          <div class="seg">
            <label><input type="radio" name="pvariant" value="CLASSIC" checked><span>Classic</span></label>
            <label><input type="radio" name="pvariant" value="SLIM"><span>Slim</span></label>
          </div>
        </div>
        <div class="box">
          <div class="row wrap">
            <button class="btn sm" data-pact="new">新規</button>
            <button class="btn sm" data-pact="current">現在のスキン</button>
            <button class="btn sm" data-pact="open">PNGを開く</button>
            <button class="btn sm" data-pact="save">PNGで保存</button>
            <button class="btn sm" data-pact="lib">ライブラリに保存</button>
          </div>
          <button class="btn dark" data-pact="apply">このスキンを適用</button>
        </div>
      </div>
    </div>`;
}

function mountPaint() {
  Paint.mount($("#view"), {
    canPreview: !!window.skinview3d,
    autoLoad: state.account.loggedIn && !skin.pendingLoad,
    loadCurrent: async () => {
      if (!state.account.loggedIn) {
        toast("ログインすると、現在のスキンを読み込めます。", 4000);
        return null;
      }
      if (!skin.data) {
        const r = await api.getSkin();
        if (!r.ok) {
          toast(r.message, 5000);
          return null;
        }
        skin.data = r.data;
      }
      return skin.data.skin || null;
    },
    openPng: async () => {
      const r = await api.pickSkin();
      if (!r.ok) {
        toast(r.message, 5000);
        return null;
      }
      return r.data ? r.data.image : null;
    },
    saveLib: async (uri, variant) => {
      const info = await askSkinInfo({ name: "新しいスキン", variant });
      if (!info) return;
      const r = await api.addSkin({ name: info.name, variant: info.variant, dataUri: uri });
      toast(r.ok ? "ライブラリに保存しました。" : r.message, r.ok ? 3000 : 6000);
    },
    save: async (uri) => {
      const r = await api.saveSkin(uri);
      if (!r.ok) toast(r.message, 5000);
      else if (r.data) toast("保存しました。", 3000);
    },
    apply: async (uri, variant) => {
      if (!state.account.loggedIn) return toast("先にMicrosoftアカウントでログインしてください。", 4000);
      const ok = await askConfirm({
        title: "スキンを適用",
        message: "このスキンを、お使いのアカウントに適用します。よろしいですか？",
        ok: "適用する",
      });
      if (!ok) return;
      toast("スキンを送信しています…");
      const r = await api.uploadSkinData({ dataUri: uri, variant });
      if (!r.ok) return toast(r.message, 6000);
      skin.data = null; // 次に読み込むときは取り直す
      toast("スキンを変更しました。ゲーム内には次回の起動から反映されます。", 5000);
    },
  });
  if (skin.pendingLoad) {
    const p = skin.pendingLoad;
    skin.pendingLoad = null;
    Paint.loadImage(p.image, p.variant); // ライブラリの「編集」から来たとき
  }
}

// ---------- スキンのライブラリ ----------
function libraryBody() {
  return `
    <div class="lib-head">
      <div class="note">お気に入りのスキンを保存しておいて、ワンクリックで着替えられます。</div>
      <div class="head-btns">
        <button class="btn" data-action="lib-add-current">現在のスキンを保存</button>
        <button class="btn dark" data-action="lib-add-file">＋ PNGから追加</button>
      </div>
    </div>
    <div id="libList"><div class="empty">読み込み中…</div></div>`;
}

// 正面から見た全身を、小さく描く
function drawFront(canvas, uri, slim) {
  const img = new Image();
  img.onload = () => {
    const c = canvas.getContext("2d");
    const S = 3;
    const aw = slim ? 3 : 4;
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, canvas.width, canvas.height);
    const part = (sx, sy, w, h, dx, dy) => {
      if (sy + h > img.height) return; // 古い形式の画像は、ない部分を飛ばす
      c.drawImage(img, sx, sy, w, h, dx * S, dy * S, w * S, h * S);
    };
    part(4, 20, 4, 12, 4, 20); part(4, 36, 4, 12, 4, 20); // 右脚
    part(20, 52, 4, 12, 8, 20); part(4, 52, 4, 12, 8, 20); // 左脚
    part(20, 20, 8, 12, 4, 8); part(20, 36, 8, 12, 4, 8); // 胴体
    part(44, 20, aw, 12, 4 - aw, 8); part(44, 36, aw, 12, 4 - aw, 8); // 右腕
    part(36, 52, aw, 12, 12, 8); part(52, 52, aw, 12, 12, 8); // 左腕
    part(8, 8, 8, 8, 4, 0); part(40, 8, 8, 8, 4, 0); // 頭
  };
  img.src = uri;
}

async function loadLibrary() {
  const r = await api.listSkinLib();
  if (!r.ok) return toast(r.message, 5000);
  skin.lib = r.data;
  renderLibrary();
}

function renderLibrary() {
  const el = $("#libList");
  if (!el) return;
  if (skin.lib.length === 0) {
    el.innerHTML = `<div class="empty">保存したスキンはまだありません。<br>「現在のスキンを保存」か「PNGから追加」で登録できます。</div>`;
    return;
  }
  const list = [...skin.lib].reverse(); // 新しい順
  el.innerHTML = `<div class="skins">${list
    .map(
      (e) => `<div class="skin-card">
        <canvas class="thumb" width="48" height="96" data-id="${e.id}"></canvas>
        <div class="sc-body">
          <div class="n">${esc(e.name)}</div>
          <span class="tag ${e.variant === "SLIM" ? "vanilla" : "fabric"}">${e.variant === "SLIM" ? "Slim" : "Classic"}</span>
          <div class="card-btns wrap">
            <button class="btn play sm" data-action="lib-apply" data-id="${e.id}">適用</button>
            <button class="btn sm" data-action="lib-edit" data-id="${e.id}">編集</button>
            <button class="btn sm" data-action="lib-rename" data-id="${e.id}">名前</button>
            <button class="btn sm" data-action="lib-del" data-id="${e.id}">削除</button>
          </div>
        </div>
      </div>`
    )
    .join("")}</div>`;
  el.querySelectorAll("canvas.thumb").forEach((cv) => {
    const e = skin.lib.find((x) => x.id === cv.dataset.id);
    if (e && e.image) drawFront(cv, e.image, e.variant === "SLIM");
  });
}

async function libAdd(image, variant, defaultName) {
  const info = await askSkinInfo({ name: defaultName, variant });
  if (!info) return;
  const r = await api.addSkin({ name: info.name, variant: info.variant, dataUri: image });
  if (!r.ok) return toast(r.message, 6000);
  toast("ライブラリに保存しました。", 3000);
  loadLibrary();
}

async function libAddCurrent() {
  if (!state.account.loggedIn) return toast("先にMicrosoftアカウントでログインしてください。", 4000);
  toast("現在のスキンを読み込んでいます…");
  const r = await api.getSkin();
  hideToast();
  if (!r.ok) return toast(r.message, 6000);
  if (!r.data.skin) return toast("現在のスキンを取得できませんでした。", 5000);
  libAdd(r.data.skin, r.data.variant, "現在のスキン");
}

async function libAddFile() {
  const r = await api.pickSkin();
  if (!r.ok) return toast(r.message, 5000);
  if (r.data) libAdd(r.data.image, "CLASSIC", r.data.name.replace(/\.png$/i, "").slice(0, 30));
}

async function libApply(id) {
  if (!state.account.loggedIn) return toast("先にMicrosoftアカウントでログインしてください。", 4000);
  toast("スキンを送信しています…");
  const r = await api.applySavedSkin(id);
  if (!r.ok) return toast(r.message, 6000);
  skin.data = null;
  toast("スキンを変更しました。ゲーム内には次回の起動から反映されます。", 5000);
}

async function libRename(id) {
  const e = skin.lib.find((x) => x.id === id);
  if (!e) return;
  const name = await askText({ title: "名前を変更", label: "名前", value: e.name });
  if (!name) return;
  const r = await api.renameSkin({ id, name });
  if (!r.ok) return toast(r.message, 5000);
  loadLibrary();
}

async function libDelete(id) {
  const e = skin.lib.find((x) => x.id === id);
  if (!e) return;
  const ok = await askConfirm({
    title: "スキンを削除",
    message: `「${e.name}」をライブラリから削除しますか？\nアカウントに適用中のスキンは変わりません。`,
    ok: "削除する",
    danger: true,
  });
  if (!ok) return;
  const r = await api.removeSkin(id);
  if (!r.ok) return toast(r.message, 5000);
  loadLibrary();
}

function libEdit(id) {
  const e = skin.lib.find((x) => x.id === id);
  if (!e) return;
  skin.pendingLoad = { image: e.image, variant: e.variant };
  skin.tab = "paint";
  destroyViewer();
  Paint.unmount();
  render();
}

// ---------- 他のランチャーから引き継ぎ ----------
async function importFromOther() {
  const r = await api.pickImport();
  if (!r.ok) return toast(r.message, 6000);
  if (r.data) openImport(r.data);
}

function openImport(det) {
  openModal(`
    <h2>起動構成を引き継ぐ</h2>
    <div class="fixed">検出：${esc(det.source)}</div>
    ${det.warning ? `<div class="err" style="min-height:0">${esc(det.warning)}</div>` : ""}
    <div class="lbl">名前</div>
    <input type="text" id="fName" maxlength="30" value="${esc(det.name)}">
    <div class="lbl">ローダー</div>
    <div class="seg">
      <label><input type="radio" name="loader" value="fabric" ${det.loader === "fabric" ? "checked" : ""}><span>Fabric</span></label>
      <label><input type="radio" name="loader" value="vanilla" ${det.loader !== "fabric" ? "checked" : ""}><span>Vanilla</span></label>
    </div>
    <div class="lbl">バージョン</div>
    <select id="fVer"></select>
    ${memoryField(4)}
    <div class="err" id="fErr"></div>
    <div class="dlg-btns">
      <button class="btn" id="fCancel">キャンセル</button>
      <button class="btn dark" id="fOk">引き継ぐ</button>
    </div>`);
  bindMemory();

  const loader = () => document.querySelector('input[name="loader"]:checked').value;
  let want = det.mc; // 元のバージョン。ローダーを切り替えても探し直す
  let seq = 0;

  async function loadVersions() {
    const my = ++seq;
    const sel = $("#fVer");
    $("#fErr").textContent = "";
    $("#fOk").disabled = true;
    sel.innerHTML = "<option>読み込み中…</option>";
    const r = await api.getMcVersions({ snapshots: true, loader: loader() });
    if (my !== seq) return;
    if (!r.ok || r.data.length === 0) {
      sel.innerHTML = "";
      $("#fErr").textContent = "バージョン一覧を取得できませんでした。インターネット接続をご確認ください。";
      return;
    }
    sel.innerHTML = r.data
      .map((v) => `<option value="${esc(v.id)}" data-type="${v.type}">${esc(v.id)}${v.type === "snapshot" ? "（スナップショット）" : ""}</option>`)
      .join("");
    if (want && r.data.some((v) => v.id === want)) {
      sel.value = want;
    } else if (want) {
      $("#fErr").textContent = `元のバージョン（${want}）は、このローダーでは対応していません。近いバージョンを選んでください。`;
    }
    $("#fOk").disabled = false;
  }

  document.querySelectorAll('input[name="loader"]').forEach((r) => (r.onchange = loadVersions));
  $("#fVer").onchange = () => (want = $("#fVer").value);
  $("#fCancel").onclick = closeModal;
  $("#fOk").onclick = async () => {
    const sel = $("#fVer");
    $("#fOk").disabled = true;
    $("#fErr").textContent = "";
    toast("ファイルをコピーしています…");
    const r = await api.runImport({
      gameDir: det.gameDir,
      name: $("#fName").value,
      mc: sel.value,
      type: sel.selectedOptions[0] ? sel.selectedOptions[0].dataset.type : "release",
      loader: loader(),
      memory: Number($("#fMem").value),
    });
    if (!r.ok) {
      hideToast();
      $("#fErr").textContent = r.message;
      $("#fOk").disabled = false;
      return;
    }
    await reloadInstances();
    closeModal();
    toast(`「${r.data.name}」を引き継ぎました。`, 4000);
    refresh();
  };
  loadVersions();
}

async function pickSkin() {
  const r = await api.pickSkin();
  if (!r.ok) return toast(r.message, 5000);
  if (!r.data) return;
  skin.pendingFile = r.data;
  $("#skinFile").textContent = r.data.name;
  $("#btnSkinApply").disabled = false;
  updatePreview();
}

async function applySkin() {
  if (!skin.pendingFile) return;
  toast("スキンを送信しています…");
  const r = await api.uploadSkin({ path: skin.pendingFile.path, variant: skin.variant });
  if (!r.ok) return toast(r.message, 6000);
  toast("スキンを変更しました。ゲーム内には次回の起動から反映されます。", 5000);
  await loadSkinProfile();
}

async function applyCape() {
  toast("マントを変更しています…");
  const r = await api.setCape(selectedCapeId());
  if (!r.ok) return toast(r.message, 6000);
  toast("マントを変更しました。", 4000);
  await loadSkinProfile();
}

// ---------- イベント ----------
document.addEventListener("click", (e) => {
  const nav = e.target.closest(".nav");
  if (nav) {
    state.page = nav.dataset.page;
    render();
    return;
  }
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const d = el.dataset;
  switch (d.action) {
    case "launch": launchInstance(d.id); break;
    case "new": openCreate(); break;
    case "edit": openEdit(d.id); break;
    case "delete": deleteInstance(d.id); break;
    case "banner": pickBanner(); break;
    case "login": doLogin(); break;
    case "logout": doLogout(); break;
    case "logs": api.openLogs(); break;
    case "import": importFromOther(); break;
    case "skin-tab":
      skin.tab = d.tab;
      destroyViewer();
      Paint.unmount();
      render();
      break;
    case "mod-tab":
      mods.tab = d.tab;
      render();
      break;
    case "mod-search": searchMods(true); break;
    case "mod-more": searchMods(false); break;
    case "mod-install": installMod(d.pid, d.title); break;
    case "mod-toggle":
      api.toggleMod({ instId: mods.instId, file: d.file, enabled: d.enabled !== "true" }).then((r) => {
        if (!r.ok) toast(r.message, 5000);
        loadInstalled();
      });
      break;
    case "mod-del": deleteMod(d.file); break;
    case "mod-upgrade": upgradeMods(); break;
    case "lib-add-current": libAddCurrent(); break;
    case "lib-add-file": libAddFile(); break;
    case "lib-apply": libApply(d.id); break;
    case "lib-edit": libEdit(d.id); break;
    case "lib-rename": libRename(d.id); break;
    case "lib-del": libDelete(d.id); break;
    case "skin-pick": pickSkin(); break;
    case "skin-apply": applySkin(); break;
    case "cape-select":
      skin.pendingCape = d.id === "" ? null : d.id;
      renderCapes();
      updatePreview();
      break;
    case "cape-apply": applyCape(); break;
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "modQ") searchMods(true);
});

document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "modInst") {
    mods.instId = t.value;
    loadInstalled();
  } else if (t.id === "modFrom") {
    mods.fromId = t.value;
  } else if (t.id === "modTo") {
    mods.toId = t.value;
  } else if (t.name === "variant") {
    skin.variant = t.value;
    updatePreview();
  }
});

$("#btnMin").onclick = () => api.minimize();
$("#btnClose").onclick = () => api.close();

api.on("status", ({ text, percent }) => toast(text, 0, percent));
api.on("closed", ({ id, code }) => {
  state.running.delete(id);
  refresh();
  toast(
    code === 0
      ? "Minecraftが終了しました。"
      : `Minecraftが予期せず終了しました。（コード ${code}）ログフォルダの内容をご確認ください。`,
    6000
  );
});

// ---------- 起動 ----------
(async function init() {
  renderAccount();
  const [s, i] = await Promise.all([api.getSettings(), api.listInstances()]);
  if (s.ok) state.settings = s.data;
  if (i.ok) state.instances = i.data;
  render();

  const a = await api.getAccount(); // 保存済みアカウントの確認を待つ
  if (a.ok) state.account = a.data;
  renderAccount();
})();
