// =============================================================
//  設定檔：只需要修改這個檔案
// =============================================================

// 1) Firebase 設定（從 Firebase 主控台複製貼上；留空 = 示範模式，資料只存在本機瀏覽器）
export const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  appId: "",
};

// 2) 可以進入後台的老師 Google 帳號（要和 firestore.rules 裡的名單一致）
export const ADMIN_EMAILS = [
  "teacher@example.com",
];

// 3) 標題
export const COURSE_TITLE = "專題討論｜期末影片評分";
export const COURSE_SUBTITLE = "本學期學習統整影片（約 3 分鐘）";

// 4) 配分：老師 60%、學生 40%
export const WEIGHTS = { teacher: 0.6, student: 0.4 };

// 5) 評分向度（每項 1–5 分）
export const DIMENSIONS = [
  { name: "內容統整", desc: "本學期所學內容是否完整、正確、有重點" },
  { name: "反思深度", desc: "個人收穫、改變與未來應用的反思" },
  { name: "影片美感", desc: "畫面、剪輯、字幕、配樂等整體美感" },
  { name: "表達與組織", desc: "敘事邏輯、口語清晰、時間掌握（約 3 分鐘）" },
];

export const SCALE_LABELS = ["待加強", "尚可", "良好", "很好", "優秀"];

// 6) 名單（依編號排序；學生名單 = 報告順序）。以下為假資料，之後替換
export const STUDENTS = [
  { num: 1, name: "王小明" },
  { num: 2, name: "李小華" },
  { num: 3, name: "林小美" },
  { num: 4, name: "張大同" },
  { num: 5, name: "陳怡君" },
  { num: 6, name: "陳大文" },
  { num: 7, name: "黃志豪" },
  { num: 8, name: "吳佳穎" },
  { num: 9, name: "劉冠廷" },
  { num: 10, name: "蔡宜蓁" },
  { num: 11, name: "楊承恩" },
  { num: 12, name: "許雅婷" },
];

export const TEACHERS = [
  { num: 1, name: "陳老師" },
  { num: 2, name: "林老師" },
  { num: 3, name: "張老師" },
];
