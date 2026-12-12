// =============================================================
//  設定檔：只需要修改這個檔案
// =============================================================

// 1) Firebase 設定（從 Firebase 主控台複製貼上；留空 = 示範模式，資料只存在本機瀏覽器）
export const firebaseConfig = {
  apiKey: "AIzaSyAufsQtsdzLS84iPLVlLvfTa1Waf8XLSTw",
  authDomain: "lin900212-online-form.firebaseapp.com",
  projectId: "lin900212-online-form",
  appId: "1:641424278121:web:d00a2f12bc06d2511558f8",
};

// 2) 可以進入後台的老師 Google 帳號（要和 firestore.rules 裡的名單一致）
export const ADMIN_EMAILS = [
  "lin900212@gmail.com",
  "poshenghuang@gmail.com",
];

// 3) 標題
export const COURSE_TITLE = "專題討論｜期末影片評分";
export const COURSE_SUBTITLE = "本學期學習統整影片";

// 4) 配分：老師 40%、學生 60%
export const WEIGHTS = { teacher: 0.4, student: 0.6 };

// 5) 評分向度（每項 1–5 分）
export const DIMENSIONS = [
  { name: "內容統整", desc: "所學充實、重點清楚且切題" },
  { name: "反思深度", desc: "個人收穫、見解與未來應用" },
  { name: "創意表現", desc: "構想新穎、呈現具獨特性" },
  { name: "美觀品質", desc: "構圖配色、剪輯與影音質感" },
  { name: "表達與結構", desc: "邏輯清晰、結構連貫完整" },
];

export const SCALE_LABELS = ["待加強", "尚可", "良好", "很好", "優秀"];

// 6) 名單（依編號排序；學生名單 = 報告順序）
export const STUDENTS = [
  { num: 1, name: "廖伯承" },
  { num: 2, name: "李佩真" },
  { num: 3, name: "鍾瑞瑛" },
  { num: 4, name: "許耀華" },
  { num: 5, name: "張詠晰" },
  { num: 6, name: "張筠絹" },
  { num: 7, name: "張葦安" },
  { num: 8, name: "張宇堯" },
  { num: 9, name: "董宣玖" },
  { num: 10, name: "曾昇富" },
  { num: 11, name: "陳柏勁" },
  { num: 12, name: "吳祖匡" },
  { num: 13, name: "劉中琪" },
  { num: 14, name: "林原良" },
  { num: 15, name: "郭玹真" },
  { num: 16, name: "王菀榆" },
  { num: 17, name: "鄧凱升" },
  { num: 18, name: "封欽琬" },
  { num: 19, name: "蔡沛君" },
  { num: 20, name: "詹子萱" },
  { num: 21, name: "徐莉婷" },
  { num: 22, name: "洪丞亮" },
  { num: 23, name: "翁婕芸" },
  { num: 24, name: "楊成凱" },
  { num: 25, name: "黃錦秀" },
  { num: 26, name: "謝佳津" },
  { num: 27, name: "黃怡安" },
  { num: 28, name: "陳惠心" },
  { num: 29, name: "鍾瑞甡" },
  { num: 30, name: "李姿涵" },
  { num: 31, name: "李沅翰" },
  { num: 32, name: "楊程凱" },
  { num: 33, name: "翁婷儀" },
  { num: 34, name: "黃綉淮" },
  { num: 35, name: "陳昱達" },
  { num: 36, name: "盧嘉琦" },
];

export const TEACHERS = [
  { num: 1, name: "黃博聖" },
  { num: 2, name: "陳秀玲" },
  { num: 3, name: "曾厚強" },
];
