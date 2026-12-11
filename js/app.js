import { COURSE_TITLE, COURSE_SUBTITLE, DIMENSIONS, SCALE_LABELS, STUDENTS, TEACHERS } from "./config.js";
import { createStore } from "./store.js";
import { pkey, pad, roleLabel, raterIdOf, isSelf, expectedPresenters, nextUnfilled, esc } from "./logic.js";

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
  pending: new Set(),  // 送出中的報告者編號
  current: null,
  sel: [],
  view: "identity",    // identity | score | done
  flash: null,
};

const studentByNum = new Map(STUDENTS.map((s) => [s.num, s]));
const isFilled = (num) => Boolean(state.scores[pkey(num)]);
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
  } catch (e) {
    $("#screen-loading").innerHTML = `<div class="card center"><h2>無法連線</h2><p class="muted">請檢查網路後重新整理。</p></div>`;
    return;
  }
  if (state.store.mode === "demo") $("#demo-banner").hidden = false;

  bindIdentity();
  bindScore();

  state.store.watchSettings(({ open }) => { state.open = open; route(); });

  const saved = loadSavedRater();
  if (saved) await enterAs(saved, { silent: true });
  state.ready = true;
  route();

  window.addEventListener("beforeunload", (e) => {
    if (state.pending.size) { e.preventDefault(); e.returnValue = ""; }
  });
}

function route() {
  if (!state.ready) return;
  renderWho();
  if (!state.open) return show("closed");
  if (!state.rater) return show("identity");
  if (state.view === "done") { renderDone(); return show("done"); }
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
  try { return JSON.parse(localStorage.getItem(LS_RATER)); } catch { return null; }
}

