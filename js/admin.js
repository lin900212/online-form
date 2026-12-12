import { COURSE_TITLE, DIMENSIONS, STUDENTS, TEACHERS, WEIGHTS } from "./config.js?v=20261212a";
import { createStore } from "./store.js?v=20261212a";
import { pkey, pad, roleLabel, isSelf, computeResults, completionRows, toPercent, fmt, esc, toDate } from "./logic.js?v=20261212a";
import { unlockAudio, playDrumroll, playPlaceReveal, playChampionFanfare, stopAll, setMuted, isMuted } from "./sound.js?v=20261212a";

const $ = (s) => document.querySelector(s);
const N_DIMS = DIMENSIONS.length;
const MEDAL = { 1: "🥇", 2: "🥈", 3: "🥉" };
const desktopMQ = window.matchMedia("(min-width: 900px)");
const isDesktop = () => desktopMQ.matches;

/** 控制項：電腦放左側欄，手機放「設定」分頁 */
function placeControls() {
  $(isDesktop() ? "#slot-desktop" : "#slot-mobile").appendChild($("#controls"));
}

function setTab(tab) {
  if (tab !== "podium" && state.podiumState === "revealing") {
    clearPodiumTimers();
    state.podiumState = "idle";
  }
  state.tab = tab;
  document.body.dataset.tab = tab;
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x.dataset.tab === tab));
  document.querySelectorAll(".tab-panel").forEach((p) => (p.hidden = p.id !== `tab-${tab}`));
  $(".admin-main").scrollTop = 0;
  renderAll();
}

const state = {
  store: null,
  raters: [],
  open: true,
  tab: "progress",
  filter: "all",
  detailNum: null,
  mobileOpen: null,
  charts: {},
  unsub: null,
  unsubSettings: null,
  podiumState: "idle", // idle | revealing | revealed
  podiumTimers: [],
};

init();

async function init() {
  $("#title").textContent = `${COURSE_TITLE}｜後台`;
  try {
    state.store = await createStore({ auth: true });
  } catch (e) {
    console.error(e);
    $("#screen-loading").innerHTML = `<div class="card center"><h2>載入失敗</h2><p class="muted">請檢查網路後再試一次</p><button class="btn btn-primary" onclick="location.reload()">重新載入</button></div>`;
    return;
  }
  if (state.store.mode === "demo") $("#demo-banner").hidden = false;
  bind();
  placeControls();
  desktopMQ.addEventListener("change", () => {
    placeControls();
    if (isDesktop() && state.tab === "settings") setTab("progress");
    renderAll();
  });

  // 保底：若手機瀏覽器驗證狀態遲遲未回傳，自動顯示登入頁避免無限卡在載入中
  let authResolved = false;
  const authFallback = setTimeout(() => {
    if (!authResolved) show("login");
  }, 6000);

  state.store.onAuth((user) => {
    authResolved = true;
    clearTimeout(authFallback);
    state.unsub?.(); state.unsub = null;
    state.unsubSettings?.(); state.unsubSettings = null;
    renderAccount(user);
    if (!user) return show("login");
    if (!user.isAdmin) { $("#denied-email").textContent = user.email; return show("denied"); }
    show("dash");
    state.unsubSettings = state.store.watchSettings(({ open }) => { state.open = open; renderOpen(); renderAll(); });
    state.unsub = state.store.watchAllRaters(
      (raters) => { state.raters = raters; renderAll(); },
      (e) => toast(`讀取失敗：${e.message}`, "error", 6000)
    );
  });
}

function show(name) {
  for (const el of document.querySelectorAll(".screen")) el.hidden = el.id !== `screen-${name}`;
}

function renderAccount(user) {
  const el = $("#account");
  if (!user || state.store.mode === "demo") { el.hidden = !user; el.innerHTML = user ? `<span>${esc(user.email)}</span>` : ""; return; }
  el.hidden = false;
  el.innerHTML = `<span>${esc(user.email)}</span><button class="link-btn" id="btn-logout">登出</button>`;
  $("#btn-logout").onclick = () => state.store.signOut();
}

