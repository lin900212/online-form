import { COURSE_TITLE, COURSE_SUBTITLE, DIMENSIONS, SCALE_LABELS, STUDENTS, TEACHERS } from "./config.js?v=20261212b";
import { createStore } from "./store.js?v=20261212b";
import { pkey, pad, roleLabel, raterIdOf, normName, isSelf, expectedPresenters, nextUnfilled, esc, toDate } from "./logic.js?v=20261212b";

const $ = (s) => document.querySelector(s);
const N_DIMS = DIMENSIONS.length;
const MAX = N_DIMS * 5;
const LS_RATER = "rater_v1";

const state = {
  store: null,
  open: true,
  ready: false,
  rater: null,
  raterId: null,
  scores: {},          // { p3: { d: [..] } }
  locked: false,       // 已確認最終分數（不可再修改）
  lockedAt: null,
  locking: false,
  pending: new Set(),  // 送出中的報告者編號
  current: null,
  sel: [],
  view: "identity",    // identity | score | done
  flash: null,
};

const studentByNum = new Map(STUDENTS.map((s) => [s.num, s]));
const validScore = (sc) => Boolean(sc && Array.isArray(sc.d) && sc.d.length === N_DIMS);
const isFilled = (num) => validScore(state.scores[pkey(num)]);
const label = (num) => `${pad(num)} 號 ${studentByNum.get(num)?.name ?? ""}`;

// ---------------------------------------------------------------
// 啟動
// ---------------------------------------------------------------
init();

async function init() {
  document.title = COURSE_TITLE;
  $("#title").textContent = COURSE_TITLE;
  $("#subtitle").textContent = COURSE_SUBTITLE;
  $("#total-max").textContent = MAX;

  try {
    state.store = await createStore();
    if (state.store.mode === "demo") $("#demo-banner").hidden = false;

    bindIdentity();
    bindScore();

    state.store.watchSettings(({ open }) => { state.open = open; route(); });

    const saved = loadSavedRater();
    if (saved) await enterAs(saved, { silent: true });
    state.ready = true;
    route();
  } catch (e) {
    console.error(e);
    $("#screen-loading").innerHTML = `<div class="card center"><h2>載入失敗</h2><p class="muted">請檢查網路後再試一次</p><button class="btn btn-primary" onclick="location.reload()">重新載入</button></div>`;
    show("loading");
    return;
  }

  const syncOnline = () => { $("#offline-banner").hidden = navigator.onLine; };
  syncOnline();
  window.addEventListener("online", syncOnline);
  window.addEventListener("offline", syncOnline);
  window.addEventListener("resize", () => requestAnimationFrame(fitDimHeads));
  window.addEventListener("pageshow", (e) => { if (e.persisted && !state.ready) location.reload(); });

  window.addEventListener("beforeunload", (e) => {
    if (state.pending.size) { e.preventDefault(); e.returnValue = ""; }
  });
}

function route() {
  if (!state.ready) return;
  renderWho();
  if (!state.open) return show("closed");
  if (!state.rater) return show("identity");
  if (state.locked || state.view === "done") { renderDone(); return show("done"); }
  renderScore();
  show("score");
}

function show(name) {
  for (const el of document.querySelectorAll(".screen")) el.hidden = el.id !== `screen-${name}`;
}

// ---------------------------------------------------------------
// 身份
// ---------------------------------------------------------------
function loadSavedRater() {
  try {
    const r = JSON.parse(localStorage.getItem(LS_RATER));
    if (!r) return null;
    if (!r.custom) {
      const list = r.role === "teacher" ? TEACHERS : STUDENTS;
      const hit = list.find((p) => p.num === r.num && p.name === r.name);
      if (!hit) { localStorage.removeItem(LS_RATER); return null; }
    }
    return r;
  } catch { return null; }
}