function bindIdentity() {
  let role = null;
  for (const btn of document.querySelectorAll(".role-btn")) {
    btn.addEventListener("click", () => {
      role = btn.dataset.role;
      document.querySelectorAll(".role-btn").forEach((b) => b.classList.toggle("active", b === btn));
      const list = role === "teacher" ? TEACHERS : STUDENTS;
      $("#name-select").innerHTML =
        `<option value="">— 請點選你的名字 —</option>` +
        list.map((p) => `<option value="${p.num}">${pad(p.num)}　${esc(p.name)}</option>`).join("") +
        `<option value="__custom">✏️ 名單上沒有我（自行輸入）</option>`;
      $("#custom-wrap").hidden = true;
      $("#name-step").hidden = false;
      $("#name-step").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  $("#name-select").addEventListener("change", (e) => {
    const v = e.target.value;
    if (!v) return;
    if (v === "__custom") {
      $("#custom-wrap").hidden = false;
      $("#custom-name").focus();
      return;
    }
    const list = role === "teacher" ? TEACHERS : STUDENTS;
    const p = list.find((x) => x.num === Number(v));
    enterAs({ role, num: p.num, name: p.name, custom: false });
  });

  const goCustom = () => {
    const name = $("#custom-name").value.trim();
    if (!name) { toast("請輸入姓名", "warn"); return; }
    const list = role === "teacher" ? TEACHERS : STUDENTS;
    const match = list.find((x) => x.name === name); // 打的名字其實在名單上
    enterAs(match ? { role, num: match.num, name: match.name, custom: false } : { role, num: null, name, custom: true });
  };
  $("#custom-go").addEventListener("click", goCustom);
  $("#custom-name").addEventListener("keydown", (e) => { if (e.key === "Enter") goCustom(); });
}

async function enterAs(rater, { silent = false } = {}) {
  state.rater = rater;
  state.raterId = raterIdOf(rater);
  localStorage.setItem(LS_RATER, JSON.stringify(rater));
  show("loading");
  try {
    state.scores = await state.store.loadMyScores(state.raterId);
  } catch (e) {
    console.error(e);
    state.scores = {};
    toast("無法讀取先前的評分紀錄，請檢查網路", "error");
  }
  // 從第 1 位開始找第一個未評分的人
  const first = nextUnfilled(STUDENTS, STUDENTS[STUDENTS.length - 1].num, isFilled, rater);
  if (first == null) {
    state.view = "done";
  } else {
    state.view = "score";
    setCurrent(first);
  }
  if (!silent) toast(`已記住你：${rater.name}（${roleLabel(rater.role)}）`, "ok");
  route();
}

function changeIdentity() {
  if (state.pending.size) { toast("還有評分正在送出，請稍候再更換", "warn"); return; }
  if (!confirm("要更換評分者身份嗎？")) return;
  localStorage.removeItem(LS_RATER);
  Object.assign(state, { rater: null, raterId: null, scores: {}, current: null, view: "identity" });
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
  state.sel = saved ? [...saved.d] : Array(N_DIMS).fill(null);
}

function goTo(num, { scroll = true } = {}) {
  setCurrent(num);
  state.view = "score";
  route();
  if (scroll) $("#presenter-select").scrollIntoView({ behavior: "smooth", block: "start" });
}

function bindScore() {
  $("#presenter-select").addEventListener("change", (e) => goTo(Number(e.target.value), { scroll: false }));
  $("#btn-submit").addEventListener("click", submit);
  $("#btn-summary").addEventListener("click", () => { state.view = "done"; route(); window.scrollTo({ top: 0, behavior: "smooth" }); });
  $("#btn-back").addEventListener("click", () => {
    const first = nextUnfilled(STUDENTS, STUDENTS[STUDENTS.length - 1].num, isFilled, state.rater);
    goTo(first ?? state.current ?? expectedPresenters(state.rater, STUDENTS)[0].num);
  });

  $("#chips").addEventListener("click", (e) => {
    const btn = e.target.closest(".chip");
    if (!btn || btn.disabled) return;
    goTo(Number(btn.dataset.num));
  });

  $("#dims").addEventListener("click", (e) => {
    const btn = e.target.closest(".score-btn");
    if (!btn) return;
    state.sel[Number(btn.dataset.dim)] = Number(btn.dataset.val);
    renderDims();
    renderSubmit();
  });
}

function renderScore() {
  const expected = expectedPresenters(state.rater, STUDENTS);
  const done = expected.filter((s) => isFilled(s.num)).length;
  $("#progress-text").textContent = `${done} / ${expected.length}`;
  $("#progress-bar").style.width = `${(done / expected.length) * 100}%`;
  $("#legend-self").hidden = state.rater.role !== "student" || state.rater.custom;

  $("#chips").innerHTML = STUDENTS.map((s) => {
    const self = isSelf(state.rater, s.num);
    const cls = [
      "chip",
      self ? "self" : isFilled(s.num) ? "done" : "todo",
      s.num === state.current ? "current" : "",
      state.pending.has(s.num) ? "pending" : "",
      state.flash === s.num ? "flash" : "",
    ].join(" ");
    const title = `${pad(s.num)} ${s.name}${self ? "（本人）" : isFilled(s.num) ? "（已評分）" : "（未評分）"}`;
    return `<button class="${cls}" data-num="${s.num}" ${self ? "disabled" : ""} title="${esc(title)}" aria-label="${esc(title)}">${s.num}</button>`;
  }).join("");
  state.flash = null;

  $("#presenter-select").innerHTML = STUDENTS.map((s) => {
    const self = isSelf(state.rater, s.num);
    const mark = self ? "🚫" : isFilled(s.num) ? "✅" : "⚪";
    return `<option value="${s.num}" ${self ? "disabled" : ""} ${s.num === state.current ? "selected" : ""}>${mark} ${pad(s.num)}　${esc(s.name)}${self ? "（本人）" : ""}</option>`;
  }).join("");

  const p = studentByNum.get(state.current);
  const filled = isFilled(state.current);
  $("#presenter-card").innerHTML = `
    <div class="pc-num">第 ${pad(p.num)} 號報告者</div>
    <div class="pc-name">${esc(p.name)}</div>
    ${filled
      ? `<div class="badge badge-done">✅ 你已評過此人，修改後會覆蓋原分數</div>`
      : `<div class="badge badge-todo">尚未評分</div>`}`;

  renderDims();
  renderSubmit();
}

function renderDims() {
  $("#dims").innerHTML = DIMENSIONS.map((d, i) => `
    <div class="dim">
      <div class="dim-head"><b>${i + 1}. ${esc(d.name)}</b><span class="muted">${esc(d.desc)}</span></div>
      <div class="score-row">
        ${[1, 2, 3, 4, 5].map((v) => `
          <button class="score-btn ${state.sel[i] === v ? "active" : ""}" data-dim="${i}" data-val="${v}" aria-pressed="${state.sel[i] === v}">
            <b>${v}</b><small>${SCALE_LABELS[v - 1]}</small>
          </button>`).join("")}
      </div>
    </div>`).join("");
  const complete = state.sel.every((v) => v != null);
  $("#total").textContent = complete ? state.sel.reduce((a, b) => a + b, 0) : "—";
}

function renderSubmit() {
  const btn = $("#btn-submit");
  const missing = state.sel.filter((v) => v == null).length;
  const name = `${pad(state.current)} ${studentByNum.get(state.current).name}`;
  btn.disabled = missing > 0;
  btn.textContent = missing > 0
    ? `還有 ${missing} 項未評分`
    : isFilled(state.current) ? `更新「${name}」的評分` : `送出「${name}」的評分`;
}

function submit() {
  const num = state.current;
  const dims = [...state.sel];
  if (dims.some((v) => v == null) || isSelf(state.rater, num)) return;
  if (state.pending.has(num)) { toast("這位的評分正在送出中，請稍候", "warn"); return; }

  const k = pkey(num);
  const prev = state.scores[k];
  if (prev && prev.d.join() === dims.join()) { toast("分數沒有變更", "warn"); return; }

  // 樂觀更新：先亮燈、先跳下一位，背景送出
  state.scores[k] = { d: dims, at: Date.now() };
  state.pending.add(num);
  state.flash = num;
  const total = dims.reduce((a, b) => a + b, 0);
  toast(`✅ 已${prev ? "更新" : "送出"}：<b>${esc(label(num))}</b>（${total} / ${MAX} 分）`, "ok", 3500);

  const slow = setTimeout(() => {
    if (state.pending.has(num)) toast(`⏳ ${esc(label(num))} 網路較慢，仍在同步中…`, "warn");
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
      const reason = e?.code === "permission-denied" ? "表單可能已截止" : "網路問題";
      toast(`❌ <b>${esc(label(num))}</b> 的評分沒有送出成功（${reason}），請再送一次`, "error", 6000);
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  } else {
    goTo(next);
  }
}

// ---------------------------------------------------------------
// 總覽
// ---------------------------------------------------------------
function renderDone() {
  const expected = expectedPresenters(state.rater, STUDENTS);
  const missing = expected.filter((s) => !isFilled(s.num));
  const pendingN = state.pending.size;

  $("#done-head").innerHTML = missing.length === 0
    ? `<div class="big-emoji">🎉</div><h2>你已完成全部 ${expected.length} 位報告者的評分</h2>
       <p class="muted">${pendingN ? `⏳ 還有 ${pendingN} 筆正在同步，請先不要關閉網頁` : "所有評分皆已成功送出，謝謝你！"}</p>`
    : `<div class="big-emoji">📝</div><h2>還有 ${missing.length} 位尚未評分</h2>
       <p class="muted">已完成 ${expected.length - missing.length} / ${expected.length}</p>`;

  $("#missing").innerHTML = missing.length
    ? `<div class="missing-box"><b>尚未評分（點擊前往）：</b><div class="missing-list">
        ${missing.map((s) => `<button class="btn btn-warn btn-sm" data-num="${s.num}">${esc(label(s.num))}</button>`).join("")}
       </div></div>`
    : "";
  $("#missing").querySelectorAll("button").forEach((b) => (b.onclick = () => goTo(Number(b.dataset.num))));

  $("#done-table").innerHTML = `
    <thead><tr><th>號</th><th>報告者</th>${DIMENSIONS.map((d) => `<th>${esc(d.name)}</th>`).join("")}<th>合計</th><th>狀態</th></tr></thead>
    <tbody>${STUDENTS.map((s) => {
      const self = isSelf(state.rater, s.num);
      const sc = state.scores[pkey(s.num)];
      const status = self ? "🚫 本人" : !sc ? "⚪ 未評" : state.pending.has(s.num) ? "⏳ 同步中" : "✅ 已送出";
      return `<tr class="${self ? "row-self" : sc ? "" : "row-missing"}" data-num="${s.num}">
        <td>${pad(s.num)}</td><td>${esc(s.name)}</td>
        ${DIMENSIONS.map((_, i) => `<td>${sc ? sc.d[i] : ""}</td>`).join("")}
        <td><b>${sc ? sc.d.reduce((a, b) => a + b, 0) : ""}</b></td><td class="nowrap">${status}</td></tr>`;
    }).join("")}</tbody>`;
  $("#done-table").querySelectorAll("tbody tr:not(.row-self)").forEach((tr) => (tr.onclick = () => goTo(Number(tr.dataset.num))));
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