// ---------------------------------------------------------------
// 事件
// ---------------------------------------------------------------
function bind() {
  $("#btn-login").onclick = async () => {
    const btn = $("#btn-login");
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = "開啟登入視窗…";
    try {
      await state.store.signIn();
    } catch (e) {
      if (e?.code === "auth/popup-blocked") toast("請允許彈出視窗後再試一次", "warn", 4500);
      else if (e?.code !== "auth/popup-closed-by-user" && e?.code !== "auth/cancelled-popup-request") {
        toast(`登入失敗：${e?.message || e}`, "error", 5000);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "Google 登入";
    }
  };
  $("#btn-logout2").onclick = async () => {
    try { await state.store.signOut(); } catch (e) { console.error(e); }
    show("login");
  };

  $("#btn-open").onclick = async () => {
    const next = !state.open;
    if (!next && !confirm("關閉表單？關閉後無法送出，排名即定案")) return;
    try { await state.store.setOpen(next); toast(next ? "已開放" : "已關閉，排名定案", "ok"); }
    catch (e) { toast(`設定失敗：${e.message}`, "error"); }
  };


  document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => setTab(t.dataset.tab)));
  document.body.dataset.tab = state.tab;

  $("#filter").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    state.filter = b.dataset.f;
    $("#filter").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    renderProgress();
  };

  $("#btn-copy-missing").onclick = copyMissing;
  $("#btn-export-raw").onclick = exportRaw;
  $("#btn-export-rank").onclick = exportRank;
  $("#btn-fullscreen").onclick = toggleFullscreen;
  document.addEventListener("fullscreenchange", syncStageTools);
  document.addEventListener("keydown", (e) => {
    if ((e.code === "Space" || e.code === "Enter") && document.fullscreenElement === $("#podium-stage") && state.podiumState === "idle") {
      e.preventDefault();
      revealPodium();
    }
  });

  $("#btn-delete-all").onclick = async () => {
    const ans = prompt("將刪除全部評分且無法復原\n輸入「刪除」確認");
    if (ans !== "刪除") return;
    try { await state.store.deleteAll(); toast("已清除", "ok"); }
    catch (e) { toast(`清除失敗：${e.message}`, "error"); }
  };
}

function renderAll() {
  renderStats();
  if (state.tab === "progress") renderProgress();
  if (state.tab === "ranking") renderRanking();
  if (state.tab === "podium" && state.podiumState !== "revealing") renderPodium(state.podiumState === "revealed");
}

function renderOpen() {
  const b = $("#btn-open");
  b.classList.toggle("on", state.open);
  b.setAttribute("aria-checked", state.open);
  $("#open-text").textContent = state.open ? "表單開放中" : "表單已關閉";
  $("#open-sub").textContent = state.open ? "可送出評分" : "排名已定案";
}

// ---------------------------------------------------------------
// 統計
// ---------------------------------------------------------------
function renderStats() {
  const rows = completionRows(state.raters, STUDENTS, TEACHERS);
  const group = (role) => rows.filter((r) => r.role === role);
  const complete = (list) => list.filter((r) => r.done >= r.expected).length;
  const lockedN = (list) => list.filter((r) => r.locked).length;
  const started = (list) => list.filter((r) => r.done > 0).length;
  const sumDone = rows.reduce((a, r) => a + r.done, 0);
  const sumExp = rows.reduce((a, r) => a + r.expected, 0);
  const totalScores = state.raters.reduce((a, r) => a + Object.keys(r.scores || {}).length, 0);
  const t = group("teacher"), s = group("student");
  const customN = rows.filter((r) => r.custom).length;

  $("#stats").innerHTML = [
    card("整體完成率", `${sumExp ? Math.round((sumDone / sumExp) * 100) : 0}%`, `${sumDone} / ${sumExp} 筆`),
    card("老師完成", `${complete(t)} / ${t.length}`, `已鎖定 ${lockedN(t)} 位`),
    card("學生完成", `${complete(s)} / ${s.length}`, `已鎖定 ${lockedN(s)}・未開始 ${s.length - started(s)}`),
    card("評分筆數", `${totalScores}`, customN ? `名單外 ${customN} 人` : "&nbsp;"),
  ].join("");

  function card(title, big, sub) {
    return `<div class="stat card"><div class="muted small">${title}</div><div class="stat-big">${big}</div><div class="muted small">${sub}</div></div>`;
  }
}

