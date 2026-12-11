# 專題討論｜期末影片評分表單

- **評分頁** `index.html`：評分者選身份與名字後，依序替每位報告者評分
- **後台** `admin.html`：老師登入後看填寫狀況、即時排名、頒獎台

純 HTML + JavaScript，不需安裝任何東西。資料存在 Firebase Firestore（免費方案）。

## 先試用（示範模式）

`js/config.js` 的 `firebaseConfig` 留空時是**示範模式**，資料只存在自己的瀏覽器：

```bash
cd online-form
python3 -m http.server 8000
```

開啟 <http://localhost:8000>（評分頁）和 <http://localhost:8000/admin.html>（後台）兩個分頁，在評分頁送出後，後台會即時更新。

## 修改名單、向度、配分

全部在 [`js/config.js`](js/config.js)：

- `STUDENTS`：學生名單（編號順序 = 報告順序）
- `TEACHERS`：老師名單
- `DIMENSIONS`：評分向度（每項 1–5 分）
- `WEIGHTS`：老師 / 學生配分（預設 60% / 40%）

## 正式上線步驟

### 1. 建立 Firebase 專案（約 10 分鐘）

1. 到 <https://console.firebase.google.com> 用 Google 帳號登入 →「建立專案」（Google Analytics 可關閉）。
2. 左側「建構 → Firestore Database」→「建立資料庫」→ 位置選 `asia-east1（台灣）` → 選「以正式版模式啟動」。
3. Firestore 上方「規則」分頁 → 把 [`firestore.rules`](firestore.rules) 的內容整個貼上，**把 `teacher@example.com` 換成老師的 Gmail**（可放多個：`['a@gmail.com', 'b@gmail.com']`）→「發布」。
4. 左側「建構 → Authentication」→「開始使用」→ 登入方式選「Google」→ 啟用 → 儲存。
5. 專案首頁點「</>」（網頁）新增應用程式 → 取個名字 → 會看到一段 `firebaseConfig`，把 `apiKey`、`authDomain`、`projectId`、`appId` 複製到 `js/config.js`。
6. `js/config.js` 的 `ADMIN_EMAILS` 也填入老師的 Gmail（與步驟 3 相同）。

> `apiKey` 不是密碼，放在公開網頁上是正常的；資料安全由步驟 3 的規則把關。

### 2. 發布到 GitHub Pages

1. 在 GitHub 建立新的 repository（例如 `online-form`），把這個資料夾的檔案推上去。
2. Repository →「Settings → Pages」→ Source 選 `Deploy from a branch` → Branch 選 `main`、資料夾 `/ (root)` → Save。
3. 約 1 分鐘後網址會是 `https://<帳號>.github.io/online-form/`，後台是 `.../online-form/admin.html`。
4. 回到 Firebase「Authentication → 設定 → 已授權網域」→ 新增 `<帳號>.github.io`（否則後台無法登入）。

### 3. 上課使用

1. 上課前：後台確認「表單開放中」。用 `index.html` 網址做成 QR Code 給學生掃。
2. 評分中：後台「填寫狀況」看誰還沒完成，可按「複製未完成名單」提醒。
3. 結束：後台按開關「關閉表單」→ 排名定案 →「頒獎台」揭曉前三名，按「全螢幕」投影。
4. 匯出 CSV 留存；下一個班級使用前可在「危險區域」清除資料。

## 設計說明

| 功能 | 做法 |
|---|---|
| 只選一次名字 | 選好後存在瀏覽器；換裝置會從資料庫取回已評紀錄 |
| 不遺漏 | 燈號列 ✅ 已評 / ⚪ 未評；總覽頁列出缺漏並可點擊補評 |
| 自動跳下一位 | 送出後跳到「目前編號之後、第一位未評分」的人（到底繞回開頭） |
| 不重複 | 每位評分者對每位報告者只存一筆，再送出 = 修改（覆蓋） |
| 確認評對人 | 大字顯示報告者姓名、送出按鈕寫出姓名、送出後提示再寫一次 |
| 不自評 | 學生自己的編號顯示為「本人」並略過 |
| 一頁式 | 評分頁整頁不捲動：手機為「燈號列＋報告者＋向度＋送出鈕」，點報告者姓名開啟名單抽屜；電腦為左側名單、右側評分。矮螢幕自動壓縮版面 |
| 後台裝置差異 | 電腦：左側導覽＋控制、填寫矩陣、長條圖＋雷達圖；手機：底部分頁（進度／排名／頒獎台／設定）、卡片式清單 |
| 速度 | 樂觀更新：按下送出立刻亮燈跳下一位，背景同步；失敗會退回並提示重送 |
| 分數 | 每筆換算 100 分；老師平均 × 60% + 學生平均 × 40%；只有一組有評分時用該組 |
| 排名時機 | 不預先存排名，後台每次從原始資料即時計算；關閉表單時的結果為正式排名 |

## 資料結構

Firestore 只有兩個集合，總共約「評分者人數 + 1」份文件：

```
raters/                     ← 每位評分者 1 份文件
  s3                        ← ID 固定：學生 s+編號、老師 t+編號、名單外 c_身份_姓名
    role: "student"
    name: "林小美"
    num: 3
    custom: false
    updatedAt: 時間
    scores:                 ← 以報告者為鍵，每位報告者只會有 1 筆
      p1: { d: [5,4,4,5], at: 時間 }
      p4: { d: [3,4,3,4], at: 時間 }
meta/
  settings                  ← { open: true }  表單開關
```

| 原則 | 做法 |
|---|---|
| 不重複 | 「評分者 → 報告者」是唯一鍵（文件 ID + `scores` 的鍵），再送出是覆蓋同一格，不會新增 |
| 同一人不會變兩份 | 文件 ID 由身份與編號決定，換手機、重新整理都寫回同一份；名單外姓名會去空白、全形轉半形後再當 ID |
| 只寫需要的 | 每次送出只合併更新一位報告者那一格（`merge`），不會覆蓋其他分數 |
| 讀取精簡 | 評分者進入時只讀自己那 1 份；後台即時監聽，之後只會讀有變動的文件 |
| 不存衍生資料 | 總分、平均、排名都不存，後台從原始分數即時計算，不會不同步 |
| 易於管理 | Firebase 主控台一位評分者一份文件，一眼看完；後台可匯出 CSV（一列 = 一位評分者對一位報告者） |

> ⚠️ 編號就是 ID：開始評分後不要再調整名單順序或編號；要新增人請加在最後。

## 檔案

```
index.html        評分頁
admin.html        後台
css/style.css     共用樣式
css/admin.css     後台樣式
js/config.js      ★ 設定（名單、向度、配分、Firebase）
js/logic.js       計分、跳號、完成度等邏輯
js/store.js       資料存取（Firebase / 示範模式）
js/app.js         評分頁程式
js/admin.js       後台程式
firestore.rules   資料庫安全規則（貼到 Firebase 主控台）
```
