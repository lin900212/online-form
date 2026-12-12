// 資料層：有 Firebase 設定就用 Firestore；沒有就用示範模式（localStorage）
import { firebaseConfig, ADMIN_EMAILS } from "./config.js?v=20261212a";
import { pkey } from "./logic.js?v=20261212a";

const FB_VER = "10.12.2";
const hasFirebase = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

export async function createStore(opts = {}) {
  return hasFirebase ? createFirebaseStore(opts) : createDemoStore();
}

// ---------------------------------------------------------------
// Firebase
// ---------------------------------------------------------------
async function createFirebaseStore({ auth: needAuth = false } = {}) {
  const base = `https://www.gstatic.com/firebasejs/${FB_VER}`;
  const imports = [
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-firestore.js`),
  ];
  if (needAuth) imports.push(import(`${base}/firebase-auth.js`));
  const [{ initializeApp }, fs, au] = await Promise.all(imports);
  const app = initializeApp(firebaseConfig);
  // 啟用長輪詢自動偵測，避免手機瀏覽器 / 校園 Wi-Fi 的 WebChannel 連線卡住
  let db;
  try {
    db = fs.initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  } catch {
    db = fs.getFirestore(app);
  }
  // 用 localStorage / sessionStorage 持久層取代 IndexedDB，避免 iOS Chrome 換帳號或重整時卡死
  const auth = au
    ? au.initializeAuth(app, {
        persistence: [au.browserLocalPersistence, au.browserSessionPersistence],
        popupRedirectResolver: au.browserPopupRedirectResolver,
      })
    : null;
  const settingsRef = fs.doc(db, "meta", "settings");

  return {
    mode: "firebase",

    async loadMyState(raterId) {
      const snap = await fs.getDoc(fs.doc(db, "raters", raterId));
      if (!snap.exists()) return { scores: {}, locked: false, lockedAt: null };
      const d = snap.data();
      return { scores: d.scores || {}, locked: d.locked === true, lockedAt: d.lockedAt ?? null };
    },

    saveScore(raterId, rater, presenterNum, dims) {
      return fs.setDoc(
        fs.doc(db, "raters", raterId),
        {
          role: rater.role,
          name: rater.name,
          num: rater.num ?? null,
          custom: !!rater.custom,
          scores: { [pkey(presenterNum)]: { d: dims, at: fs.serverTimestamp() } },
          updatedAt: fs.serverTimestamp(),
        },
        { merge: true }
      );
    },

    lockRater(raterId, rater) {
      return fs.setDoc(
        fs.doc(db, "raters", raterId),
        {
          role: rater.role,
          name: rater.name,
          num: rater.num ?? null,
          custom: !!rater.custom,
          locked: true,
          lockedAt: fs.serverTimestamp(),
          updatedAt: fs.serverTimestamp(),
        },
        { merge: true }
      );
    },

    watchSettings(cb) {
      return fs.onSnapshot(
        settingsRef,
        (snap) => cb({ open: snap.exists() ? snap.data().open !== false : true }),
        () => cb({ open: true })
      );
    },

    // ---- 後台 ----
    onAuth(cb) {
      return au.onAuthStateChanged(auth, (user) =>
        cb(user ? { email: user.email, isAdmin: ADMIN_EMAILS.includes(user.email) } : null)
      );
    },
    signIn() {
      const provider = new au.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      return au.signInWithPopup(auth, provider);
    },
    signOut: () => au.signOut(auth),

    watchAllRaters(cb, onError) {
      return fs.onSnapshot(
        fs.collection(db, "raters"),
        (qs) => cb(qs.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onError
      );
    },

    setOpen: (open) => fs.setDoc(settingsRef, { open }, { merge: true }),

    async deleteAll() {
      const qs = await fs.getDocs(fs.collection(db, "raters"));
      let batch = fs.writeBatch(db);
      let n = 0;
      for (const d of qs.docs) {
        batch.delete(d.ref);
        if (++n % 400 === 0) { await batch.commit(); batch = fs.writeBatch(db); }
      }
      await batch.commit();
    },
  };
}

// ---------------------------------------------------------------
// 示範模式：資料存在這台電腦的瀏覽器，可開兩個分頁（評分頁 + 後台）測試
// ---------------------------------------------------------------
function createDemoStore() {
  const K_RATERS = "demo_raters";
  const K_SETTINGS = "demo_settings";
  const read = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const listeners = new Set();
  const notify = () => listeners.forEach((fn) => fn());
  window.addEventListener("storage", notify);
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  return {
    mode: "demo",

    async loadMyState(raterId) {
      const d = read(K_RATERS, {})[raterId];
      return { scores: d?.scores || {}, locked: d?.locked === true, lockedAt: d?.lockedAt ?? null };
    },

    async saveScore(raterId, rater, presenterNum, dims) {
      await delay(300); // 模擬網路
      if (read(K_SETTINGS, { open: true }).open === false) throw new Error("表單已關閉");
      const all = read(K_RATERS, {});
      const doc = all[raterId] || { role: rater.role, name: rater.name, num: rater.num ?? null, custom: !!rater.custom, scores: {} };
      if (doc.locked) {
        const err = new Error("已鎖定");
        err.code = "permission-denied";
        throw err;
      }
      doc.scores[pkey(presenterNum)] = { d: dims, at: Date.now() };
      doc.updatedAt = Date.now();
      all[raterId] = doc;
      write(K_RATERS, all);
      notify();
    },

    async lockRater(raterId, rater) {
      await delay(250);
      if (read(K_SETTINGS, { open: true }).open === false) throw new Error("表單已關閉");
      const all = read(K_RATERS, {});
      const doc = all[raterId] || { role: rater.role, name: rater.name, num: rater.num ?? null, custom: !!rater.custom, scores: {} };
      doc.locked = true;
      doc.lockedAt = Date.now();
      doc.updatedAt = Date.now();
      all[raterId] = doc;
      write(K_RATERS, all);
      notify();
    },

    watchSettings(cb) {
      const fn = () => cb(read(K_SETTINGS, { open: true }));
      listeners.add(fn); fn();
      return () => listeners.delete(fn);
    },

    onAuth(cb) { cb({ email: "示範模式", isAdmin: true }); return () => {}; },
    signIn: async () => {},
    signOut: async () => {},

    watchAllRaters(cb) {
      const fn = () => cb(Object.entries(read(K_RATERS, {})).map(([id, d]) => ({ id, ...d })));
      listeners.add(fn); fn();
      return () => listeners.delete(fn);
    },

    async setOpen(open) { write(K_SETTINGS, { open }); notify(); },
    async deleteAll() { write(K_RATERS, {}); notify(); },
  };
}