function bindIdentity() {
  let role = null;
  const trigger = $("#name-trigger");
  const triggerText = $("#name-trigger-text");
  const menu = $("#name-menu");
  const listEl = $("#name-list");

  const setMenuOpen = (open) => {
    menu.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
  };

  for (const btn of document.querySelectorAll(".role-btn")) {
    btn.addEventListener("click", () => {
      role = btn.dataset.role;
      document.querySelectorAll(".role-btn").forEach((b) => b.classList.toggle("active", b === btn));
      const list = role === "teacher" ? TEACHERS : STUDENTS;
      listEl.classList.toggle("single", list.length <= 6);
      listEl.innerHTML = list
        .map((p) => `<button class="picker-opt" type="button" role="option" data-num="${p.num}"><span class="num">${pad(p.num)}</span><span>${esc(p.name)}</span></button>`)
        .join("");
      listEl.scrollTop = 0;
      triggerText.textContent = "— 選擇姓名 —";
      setMenuOpen(false);
      $("#custom-wrap").hidden = true;
      $("#name-step").hidden = false;
    });
  }

  trigger.addEventListener("click", () => setMenuOpen(menu.hidden));

  listEl.addEventListener("click", (e) => {
    const opt = e.target.closest(".picker-opt");
    if (!opt) return;
    const list = role === "teacher" ? TEACHERS : STUDENTS;
    const p = list.find((x) => x.num === Number(opt.dataset.num));
    setMenuOpen(false);
    enterAs({ role, num: p.num, name: p.name, custom: false });
  });

  $("#name-custom-btn").addEventListener("click", () => {
    triggerText.textContent = "✏️ 自行輸入姓名（未出現於名單）";
    setMenuOpen(false);
    $("#custom-wrap").hidden = false;
    $("#custom-name").focus();
  });

  document.addEventListener("click", (e) => {
    if (!menu.hidden && !e.target.closest(".picker")) setMenuOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !menu.hidden) setMenuOpen(false);
  });

  const goCustom = () => {
    const name = $("#custom-name").value.trim();
    if (!name) { toast("請輸入姓名", "warn"); return; }
    const list = role === "teacher" ? TEACHERS : STUDENTS;
    const match = list.find((x) => normName(x.name) === normName(name)); // 打的名字其實在名單上
    enterAs(match ? { role, num: match.num, name: match.name, custom: false } : { role, num: null, name, custom: true });
  };
  $("#custom-go").addEventListener("click", goCustom);
  $("#custom-name").addEventListener("keydown", (e) => { if (e.key === "Enter") goCustom(); });
}

async function enterAs(rater, { silent = false } = {}) {
  state.rater = rater;
  state.raterId = raterIdOf(rater);
  state.locked = false;
  state.lockedAt = null;
  state.locking = false;
  localStorage.setItem(LS_RATER, JSON.stringify(rater));
  show("loading");
  try {
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 7000));
    const my = await Promise.race([state.store.loadMyState(state.raterId), timeout]);
    state.scores = my.scores;
    state.locked = my.locked;
    state.lockedAt = my.lockedAt;
  } catch (e) {
    console.error(e);
    state.scores = {};
    toast("讀取紀錄較慢，已先進入評分頁", "warn", 4000);
  }
  // 從第 1 位開始找第一個未評分的人
  const first = nextUnfilled(STUDENTS, STUDENTS[STUDENTS.length - 1].num, isFilled, rater);
  if (state.locked || first == null) {
    state.view = "done";
  } else {
    state.view = "score";
    setCurrent(first);
  }
  if (!silent) toast(`歡迎，${rater.name}`, "ok");
  route();
}

function changeIdentity() {
  if (state.pending.size || state.locking) { toast("送出中，請稍候", "warn"); return; }
  if (!confirm("確定更換身份？")) return;
  localStorage.removeItem(LS_RATER);
  Object.assign(state, { rater: null, raterId: null, scores: {}, locked: false, lockedAt: null, locking: false, current: null, view: "identity" });
  $("#name-step").hidden = true;
  document.querySelectorAll(".role-btn").forEach((b) => b.classList.remove("active"));
  route();
}

