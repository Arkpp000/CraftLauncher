// スキンのペイントエディタ（64x64）
const Paint = (() => {
  const N = 64;
  const Z = 7; // 1ピクセルの表示サイズ
  const PX = N * Z;

  // x, y, 幅, 高さ（スキン画像の中の、パーツごとの場所）
  const INNER = [["頭", 0, 0, 32, 16], ["右脚", 0, 16, 16, 16], ["胴体", 16, 16, 24, 16], ["右腕", 40, 16, 16, 16], ["左脚", 16, 48, 16, 16], ["左腕", 32, 48, 16, 16]];
  const OUTER = [["帽子", 32, 0, 32, 16], ["右ズボン", 0, 32, 16, 16], ["上着", 16, 32, 24, 16], ["右袖", 40, 32, 16, 16], ["左ズボン", 0, 48, 16, 16], ["左袖", 48, 48, 16, 16]];

  const SWATCHES = ["#111111", "#3a3a3f", "#6e6e75", "#a8a8ae", "#dcdce0", "#ffffff", "#8fc8ee", "#4a90c8", "#f1c9a5", "#d9a066", "#8d5524", "#5b3a1e", "#c0392b", "#e67e22", "#f1c40f", "#27ae60", "#2980b9", "#8e44ad"];

  const isOuter = (x, y) => OUTER.some((r) => x >= r[1] && x < r[1] + r[3] && y >= r[2] && y < r[2] + r[4]);

  const hexToRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

  // 2点の間を、すき間なくつなぐ
  function line(x0, y0, x1, y1, cb) {
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    for (;;) {
      cb(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  }

  // 同じ色でつながっている範囲を塗る（編集できない場所は越えない）
  function floodFill(data, x, y, rgba, allowed) {
    const at = (px, py) => (py * N + px) * 4;
    const i0 = at(x, y);
    const target = [data[i0], data[i0 + 1], data[i0 + 2], data[i0 + 3]];
    if (target.every((v, k) => v === rgba[k])) return 0;
    const same = (i) => data[i] === target[0] && data[i + 1] === target[1] && data[i + 2] === target[2] && data[i + 3] === target[3];
    const stack = [[x, y]];
    let n = 0;
    while (stack.length) {
      const [px, py] = stack.pop();
      if (px < 0 || py < 0 || px >= N || py >= N || !allowed(px, py)) continue;
      const i = at(px, py);
      if (!same(i)) continue;
      data[i] = rgba[0]; data[i + 1] = rgba[1]; data[i + 2] = rgba[2]; data[i + 3] = rgba[3];
      n++;
      stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
    }
    return n;
  }

  // ---------- 状態 ----------
  const st = {
    canvas: null, ctx: null, view: null, vctx: null, tmp: null,
    tool: "pen", color: "#111111", size: 1, target: "all",
    hideOuter: false, guide: true,
    undo: [], redo: [], recent: [],
    drawing: false, last: null,
    viewer: null, model: "default", active: false, opts: null, timer: 0, fresh: true,
  };

  function ensureCanvas() {
    if (st.canvas) return;
    st.canvas = document.createElement("canvas");
    st.canvas.width = st.canvas.height = N;
    st.ctx = st.canvas.getContext("2d", { willReadFrequently: true });
  }

  const allowed = (x, y) => {
    if (x < 0 || y < 0 || x >= N || y >= N) return false;
    if (st.target === "inner") return !isOuter(x, y);
    if (st.target === "outer") return isOuter(x, y);
    return true;
  };

  // ---------- 描画 ----------
  function draw() {
    const v = st.vctx;
    if (!v) return;
    v.clearRect(0, 0, PX, PX);
    v.imageSmoothingEnabled = false;

    let src = st.canvas;
    if (st.hideOuter) {
      if (!st.tmp) { st.tmp = document.createElement("canvas"); st.tmp.width = st.tmp.height = N; }
      const t = st.tmp.getContext("2d");
      t.clearRect(0, 0, N, N);
      t.drawImage(st.canvas, 0, 0);
      OUTER.forEach((r) => t.clearRect(r[1], r[2], r[3], r[4]));
      src = st.tmp;
    }
    v.drawImage(src, 0, 0, PX, PX);

    // ピクセルの目盛り
    v.strokeStyle = "rgba(0,0,0,0.06)";
    v.lineWidth = 1;
    v.beginPath();
    for (let i = 0; i <= N; i++) {
      v.moveTo(i * Z + 0.5, 0); v.lineTo(i * Z + 0.5, PX);
      v.moveTo(0, i * Z + 0.5); v.lineTo(PX, i * Z + 0.5);
    }
    v.stroke();

    if (st.guide) {
      v.font = "10px sans-serif";
      v.textBaseline = "top";
      for (const [list, color] of [[INNER, "rgba(79,150,200,0.9)"], [OUTER, "rgba(17,17,17,0.55)"]]) {
        v.strokeStyle = color;
        v.fillStyle = color;
        for (const [label, x, y, w, h] of list) {
          v.strokeRect(x * Z + 0.5, y * Z + 0.5, w * Z, h * Z);
          v.fillText(label, x * Z + 3, y * Z + 3);
        }
      }
    }
  }

  function schedulePreview() {
    if (!st.viewer) return;
    clearTimeout(st.timer);
    st.timer = setTimeout(() => st.viewer && st.viewer.loadSkin(st.canvas, { model: st.model }), 120);
  }

  const changed = () => { draw(); schedulePreview(); };

  // ---------- 編集 ----------
  function pushUndo() {
    st.undo.push(st.ctx.getImageData(0, 0, N, N));
    if (st.undo.length > 60) st.undo.shift();
    st.redo = [];
  }

  function undo() {
    if (!st.undo.length) return;
    st.redo.push(st.ctx.getImageData(0, 0, N, N));
    st.ctx.putImageData(st.undo.pop(), 0, 0);
    changed();
  }

  function redo() {
    if (!st.redo.length) return;
    st.undo.push(st.ctx.getImageData(0, 0, N, N));
    st.ctx.putImageData(st.redo.pop(), 0, 0);
    changed();
  }

  function dab(x, y) {
    const s = st.size;
    const off = Math.floor(s / 2);
    for (let dy = 0; dy < s; dy++) {
      for (let dx = 0; dx < s; dx++) {
        const px = x - off + dx, py = y - off + dy;
        if (!allowed(px, py)) continue;
        if (st.tool === "eraser") st.ctx.clearRect(px, py, 1, 1);
        else { st.ctx.fillStyle = st.color; st.ctx.fillRect(px, py, 1, 1); }
      }
    }
  }

  function pos(e) {
    const r = st.view.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) * N) / r.width), Math.floor(((e.clientY - r.top) * N) / r.height)];
  }

  function setColor(hex) {
    st.color = hex;
    const input = document.getElementById("pColor");
    if (input) input.value = hex;
    refreshUI();
  }

  function rememberColor() {
    st.recent = [st.color, ...st.recent.filter((c) => c !== st.color)].slice(0, 8);
    refreshUI();
  }

  function down(e) {
    const [x, y] = pos(e);
    if (!allowed(x, y) && st.tool !== "picker") return;
    if (st.tool === "picker") {
      const d = st.ctx.getImageData(x, y, 1, 1).data;
      if (d[3] > 0) setColor("#" + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join(""));
      return;
    }
    pushUndo();
    if (st.tool === "fill") {
      const img = st.ctx.getImageData(0, 0, N, N);
      floodFill(img.data, x, y, [...hexToRgb(st.color), 255], allowed);
      st.ctx.putImageData(img, 0, 0);
      rememberColor();
      changed();
      return;
    }
    st.drawing = true;
    st.last = [x, y];
    st.view.setPointerCapture(e.pointerId);
    dab(x, y);
    if (st.tool === "pen") rememberColor();
    draw();
  }

  function move(e) {
    if (!st.drawing) return;
    const [x, y] = pos(e);
    line(st.last[0], st.last[1], x, y, dab);
    st.last = [x, y];
    draw();
  }

  function up() {
    if (!st.drawing) return;
    st.drawing = false;
    schedulePreview();
  }

  // 画像を読み込む（64x32なら上半分だけ入る）
  function loadImage(uri, variant) {
    ensureCanvas();
    if (variant) {
      st.model = variant === "SLIM" ? "slim" : "default";
      document.querySelectorAll('input[name="pvariant"]').forEach((r) => (r.checked = r.value === variant));
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        pushUndo();
        st.ctx.clearRect(0, 0, N, N);
        st.ctx.drawImage(img, 0, 0);
        st.fresh = false;
        changed();
        resolve(true);
      };
      img.onerror = () => resolve(false);
      img.src = uri;
    });
  }

  const dataUri = () => st.canvas.toDataURL("image/png");
  const variant = () => (st.model === "slim" ? "SLIM" : "CLASSIC");

  // ---------- 画面 ----------
  function refreshUI() {
    const root = st.root;
    if (!root) return;
    root.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === st.tool));
    root.querySelectorAll("[data-color]").forEach((b) => b.classList.toggle("sel", b.dataset.color === st.color));
    const rec = root.querySelector("#pRecent");
    if (rec) rec.innerHTML = st.recent.map((c) => `<button class="sw ${c === st.color ? "sel" : ""}" data-color="${c}" style="background:${c}" title="${c}"></button>`).join("");
    if (rec) rec.querySelectorAll("[data-color]").forEach((b) => (b.onclick = () => setColor(b.dataset.color)));
    const un = root.querySelector('[data-pact="undo"]'), re = root.querySelector('[data-pact="redo"]');
    if (un) un.disabled = st.undo.length === 0;
    if (re) re.disabled = st.redo.length === 0;
  }

  function mount(root, opts) {
    ensureCanvas();
    unmount();
    st.root = root;
    st.opts = opts;
    st.active = true;
    st.view = root.querySelector("#paintCanvas");
    st.vctx = st.view.getContext("2d");

    st.view.onpointerdown = down;
    st.view.onpointermove = move;
    st.view.onpointerup = up;
    st.view.onpointercancel = up;

    root.querySelectorAll("[data-tool]").forEach((b) => (b.onclick = () => { st.tool = b.dataset.tool; refreshUI(); }));
    root.querySelectorAll("[data-color]").forEach((b) => (b.onclick = () => setColor(b.dataset.color)));
    root.querySelector("#pColor").value = st.color;
    root.querySelector("#pColor").oninput = (e) => setColor(e.target.value);
    root.querySelector("#pSize").value = String(st.size);
    root.querySelector("#pSize").onchange = (e) => (st.size = Number(e.target.value));

    root.querySelectorAll('input[name="ptarget"]').forEach((r) => {
      r.checked = r.value === st.target;
      r.onchange = () => (st.target = r.value);
    });
    const hide = root.querySelector("#pHide"), guide = root.querySelector("#pGuide");
    hide.checked = st.hideOuter;
    guide.checked = st.guide;
    hide.onchange = () => { st.hideOuter = hide.checked; draw(); };
    guide.onchange = () => { st.guide = guide.checked; draw(); };

    root.querySelectorAll('input[name="pvariant"]').forEach((r) => {
      r.checked = (r.value === "SLIM") === (st.model === "slim");
      r.onchange = () => { st.model = r.value === "SLIM" ? "slim" : "default"; schedulePreview(); };
    });

    const act = {
      undo, redo,
      new: () => { pushUndo(); st.ctx.clearRect(0, 0, N, N); changed(); },
      current: async () => { const u = await opts.loadCurrent(); if (u) loadImage(u); },
      open: async () => { const u = await opts.openPng(); if (u) loadImage(u); },
      save: () => opts.save(dataUri()),
      lib: () => opts.saveLib(dataUri(), variant()),
      apply: () => opts.apply(dataUri(), variant()),
    };
    root.querySelectorAll("[data-pact]").forEach((b) => (b.onclick = () => act[b.dataset.pact]()));

    if (opts.canPreview) {
      st.viewer = new skinview3d.SkinViewer({ canvas: root.querySelector("#paintPreview"), width: 220, height: 300 });
      st.viewer.autoRotate = true;
      st.viewer.autoRotateSpeed = 0.6;
      st.viewer.animation = new skinview3d.WalkingAnimation();
    }

    refreshUI();
    draw();
    schedulePreview();

    // 初回だけ、今のスキンを下絵にする
    if (st.fresh && opts.autoLoad) {
      st.fresh = false;
      opts.loadCurrent().then((u) => u && loadImage(u));
    }
  }

  function unmount() {
    st.active = false;
    clearTimeout(st.timer);
    if (st.viewer) { st.viewer.dispose(); st.viewer = null; }
    if (st.view) { st.view.onpointerdown = st.view.onpointermove = st.view.onpointerup = st.view.onpointercancel = null; }
    st.view = st.vctx = st.root = null;
  }

  document.addEventListener("keydown", (e) => {
    if (!st.active || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
  });

  return { mount, unmount, loadImage, _test: { line, floodFill, isOuter, INNER, OUTER } };
})();

if (typeof module !== "undefined") module.exports = Paint;
