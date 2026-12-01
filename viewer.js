"use strict";

// 查看頁：確認登入狀態 → 向 Azure 驗證 → 顯示資料

// ==========================================
// 工具
// ==========================================
const element_of = (id) => document.getElementById(id);

function write_log(text, is_ok) {
  const log = element_of("log");
  log.className = is_ok ? "ok" : "err";
  log.textContent = text;
}

// 顯示體重與熱量總計
function show_profile(data) {
  if (typeof data.weight_kg === "number") element_of("weight_input").value = String(data.weight_kg);
  element_of("record_count").textContent = String(data.record_count ?? 0);
  element_of("total_kcal").textContent = typeof data.weight_kg === "number"
    ? Number(data.total_kcal ?? 0).toFixed(1)
    : "請先設定體重";
}

// ==========================================
// 體重：讀取 / 儲存 (儲存後伺服器立即重新計算熱量)
// ==========================================
async function load_profile() {
  const result = await Calorie_Session.call_api("/profile", { method: "GET" });
  if (!result) return;
  if (!result.ok) { write_log("讀取體重失敗：" + Calorie_Session.error_of(result), false); return; }
  show_profile(result.data);
}

async function save_weight() {
  const weight = Number(element_of("weight_input").value);
  if (!Number.isFinite(weight) || weight < 20 || weight > 300) {
    write_log("體重需介於 20 ~ 300 kg", false);
    return;
  }

  const button = element_of("btn_save_weight");
  button.disabled = true;
  write_log("儲存並重新計算中…", true);
  try {
    const result = await Calorie_Session.call_api("/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weight_kg: weight })
    });
    if (!result) return;
    if (!result.ok) { write_log("儲存失敗：" + Calorie_Session.error_of(result), false); return; }

    show_profile(result.data);
    await load_records();
    write_log("已儲存體重 " + result.data.weight_kg + " kg，重新計算 " + result.data.updated + " 筆紀錄", true);
  } catch (e) {
    write_log(e.message, false);
  } finally {
    button.disabled = false;
  }
}

// ==========================================
// 遊玩紀錄表格 (輸出一律 textContent)
// ==========================================

// Song_002_Chart_Easy → ["Song_002", "Easy"]
function split_score_id(score_id) {
  const match = /^(Song_\d+)_Chart_([A-Za-z]+)$/.exec(score_id || "");
  return match ? [match[1], match[2]] : [score_id || "?", ""];
}

// 秒數 → m:ss
function format_duration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}

function add_cell(row, text, class_name) {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (class_name) cell.className = class_name;
  row.appendChild(cell);
  return cell;
}

function show_records(records) {
  const body = element_of("records_body");
  body.replaceChildren();

  if (!records.length) {
    element_of("records_table").classList.add("hidden");
    element_of("records_status").textContent = "尚無紀錄。登入遊戲後遊玩一首，結算時會自動上傳。";
    return;
  }

  for (const record of records) {
    const row = document.createElement("tr");
    const [song, difficulty] = split_score_id(record.score_id);

    // 匯入的紀錄沒有實際遊玩時間
    const time_cell = add_cell(row, record.imported ? "匯入" : new Date(record.played_at).toLocaleString("zh-TW"));
    if (record.imported) time_cell.className = "muted";

    add_cell(row, song);
    add_cell(row, difficulty);
    add_cell(row, String(record.score ?? 0), "num");
    add_cell(row, record.combo_name || "");
    add_cell(row, format_duration(record.duration_seconds), "num");
    add_cell(row, typeof record.kcal === "number" ? record.kcal.toFixed(1) + " kcal" : "-", "num");
    body.appendChild(row);
  }

  element_of("records_table").classList.remove("hidden");
  element_of("records_status").textContent = "";
}

async function load_records() {
  const result = await Calorie_Session.call_api("/records?limit=100", { method: "GET" });
  if (!result) return;
  if (!result.ok) {
    element_of("records_status").textContent = "讀取紀錄失敗：" + Calorie_Session.error_of(result);
    return;
  }
  show_records(Array.isArray(result.data.records) ? result.data.records : []);
  if (result.data.truncated) element_of("records_status").textContent = "只顯示最近 100 筆";
}

// ==========================================
// 未登入或已過期：立即回登入頁 (畫面在確認前保持隱藏)
// ==========================================
const session = Calorie_Session.load();

// ==========================================
// 初始化：向 Azure 確認 token 有效 (無效時 call_api 會自動回登入頁)
// ==========================================
async function init() {
  try {
    const result = await Calorie_Session.call_api("/whoami", { method: "GET" });
    if (!result) return;

    document.body.classList.remove("hidden");
    element_of("account_name").textContent = session.username;
    element_of("expires_at").textContent = new Date(session.expires_at * 1000).toLocaleString("zh-TW");

    if (!result.ok) write_log("伺服器回應 " + result.status + "：" + Calorie_Session.error_of(result), false);

    await load_profile();
    await load_records();
  } catch (e) {
    document.body.classList.remove("hidden");
    write_log(e.message, false);
  }
}

// ==========================================
// 啟動：已登入才綁定登出、設定到期自動登出並載入資料
// ==========================================
if (!session) {
  Calorie_Session.go_to_login("expired");
} else {
  element_of("btn_sign_out").addEventListener("click", () => Calorie_Session.go_to_login("signed_out"));
  element_of("btn_save_weight").addEventListener("click", save_weight);

  const remaining_ms = (session.expires_at - CALORIE_CONFIG.TOKEN_EXPIRY_MARGIN) * 1000 - Date.now();
  setTimeout(() => Calorie_Session.go_to_login("expired"), Math.max(remaining_ms, 0));

  init();
}