function renderWho() {
  const el = $("#who");
  if (!state.rater) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<span>👤 <b>${esc(state.rater.name)}</b>（${roleLabel(state.rater.role)}）</span><button class="link-btn" id="btn-change">更換</button>`;
  $("#btn-change").onclick = changeIdentity;
}

// ---------------------------------------------------------------
// 評分
// ---------------------------------------------------------------
function setCurrent(num) {
  state.current = num;
  const saved = state.scores[pkey(num)];
  state.sel = validScore(saved) ? [...saved.d] : Array(N_DIMS).fill(null);
}

function goTo(num) {
  if (state.locked) return;
  setCurrent(num);
  state.view = "score";
  closeSheet();
  route();
  $("#dims").scrollTop = 0;
}

const isDesktop = () => window.matchMedia("(min-width: 900px)").matches;

/** 依報告順序（略過本人）找上一位 / 下一位 */
function neighbor(step) {
  const list = expectedPresenters(state.rater, STUDENTS);
  const i = list.findIndex((s) => s.num === state.current);
  return list[i + step]?.num ?? null;
}

function openSheet() {
  renderSheet();
  $("#sheet").hidden = false;
  const cur = $("#sheet-list .current");
  if (cur) scrollWithin($("#sheet-list"), cur, "y");
}
function closeSheet() { $("#sheet").hidden = true; }

function bindScore() {
  $("#btn-submit").addEventListener("click", submit);
  $("#btn-lock").addEventListener("click", confirmLock);
  document.querySelectorAll(".btn-summary").forEach((b) =>
    b.addEventListener("click", () => { state.view = "done"; route(); }));
  $("#btn-back").addEventListener("click", () => {
    if (state.locked) return;
    const first = nextUnfilled(STUDENTS, STUDENTS[STUDENTS.length - 1].num, isFilled, state.rater);
    goTo(first ?? state.current ?? expectedPresenters(state.rater, STUDENTS)[0].num);
  });
  $("#btn-prev").addEventListener("click", () => { const n = neighbor(-1); if (n != null) goTo(n); });
  $("#btn-next").addEventListener("click", () => { const n = neighbor(1); if (n != null) goTo(n); });
  $("#presenter-card").addEventListener("click", () => { if (!isDesktop()) openSheet(); });
  $("#btn-sheet").addEventListener("click", openSheet);
  $("#sheet").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeSheet(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

  const pick = (e) => {
    const btn = e.target.closest("[data-num]");
    if (!btn || btn.disabled) return;
    goTo(Number(btn.dataset.num));
  };
  $("#chip-strip").addEventListener("click", pick);
  $("#plist").addEventListener("click", pick);
  $("#sheet-list").addEventListener("click", pick);

  $("#dims").addEventListener("click", (e) => {
    const btn = e.target.closest(".score-btn");
    if (!btn) return;
    state.sel[Number(btn.dataset.dim)] = Number(btn.dataset.val);
    renderDims();
    renderSubmit();
  });
}

function statusOf(num) {
  if (isSelf(state.rater, num)) return "self";
  return isFilled(num) ? "done" : "todo";
}

function itemClass(base, num) {
  return [base, statusOf(num),
    num === state.current ? "current" : "",
    state.pending.has(num) ? "pending" : "",
    state.flash === num ? "flash" : ""].join(" ");
}

function itemTitle(s) {
  const st = statusOf(s.num);
  return `${pad(s.num)} ${s.name}${st === "self" ? "（本人）" : st === "done" ? "（已評分）" : "（未評分）"}`;
}

/** 清單型（電腦側欄、手機抽屜共用） */
function plistHTML() {
  return STUDENTS.map((s) => {
    const st = statusOf(s.num);
    const label = st === "self" ? "本人" : state.pending.has(s.num) ? "同步中" : st === "done" ? "已評" : "未評";
    return `<button class="${itemClass("pitem", s.num)}" data-num="${s.num}" ${st === "self" ? "disabled" : ""} aria-label="${esc(itemTitle(s))}">
      <i class="pdot">${st === "done" ? "✓" : s.num}</i>
      <span class="pname"><span class="muted">${pad(s.num)}</span> ${esc(s.name)}</span>
      <span class="pstat">${label}</span>
    </button>`;
  }).join("");
}

function renderSheet() {
  $("#sheet-list").innerHTML = plistHTML();
}

/** 在容器內捲動，讓目標置中（不捲動整頁） */
function scrollWithin(container, el, axis) {
  if (axis === "x") container.scrollLeft = el.offsetLeft - container.clientWidth / 2 + el.offsetWidth / 2;
  else container.scrollTop = el.offsetTop - container.clientHeight / 2 + el.offsetHeight / 2;
}

function renderScore() {
  const expected = expectedPresenters(state.rater, STUDENTS);
  const done = expected.filter((s) => isFilled(s.num)).length;
  document.querySelectorAll(".progress-text").forEach((el) => (el.textContent = `${done} / ${expected.length}`));
  document.querySelectorAll(".progress-bar").forEach((el) => (el.style.width = `${(done / expected.length) * 100}%`));
  const showSelf = state.rater.role === "student" && !state.rater.custom;
  document.querySelectorAll(".legend-self").forEach((el) => (el.hidden = !showSelf));

  // 手機燈號列
  $("#chip-strip").innerHTML = STUDENTS.map((s) => {
    const self = statusOf(s.num) === "self";
    return `<button class="${itemClass("chip", s.num)}" data-num="${s.num}" ${self ? "disabled" : ""} aria-label="${esc(itemTitle(s))}">${s.num}</button>`;
  }).join("");
  // 電腦側欄
  $("#plist").innerHTML = plistHTML();
  if (!$("#sheet").hidden) renderSheet();
  state.flash = null;

  requestAnimationFrame(() => {
    const chip = $("#chip-strip .current");
    if (chip) scrollWithin($("#chip-strip"), chip, "x");
    const item = $("#plist .current");
    if (item) scrollWithin($("#plist"), item, "y");
  });

  const p = studentByNum.get(state.current);
  const filled = isFilled(state.current);
  $("#presenter-card").innerHTML = `
    <span class="pc-num">${pad(p.num)} 號</span>
    <span class="pc-name"><span class="pc-n">${pad(p.num)}</span>${esc(p.name)}<span class="pc-caret">▾</span></span>
    ${filled
      ? `<span class="badge badge-done">✅ 已評，可修改</span>`
      : `<span class="badge badge-todo">未評</span>`}`;
  $("#btn-prev").disabled = neighbor(-1) == null;
  $("#btn-next").disabled = neighbor(1) == null;

  renderDims();
  renderSubmit();
}

function renderDims() {
  $("#dims").innerHTML = DIMENSIONS.map((d, i) => `
    <div class="dim ${state.sel[i] != null ? "dim-done" : ""}">
      <div class="dim-head"><b>${i + 1}. ${esc(d.name)}</b><span class="muted">${esc(d.desc)}</span></div>
      <div class="score-row">
        ${[1, 2, 3, 4, 5].map((v) => `
          <button class="score-btn ${state.sel[i] === v ? "active" : ""}" data-dim="${i}" data-val="${v}" aria-pressed="${state.sel[i] === v}" aria-label="${esc(d.name)} ${v} 分 ${SCALE_LABELS[v - 1]}">
            <b>${v}</b><small>${SCALE_LABELS[v - 1]}</small>
          </button>`).join("")}
      </div>
    </div>`).join("");
  const complete = state.sel.every((v) => v != null);
  $("#total").textContent = complete ? state.sel.reduce((a, b) => a + b, 0) : "—";
  requestAnimationFrame(fitDimHeads);
}

/** 手機上題項＋說明維持單行不換行，若文字過長優先縮小字體 */
function fitDimHeads() {
  if (isDesktop()) return;
  for (const el of document.querySelectorAll("#dims .dim-head")) {
    el.style.fontSize = "";
    if (!el.clientWidth) continue;
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && size > 9) {
      size -= 0.5;
      el.style.fontSize = `${size}px`;
    }
  }
}

function renderSubmit() {
  const btn = $("#btn-submit");
  const missing = state.sel.filter((v) => v == null).length;
  const name = `${pad(state.current)} ${studentByNum.get(state.current).name}`;
  btn.disabled = missing > 0;
  btn.textContent = missing > 0
    ? `尚有 ${missing} 項未選`
    : isFilled(state.current) ? `更新　${name}` : `送出　${name}`;
}

function submit() {
  if (state.locked) { toast("已確認最終分數，無法再修改", "warn"); return; }
  const num = state.current;
  const dims = [...state.sel];
  if (dims.some((v) => v == null) || isSelf(state.rater, num)) return;
  if (!navigator.onLine) { toast("❌ 目前無網路，請連網後再送出", "error", 4000); return; }
  if (state.pending.has(num)) { toast("送出中，請稍候", "warn"); return; }

  const k = pkey(num);
  const prev = state.scores[k];
  if (prev && prev.d.join() === dims.join()) { toast("分數未變更", "warn"); return; }

  // 樂觀更新：先亮燈、先跳下一位，背景送出
  state.scores[k] = { d: dims, at: Date.now() };
  state.pending.add(num);
  state.flash = num;
  const total = dims.reduce((a, b) => a + b, 0);
  toast(`✅ 已${prev ? "更新" : "送出"}　<b>${esc(label(num))}</b>（${total} 分）`, "ok", 3500);

  const slow = setTimeout(() => {
    if (state.pending.has(num)) toast(`⏳ ${esc(label(num))} 同步中…`, "warn");
  }, 8000);

  state.store.saveScore(state.raterId, state.rater, num, dims)
    .then(() => {
      state.pending.delete(num);
      route();
    })
    .catch((e) => {
      console.error(e);
      state.pending.delete(num);
      if (prev) state.scores[k] = prev; else delete state.scores[k];
      const reason = e?.code === "permission-denied" ? "（已截止）" : "";
      toast(`❌ <b>${esc(label(num))}</b> 送出失敗${reason}，請重送`, "error", 6000);
      setCurrent(num);
      state.sel = dims;
      state.view = "score";
      route();
    })
    .finally(() => clearTimeout(slow));

  const next = nextUnfilled(STUDENTS, num, isFilled, state.rater);
  if (next == null) {
    state.view = "done";
    route();
  } else {
    goTo(next);
  }
}

// ---------------------------------------------------------------
// 總覽與最終確認鎖定
// ---------------------------------------------------------------
async function confirmLock() {
  if (state.locked || state.locking) return;
  if (!navigator.onLine) { toast("❌ 目前無網路，請連網後再確認", "error", 4000); return; }
  if (state.pending.size) { toast("⏳ 尚有評分同步中，請稍候再確認", "warn"); return; }
  const missing = expectedPresenters(state.rater, STUDENTS).filter((s) => !isFilled(s.num));
  if (missing.length) { toast(`尚有 ${missing.length} 位未評`, "warn"); return; }
  if (!confirm("確定送出最終分數？\n確認後將鎖定，無法再修改。")) return;

  state.locking = true;
  renderDone();
  try {
    await state.store.lockRater(state.raterId, state.rater);
    state.locked = true;
    state.lockedAt = Date.now();
    toast("🔒 已確認最終分數，謝謝參與！", "ok", 4000);
  } catch (e) {
    console.error(e);
    const reason = e?.code === "permission-denied" ? "（表單已截止或已鎖定）" : "";
    toast(`❌ 確認失敗${reason}，請再試一次`, "error", 5000);
  } finally {
    state.locking = false;
    route();
  }
}

function renderDone() {
  const expected = expectedPresenters(state.rater, STUDENTS);
  const missing = expected.filter((s) => !isFilled(s.num));
  const pendingN = state.pending.size;
  const locked = state.locked;

  if (locked) {
    const at = toDate(state.lockedAt);
    const timeStr = at ? `・${at.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" })}` : "";
    $("#done-head").innerHTML = `<div class="big-emoji">🔒</div><h2>已確認最終分數</h2>
      <p class="muted">分數已鎖定，無法再修改${timeStr}</p>`;
  } else if (missing.length === 0) {
    $("#done-head").innerHTML = `<div class="big-emoji">📋</div><h2>已填完 ${expected.length} 位，請核對分數</h2>
      <p class="muted">${pendingN ? `⏳ ${pendingN} 筆同步中，請稍候` : "核對無誤後請按下方按鈕確認，送出後無法修改"}</p>`;
  } else {
    $("#done-head").innerHTML = `<div class="big-emoji">📝</div><h2>尚有 ${missing.length} 位未評</h2>
      <p class="muted">已完成 ${expected.length - missing.length} / ${expected.length}・全部評完才可確認最終分數</p>`;
  }

  const lockBtn = $("#btn-lock");
  lockBtn.hidden = locked || missing.length > 0;
  lockBtn.disabled = pendingN > 0 || state.locking;
  lockBtn.textContent = state.locking
    ? "鎖定中…"
    : pendingN > 0
      ? `⏳ ${pendingN} 筆同步中，請稍候`
      : "🔒 確認最終分數（送出後無法修改）";

  const backBtn = $("#btn-back");
  backBtn.hidden = locked;
  backBtn.textContent = missing.length === 0 ? "← 返回修改" : "← 返回評分";

  $("#missing").innerHTML = !locked && missing.length
    ? `<div class="missing-box"><b>未評（點擊前往）</b><div class="missing-list">
        ${missing.map((s) => `<button class="btn btn-warn btn-sm" data-num="${s.num}">${esc(label(s.num))}</button>`).join("")}
       </div></div>`
    : "";
  $("#missing").querySelectorAll("button").forEach((b) => (b.onclick = () => goTo(Number(b.dataset.num))));

  $("#done-table").innerHTML = `
    <thead><tr><th>號</th><th>報告者</th>${DIMENSIONS.map((d) => `<th>${esc(d.name)}</th>`).join("")}<th>合計</th><th>狀態</th></tr></thead>
    <tbody>${STUDENTS.map((s) => {
      const self = isSelf(state.rater, s.num);
      const sc = state.scores[pkey(s.num)];
      const ok = validScore(sc);
      const status = self ? "本人" : !ok ? "⚪" : state.pending.has(s.num) ? "⏳" : locked ? "🔒" : "✅";
      const cls = self ? "row-self" : locked ? "row-locked" : ok ? "" : "row-missing";
      return `<tr class="${cls}" data-num="${s.num}">
        <td>${pad(s.num)}</td><td>${esc(s.name)}</td>
        ${DIMENSIONS.map((_, i) => `<td>${ok ? sc.d[i] : ""}</td>`).join("")}
        <td><b>${ok ? sc.d.reduce((a, b) => a + b, 0) : ""}</b></td><td class="nowrap">${status}</td></tr>`;
    }).join("")}</tbody>`;
  if (!locked) {
    $("#done-table").querySelectorAll("tbody tr:not(.row-self)").forEach((tr) => (tr.onclick = () => goTo(Number(tr.dataset.num))));
  }
}

// ---------------------------------------------------------------
// 提示
// ---------------------------------------------------------------
let toastTimer;
function toast(html, type = "ok", ms = 2500) {
  const el = $("#toast");
  el.className = `toast show ${type}`;
  el.innerHTML = html;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}