// ---------------------------------------------------------------
// 填寫狀況矩陣
// ---------------------------------------------------------------
function renderProgress() {
  let rows = completionRows(state.raters, STUDENTS, TEACHERS);
  if (state.filter === "incomplete") rows = rows.filter((r) => r.done < r.expected || !r.locked);

  const sortFn = (a, b) => Number(a.locked) - Number(b.locked) || (a.done >= a.expected) - (b.done >= b.expected) || a.done - b.done || (a.num ?? Infinity) - (b.num ?? Infinity);
  const groups = [
    ["👩‍🏫 老師", rows.filter((r) => r.role === "teacher").sort(sortFn)],
    ["🎓 學生", rows.filter((r) => r.role === "student").sort(sortFn)],
  ];
  const cols = STUDENTS.length + 3;
  renderMobileList(groups);

  $("#matrix").innerHTML = `
    <thead><tr>
      <th class="sticky">評分者</th><th>完成</th><th>最後送出</th>
      ${STUDENTS.map((s) => `<th title="${esc(s.name)}">${s.num}<div class="th-name">${esc(s.name)}</div></th>`).join("")}
    </tr></thead>
    <tbody>${groups.map(([title, list]) => !list.length ? "" : `
      <tr class="group-row"><td class="sticky" colspan="${cols}">${title}（${list.length}）</td></tr>
      ${list.map((r) => {
        const full = r.done >= r.expected;
        const pct = r.expected ? (r.done / r.expected) * 100 : 0;
        const at = toDate(r.doc?.updatedAt);
        return `<tr class="${full ? "" : r.done ? "row-partial" : "row-none"}">
          <td class="sticky name-cell">${r.custom ? "" : `<span class="muted">${pad(r.num)}</span> `}${esc(r.name)}${r.custom ? ` <span class="tag">名單外</span>` : ""}</td>
          <td class="nowrap"><div class="mini-bar"><div style="width:${pct}%" class="${full ? "full" : ""}"></div></div>${r.done}/${r.expected}${r.locked ? " 🔒" : ""}</td>
          <td class="nowrap muted small">${at ? at.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" }) : "—"}</td>
          ${STUDENTS.map((s) => isSelf(r, s.num) ? `<td class="c self">—</td>` : r.filled.has(s.num) ? `<td class="c ok">✓</td>` : `<td class="c miss"></td>`).join("")}
        </tr>`;
      }).join("")}`).join("")}
    </tbody>`;
}

function missingText(r, { compact = false } = {}) {
  if (r.locked) return "🔒 已確認鎖定";
  if (r.done >= r.expected) return "✅ 已填完（未鎖定）";
  if (r.done === 0) return "尚未開始";
  const miss = STUDENTS.filter((s) => !isSelf(r, s.num) && !r.filled.has(s.num)).map((s) => s.num);
  if (compact && miss.length > 8) return `缺 ${miss.length} 位（${miss.slice(0, 8).join("、")}…）`;
  return `缺 ${miss.join("、")} 號`;
}

