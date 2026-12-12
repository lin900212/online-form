// 純邏輯（不碰畫面、不碰資料庫），評分頁與後台共用

export const pkey = (num) => `p${num}`;
export const pad = (n) => String(n).padStart(2, "0");

export const roleLabel = (role) => (role === "teacher" ? "老師" : "學生");

/** 姓名正規化：去掉所有空白與 / .，全形轉半形、英文轉小寫（「王 小明」=「王小明」） */
export const normName = (name) =>
  String(name ?? "").normalize("NFKC").replace(/[\s\/.]+/g, "").toLowerCase().slice(0, 30);

/** 評分者文件 ID（固定、可預測 → 同一人永遠寫到同一份文件）：名單內 s3 / t1；自行輸入 c_student_姓名 */
export function raterIdOf(rater) {
  if (!rater.custom) return `${rater.role[0]}${rater.num}`;
  return `c_${rater.role}_${normName(rater.name)}`;
}

/** 學生不評自己 */
export function isSelf(rater, presenterNum) {
  return rater && rater.role === "student" && !rater.custom && rater.num === presenterNum;
}

/** 這位評分者需要評的報告者 */
export function expectedPresenters(rater, students) {
  return students.filter((s) => !isSelf(rater, s.num));
}

/**
 * 找下一位「尚未評分」的報告者：從 currentNum 之後開始找，到底繞回開頭。
 * 全部評完回傳 null。
 */
export function nextUnfilled(students, currentNum, isFilled, rater) {
  const n = students.length;
  let idx = students.findIndex((s) => s.num === currentNum);
  for (let k = 1; k <= n; k++) {
    const s = students[(idx + k + n) % n];
    if (!isSelf(rater, s.num) && !isFilled(s.num)) return s.num;
  }
  return null;
}

/** 一筆評分 → 百分制 */
export function toPercent(dims, nDims) {
  const sum = dims.reduce((a, b) => a + b, 0);
  return (sum / (5 * nDims)) * 100;
}

function validDims(d, nDims) {
  return Array.isArray(d) && d.length === nDims && d.every((x) => Number.isInteger(x) && x >= 1 && x <= 5);
}

const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

/**
 * 計算成績與排名
 * raters: [{ id, role, name, num, custom, scores: { p3: { d: [..], at } } }]
 * 回傳依最終分數排序的陣列（含並列名次）
 */
export function computeResults(raters, students, nDims, weights) {
  const map = new Map(students.map((s) => [s.num, { t: [], s: [] }]));

  for (const r of raters) {
    for (const [k, v] of Object.entries(r.scores || {})) {
      const num = Number(k.slice(1));
      const bucket = map.get(num);
      if (!bucket || !v || !validDims(v.d, nDims)) continue;
      if (isSelf(r, num)) continue;
      (r.role === "teacher" ? bucket.t : bucket.s).push(v.d);
    }
  }

  const results = students.map((st) => {
    const { t, s } = map.get(st.num);
    const tAvg = mean(t.map((d) => toPercent(d, nDims)));
    const sAvg = mean(s.map((d) => toPercent(d, nDims)));
    let final = null;
    if (tAvg != null && sAvg != null) final = tAvg * weights.teacher + sAvg * weights.student;
    else final = tAvg ?? sAvg; // 只有一組有評分時，用該組分數
    const dimAvg = (list) =>
      Array.from({ length: nDims }, (_, i) => mean(list.map((d) => d[i])));
    return {
      num: st.num,
      name: st.name,
      teacherAvg: tAvg,
      studentAvg: sAvg,
      teacherCount: t.length,
      studentCount: s.length,
      final,
      dimTeacher: dimAvg(t),
      dimStudent: dimAvg(s),
      dimAll: dimAvg([...t, ...s]),
    };
  });

  results.sort((a, b) => (b.final ?? -1) - (a.final ?? -1) || a.num - b.num);
  let lastScore = null;
  let lastRank = 0;
  results.forEach((r, i) => {
    if (r.final == null) { r.rank = null; return; }
    const rounded = Math.round(r.final * 100) / 100;
    if (rounded !== lastScore) { lastRank = i + 1; lastScore = rounded; }
    r.rank = lastRank;
  });
  return results;
}

/**
 * 填寫狀況：名單內每個人 + 自行輸入的人
 */
export function completionRows(raters, students, teachers) {
  const byId = new Map(raters.map((r) => [r.id, r]));
  const rows = [];
  const build = (rater, doc) => {
    const expected = expectedPresenters(rater, students);
    const scores = (doc && doc.scores) || {};
    const filled = new Set(expected.filter((s) => scores[pkey(s.num)]).map((s) => s.num));
    return { ...rater, id: raterIdOf(rater), filled, expected: expected.length, done: filled.size, locked: Boolean(doc && doc.locked), doc };
  };
  for (const t of teachers) {
    const rater = { role: "teacher", num: t.num, name: t.name, custom: false };
    rows.push(build(rater, byId.get(raterIdOf(rater))));
  }
  for (const s of students) {
    const rater = { role: "student", num: s.num, name: s.name, custom: false };
    rows.push(build(rater, byId.get(raterIdOf(rater))));
  }
  for (const r of raters) {
    if (r.custom) rows.push(build({ role: r.role, num: null, name: r.name, custom: true }, r));
  }
  return rows;
}

export function fmt(n, digits = 1) {
  return n == null ? "—" : n.toFixed(digits);
}

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function toDate(at) {
  if (!at) return null;
  if (typeof at === "number") return new Date(at);
  if (typeof at.toDate === "function") return at.toDate();
  return null;
}