function renderMobileList(groups) {
  $("#mlist").innerHTML = groups.map(([title, list]) => !list.length ? "" : `
    <div class="m-group">${title}（${list.length}）</div>
    ${list.map((r) => {
      const full = r.done >= r.expected;
      const pct = r.expected ? (r.done / r.expected) * 100 : 0;
      const at = toDate(r.doc?.updatedAt);
      return `<div class="m-row ${full ? "full" : r.done ? "partial" : "none"}">
        <div class="m-row-top">
          <span class="m-name">${r.custom ? "" : `<span class="muted">${pad(r.num)}</span> `}${esc(r.name)}${r.custom ? ` <span class="tag">名單外</span>` : ""}</span>
          <span class="m-cnt">${r.done}/${r.expected}</span>
        </div>
        <div class="progress"><div class="progress-bar ${full ? "" : "warn"}" style="width:${pct}%"></div></div>
        <div class="m-miss"><span>${missingText(r, { compact: true })}</span><span class="muted">${at ? at.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" }) : ""}</span></div>
      </div>`;
    }).join("")}`).join("") || `<p class="muted center">全部完成 🎉</p>`;
}

function copyMissing() {
  const rows = completionRows(state.raters, STUDENTS, TEACHERS).filter((r) => r.done < r.expected || !r.locked);
  if (!rows.length) { toast("全部完成 🎉", "ok"); return; }
  const text = rows.map((r) => `${roleLabel(r.role)} ${r.custom ? "名單外" : pad(r.num)} ${r.name}：${missingText(r)}`).join("\n");
  navigator.clipboard.writeText(text).then(() => toast(`已複製 ${rows.length} 位`, "ok"), () => alert(text));
}

// ---------------------------------------------------------------
// 排名
// ---------------------------------------------------------------
function getResults() {
  return computeResults(state.raters, STUDENTS, N_DIMS, WEIGHTS);
}

function renderRanking() {
  const results = getResults();
  $("#rank-note").textContent = `最終分數 = 老師平均 × ${WEIGHTS.teacher * 100}% + 學生平均 × ${WEIGHTS.student * 100}%`;

  if (isDesktop()) renderRankDesktop(results);
  else renderRankMobile(results);
}

function renderRankDesktop(results) {
  const ranked = results.filter((r) => r.final != null);
  const color = (r) => r.rank === 1 ? "#e3b23c" : r.rank === 2 ? "#a7b1bd" : r.rank === 3 ? "#c98a55" : "#9db4ea";
  $(".chart-box").style.height = `${Math.max(160, ranked.length * 28 + 40)}px`;
  drawChart("rank", "rank-chart", {
    type: "bar",
    data: {
      labels: ranked.map((r) => `${r.rank}. ${r.name}`),
      datasets: [{ label: "最終分數", data: ranked.map((r) => +r.final.toFixed(2)), backgroundColor: ranked.map(color), borderRadius: 6 }],
    },
    options: {
      indexAxis: "y", maintainAspectRatio: false, animation: { duration: 400 },
      scales: { x: { min: 0, max: 100 } },
      plugins: { legend: { display: false } },
      onClick: (_, els) => { if (els[0]) showDetail(ranked[els[0].index].num); },
    },
  });

  $("#rank-table").innerHTML = `
    <thead><tr><th>名次</th><th>號</th><th>報告者</th><th>最終分數</th><th>老師</th><th>學生</th>
      ${DIMENSIONS.map((d) => `<th>${esc(d.name)}</th>`).join("")}</tr></thead>
    <tbody>${results.map((r) => `
      <tr data-num="${r.num}" class="${r.num === state.detailNum ? "selected" : ""}">
        <td>${r.rank ? `${MEDAL[r.rank] ?? ""} ${r.rank}` : "—"}</td>
        <td>${pad(r.num)}</td><td><b>${esc(r.name)}</b></td>
        <td><b>${fmt(r.final, 2)}</b></td>
        <td>${fmt(r.teacherAvg)}</td>
        <td>${fmt(r.studentAvg)}</td>
        ${r.dimAll.map((v) => `<td>${fmt(v, 2)}</td>`).join("")}
      </tr>`).join("")}</tbody>`;
  $("#rank-table").querySelectorAll("tbody tr").forEach((tr) => (tr.onclick = () => showDetail(Number(tr.dataset.num))));

  const target = state.detailNum ?? ranked[0]?.num;
  if (target != null) showDetail(target);
}

function showDetail(num) {
  state.detailNum = num;
  const r = getResults().find((x) => x.num === num);
  $("#detail-title").textContent = `${pad(r.num)} ${r.name}`;
  $("#rank-table").querySelectorAll("tbody tr").forEach((tr) => tr.classList.toggle("selected", Number(tr.dataset.num) === num));
  drawChart("radar", "radar-chart", {
    type: "radar",
    data: {
      labels: DIMENSIONS.map((d) => d.name),
      datasets: [
        { label: `老師（${r.teacherCount}）`, data: r.dimTeacher, borderColor: "#3f6fd8", backgroundColor: "rgba(63,111,216,.15)" },
        { label: `學生（${r.studentCount}）`, data: r.dimStudent, borderColor: "#2f9e66", backgroundColor: "rgba(47,158,102,.15)" },
      ],
    },
    options: { maintainAspectRatio: false, scales: { r: { min: 0, max: 5, ticks: { stepSize: 1 } } }, animation: { duration: 300 } },
  });
}

function renderRankMobile(results) {
  const bar = (v, cls) => `<div class="d-bar"><div class="${cls}" style="width:${v == null ? 0 : (v / 5) * 100}%"></div><span>${fmt(v, 1)}</span></div>`;
  $("#rank-cards").innerHTML = results.map((r) => {
    const open = r.num === state.mobileOpen;
    return `<div class="r-card ${r.rank && r.rank <= 3 ? `top top${r.rank}` : ""} ${open ? "open" : ""}" data-num="${r.num}">
      <div class="r-head">
        <div class="r-rank">${r.rank ? (MEDAL[r.rank] ?? r.rank) : "—"}</div>
        <div class="r-main"><b>${esc(r.name)}</b>
          <small>${pad(r.num)} 號・老師 ${fmt(r.teacherAvg)}・學生 ${fmt(r.studentAvg)}</small></div>
        <div class="r-score">${fmt(r.final, 1)}</div>
      </div>
      ${open ? `<div class="r-detail">
        <div class="d-legend"><span><i class="t"></i>老師 ${r.teacherCount} 人</span><span><i class="s"></i>學生 ${r.studentCount} 人</span></div>
        ${DIMENSIONS.map((d, i) => `<div class="d-row"><span class="d-name">${esc(d.name)}</span><div>${bar(r.dimTeacher[i], "t")}${bar(r.dimStudent[i], "s")}</div></div>`).join("")}
      </div>` : ""}
    </div>`;
  }).join("");
  $("#rank-cards").querySelectorAll(".r-card").forEach((c) => (c.onclick = () => {
    const n = Number(c.dataset.num);
    state.mobileOpen = state.mobileOpen === n ? null : n;
    renderRankMobile(getResults());
  }));
}

function drawChart(key, canvasId, config) {
  if (!window.Chart) return;
  state.charts[key]?.destroy();
  state.charts[key] = new window.Chart(document.getElementById(canvasId), config);
}

// ---------------------------------------------------------------
// 頒獎台
// ---------------------------------------------------------------
function podiumPlaces() {
  const results = getResults().filter((r) => r.rank != null && r.rank <= 3);
  return [1, 2, 3].map((rank) => results.filter((r) => r.rank === rank));
}

function clearPodiumTimers() {
  state.podiumTimers.forEach(clearTimeout);
  state.podiumTimers = [];
  stopAll();
}

function toggleFullscreen() {
  const stage = $("#podium-stage");
  if (document.fullscreenElement) document.exitFullscreen?.();
  else stage.requestFullscreen?.();
}

function syncStageTools() {
  const fsBtn = $("#stage-fs");
  if (fsBtn) fsBtn.textContent = document.fullscreenElement ? "✕ 離開" : "⛶ 全螢幕";
  const muteBtn = $("#stage-mute");
  if (muteBtn) muteBtn.textContent = isMuted() ? "🔇 靜音" : "🔊 音效";
  const resetBtn = $("#stage-reset");
  if (resetBtn) resetBtn.hidden = state.podiumState === "idle";
}

function renderPodium(revealed) {
  const places = podiumPlaces();
  const order = [2, 1, 3]; // 左二、中一、右三
  $("#podium-stage").innerHTML = `
    <div class="stage-tools">
      <button id="stage-mute" class="stage-btn" type="button"></button>
      <button id="stage-reset" class="stage-btn" type="button">↻ 重置</button>
      <button id="stage-fs" class="stage-btn" type="button"></button>
    </div>
    <div class="podium-title">🏆 ${esc(COURSE_TITLE)}　前三名</div>
    <div id="stage-cta" class="stage-cta ${revealed ? "gone" : ""}">
      <button id="btn-reveal" class="reveal-btn" type="button">🎉 揭曉前三名</button>
      <span class="reveal-hint">點擊或按空白鍵揭曉（含頒獎音效）</span>
    </div>
    <div class="podium">
      ${order.map((rank) => {
        const list = places[rank - 1];
        return `<div class="place place-${rank} ${revealed ? "" : "hidden-place"}">
          <div class="winner">
            <div class="medal">${list.length ? MEDAL[rank] : ""}</div>
            <div class="w-name">${list.length ? list.map((r) => esc(r.name)).join("<br>") : "—"}</div>
            <div class="w-score">${list.length ? fmt(list[0].final, 2) + " 分" : ""}</div>
          </div>
          <div class="block"><span>${rank}</span></div>
        </div>`;
      }).join("")}
    </div>`;

  $("#btn-reveal").onclick = revealPodium;
  $("#stage-mute").onclick = () => { setMuted(!isMuted()); syncStageTools(); };
  $("#stage-reset").onclick = resetPodium;
  $("#stage-fs").onclick = toggleFullscreen;
  syncStageTools();
}

function resetPodium() {
  clearPodiumTimers();
  state.podiumState = "idle";
  renderPodium(false);
}

function revealPodium() {
  const places = podiumPlaces();
  if (!places[0].length) { toast("目前還沒有評分資料", "warn"); return; }
  clearPodiumTimers();
  unlockAudio();
  renderPodium(false);
  state.podiumState = "revealing";
  const stage = $("#podium-stage");
  $("#stage-cta")?.classList.add("gone");
  syncStageTools();

  const at = (ms, fn) => state.podiumTimers.push(setTimeout(fn, ms));
  let t = 150;

  for (const rank of [3, 2, 1]) {
    const hasWinner = places[rank - 1].length > 0;
    if (!hasWinner) {
      at(t, () => stage.querySelector(`.place-${rank}`)?.classList.remove("hidden-place"));
      continue;
    }
    const rollMs = rank === 1 ? 1600 : 1150;
    const peak = rank === 1 ? 0.30 : rank === 2 ? 0.24 : 0.20;
    at(t, () => playDrumroll(rollMs / 1000, peak));
    t += rollMs + 60;
    at(t, () => {
      const el = stage.querySelector(`.place-${rank}`);
      el?.classList.remove("hidden-place");
      el?.classList.add("reveal");
      if (rank === 1) {
        playChampionFanfare();
        confetti(stage);
        state.podiumState = "revealed";
      } else {
        playPlaceReveal(rank);
      }
    });
    t += rank === 1 ? 0 : 1250;
  }
}

function confetti(container) {
  const colors = ["#e3b23c", "#3f6fd8", "#2f9e66", "#d64545", "#c98a55", "#9b5de5"];
  for (let i = 0; i < 120; i++) {
    const p = document.createElement("i");
    p.className = "confetti";
    p.style.left = `${Math.random() * 100}%`;
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = `${Math.random() * 0.8}s`;
    p.style.animationDuration = `${2.5 + Math.random() * 2}s`;
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    container.appendChild(p);
    setTimeout(() => p.remove(), 5500);
  }
}

// ---------------------------------------------------------------
// 匯出
// ---------------------------------------------------------------
function download(filename, rows) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");

function exportRaw() {
  const byNum = new Map(STUDENTS.map((s) => [s.num, s]));
  const rows = [["評分者", "身份", "名單外", "評分者編號", "報告者號碼", "報告者", ...DIMENSIONS.map((d) => d.name), "合計", "百分制", "送出時間"]];
  for (const r of state.raters) {
    for (const [k, v] of Object.entries(r.scores || {}).sort((a, b) => a[0].slice(1) - b[0].slice(1))) {
      const num = Number(k.slice(1));
      const at = toDate(v.at);
      rows.push([r.name, roleLabel(r.role), r.custom ? "是" : "", r.num ?? "", num, byNum.get(num)?.name ?? "", ...v.d,
        v.d.reduce((a, b) => a + b, 0), toPercent(v.d, N_DIMS).toFixed(1), at ? at.toLocaleString("zh-TW") : ""]);
    }
  }
  download(`評分明細_${stamp()}.csv`, rows);
}

function exportRank() {
  const rows = [["名次", "號碼", "報告者", "最終分數", "老師平均", "老師人數", "學生平均", "學生人數", ...DIMENSIONS.map((d) => `${d.name}平均`)]];
  for (const r of getResults()) {
    rows.push([r.rank ?? "", r.num, r.name, fmt(r.final, 2), fmt(r.teacherAvg, 2), r.teacherCount, fmt(r.studentAvg, 2), r.studentCount, ...r.dimAll.map((v) => fmt(v, 2))]);
  }
  download(`排名_${stamp()}.csv`, rows);
}

// ---------------------------------------------------------------
let toastTimer;
function toast(html, type = "ok", ms = 2500) {
  const el = $("#toast");
  el.className = `toast show ${type}`;
  el.innerHTML = html;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}
