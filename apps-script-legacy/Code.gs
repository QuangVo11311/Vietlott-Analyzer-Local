const SHEETS = {
  DRAWS: "DRAW_HISTORY",
  GENERATED: "GENERATED_TICKETS",
  PURCHASED: "PURCHASED_TICKETS",
  RESULTS: "TICKET_RESULTS",
  SETTINGS: "SETTINGS",
  LOG: "SYSTEM_LOG"
};

const HEADERS = {
  DRAW_HISTORY: ["draw_id","draw_date","n1","n2","n3","n4","n5","n6","source","verified_at"],
  GENERATED_TICKETS: ["ticket_id","created_at","target_draw_id","algorithm","numbers","score","purchased","notes"],
  PURCHASED_TICKETS: ["purchase_id","ticket_id","purchase_date","draw_id","cost_vnd","status"],
  TICKET_RESULTS: ["result_id","ticket_id","draw_id","matched_count","matched_numbers","prize_tier","checked_at"],
  SETTINGS: ["key","value"],
  SYSTEM_LOG: ["timestamp","level","message"]
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("Vietlott 6/45 Analytics")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function setupSystem() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Hãy tạo Apps Script gắn với một Google Spreadsheet.");
  Object.keys(HEADERS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]);
      sh.setFrozenRows(1);
      sh.getRange(1,1,1,HEADERS[name].length).setFontWeight("bold");
    }
  });
  const settings = ss.getSheetByName(SHEETS.SETTINGS);
  const existing = settings.getLastRow() > 1
    ? settings.getRange(2,1,settings.getLastRow()-1,2).getValues() : [];
  const keys = new Set(existing.map(r => String(r[0])));
  const defaults = [
    ["budget_vnd","100000"],
    ["ticket_price_vnd","10000"],
    ["max_tickets","10"],
    ["timezone","Asia/Ho_Chi_Minh"],
    ["auto_source_url",""],
    ["last_sync_at",""],
    ["app_version","1.0.0"]
  ].filter(r => !keys.has(r[0]));
  if (defaults.length) settings.getRange(settings.getLastRow()+1,1,defaults.length,2).setValues(defaults);
  log_("INFO", "Khởi tạo cấu trúc dữ liệu V1.");
  return {ok:true, spreadsheetUrl:ss.getUrl(), sheets:Object.keys(HEADERS)};
}

function getDashboard() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const draws = readObjects_(ss.getSheetByName(SHEETS.DRAWS));
  const generated = readObjects_(ss.getSheetByName(SHEETS.GENERATED));
  const purchased = readObjects_(ss.getSheetByName(SHEETS.PURCHASED));
  const wins = readObjects_(ss.getSheetByName(SHEETS.RESULTS));
  const settings = getSettings_();
  const recent = draws.slice(-8).reverse();
  return {
    drawCount:draws.length, generatedCount:generated.length,
    purchasedCount:purchased.filter(x => x.status !== "CANCELLED").length,
    prizeCount:wins.filter(x => Number(x.matched_count) >= 3).length,
    recentDraws:recent, budget:Number(settings.budget_vnd || 100000),
    ticketPrice:Number(settings.ticket_price_vnd || 10000)
  };
}

function generateTickets(count) {
  count = Math.max(1, Math.min(10, Number(count) || 1));
  const cfg = getSettings_();
  const budgetMax = Math.min(10, Math.floor(Number(cfg.budget_vnd || 100000) / Number(cfg.ticket_price_vnd || 10000)));
  const generated = [];
  const selected = [];
  const seen = new Set();
  // Generate a broad candidate pool, then greedily choose a diverse portfolio.
  const poolSize = Math.max(300, count * 100);
  for (let i=0; i<poolSize; i++) {
    const nums = sampleSix_();
    const key = nums.join("-");
    if (!seen.has(key)) {
      seen.add(key);
      generated.push({nums, score:distributionScore_(nums)});
    }
  }
  generated.sort((a,b) => b.score-a.score);
  while (selected.length < count && generated.length) {
    let bestIndex = 0, bestValue = -Infinity;
    generated.forEach((candidate, idx) => {
      const overlapPenalty = selected.reduce((sum, chosen) =>
        sum + intersectionCount_(candidate.nums, chosen.nums) ** 2, 0);
      const value = candidate.score - overlapPenalty * 1.8;
      if (value > bestValue) { bestValue = value; bestIndex = idx; }
    });
    selected.push(generated.splice(bestIndex,1)[0]);
  }
  const now = new Date();
  const drawRows = readObjects_(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.DRAWS));
  const target = drawRows.length ? "NEXT_AFTER_" + drawRows[drawRows.length-1].draw_id : "UNSPECIFIED";
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.GENERATED);
  const rows = selected.map((x,i) => {
    const id = "T" + Utilities.getUuid().slice(0,8).toUpperCase();
    return [id, now, target, "RANDOM_DIVERSE_V1", x.nums.join("-"), Number(x.score.toFixed(3)), false, "Portfolio diversity heuristic; not predictive"];
  });
  if (rows.length) sh.getRange(sh.getLastRow()+1,1,rows.length,HEADERS.GENERATED_TICKETS.length).setValues(rows);
  const allowed = Math.min(count, budgetMax);
  log_("INFO", "Sinh " + count + " dãy; ngân sách cho phép tối đa " + budgetMax + " vé.");
  return {tickets:rows.map(r=>({id:r[0],numbers:r[4],score:r[5]})), suggestedBuy:allowed, budgetMax};
}

function markPurchased(ticketIds, drawId) {
  if (!Array.isArray(ticketIds) || !ticketIds.length) throw new Error("Chọn ít nhất một dãy đã mua.");
  const uniqueIds = [...new Set(ticketIds.map(String))];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const gen = readObjects_(ss.getSheetByName(SHEETS.GENERATED));
  const selected = new Set(uniqueIds);
  const valid = gen.filter(x => selected.has(String(x.ticket_id)));
  const cfg = getSettings_();
  const cost = Number(cfg.ticket_price_vnd || 10000);
  const budget = Number(cfg.budget_vnd || 100000);
  if (valid.length !== selected.size) throw new Error("Có dãy số không tồn tại trong danh sách đã sinh.");
  const purchases = readObjects_(ss.getSheetByName(SHEETS.PURCHASED));
  const effectiveDrawId = String(drawId || valid[0].target_draw_id || "");
  const alreadyPurchased = new Set(purchases
    .filter(p => p.status === "PURCHASED" && String(p.draw_id) === effectiveDrawId)
    .map(p => String(p.ticket_id)));
  const duplicates = valid.filter(t => alreadyPurchased.has(String(t.ticket_id)));
  if (duplicates.length) throw new Error("Một hoặc nhiều dãy đã được đánh dấu mua cho kỳ này.");
  const existingCost = purchases
    .filter(p => p.status === "PURCHASED" && String(p.draw_id) === effectiveDrawId)
    .reduce((sum,p) => sum + Number(p.cost_vnd || 0), 0);
  if (existingCost + valid.length * cost > budget) throw new Error("Vượt ngân sách đã cấu hình.");
  const purchase = ss.getSheetByName(SHEETS.PURCHASED);
  const genSheet = ss.getSheetByName(SHEETS.GENERATED);
  const map = new Map();
  gen.forEach((x,i)=>map.set(String(x.ticket_id),i+2));
  const rows = [];
  valid.forEach(t => {
    rows.push(["P"+Utilities.getUuid().slice(0,8),new Date(),new Date(),effectiveDrawId,cost,"PURCHASED"]);
    genSheet.getRange(map.get(String(t.ticket_id)),7).setValue(true);
  });
  if (rows.length) purchase.getRange(purchase.getLastRow()+1,1,rows.length,6).setValues(rows.map((r,i)=>[r[0],valid[i].ticket_id,r[2],r[3],r[4],r[5]]));
  return {ok:true,count:rows.length,totalCost:rows.length*cost};
}

function addDraw(draw) {
  if (!draw || !draw.drawId || !draw.date || !Array.isArray(draw.numbers)) throw new Error("Thiếu mã kỳ, ngày quay hoặc 6 số.");
  const nums = draw.numbers.map(Number).sort((a,b)=>a-b);
  validateSix_(nums);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEETS.DRAWS);
  const all = readObjects_(sh);
  if (all.some(r=>String(r.draw_id)===String(draw.drawId))) throw new Error("Mã kỳ quay đã tồn tại.");
  const previousDrawId = all.length ? String(all[all.length-1].draw_id) : "";
  sh.appendRow([String(draw.drawId),new Date(draw.date),...nums,draw.source || "MANUAL",new Date()]);
  const targetAlias = previousDrawId ? "NEXT_AFTER_" + previousDrawId : "UNSPECIFIED";
  const result = checkDraw_(String(draw.drawId), nums, targetAlias);
  log_("INFO","Đã lưu kết quả kỳ " + draw.drawId);
  return {ok:true,checked:result};
}

function checkDraw_(drawId, winningNumbers, targetAlias) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const gen = readObjects_(ss.getSheetByName(SHEETS.GENERATED));
  const purchases = readObjects_(ss.getSheetByName(SHEETS.PURCHASED));
  const purchasedIds = new Set(purchases.filter(p=>
    (String(p.draw_id)===drawId || (targetAlias && String(p.draw_id)===targetAlias)) &&
    p.status==="PURCHASED"
  ).map(p=>String(p.ticket_id)));
  const sh = ss.getSheetByName(SHEETS.RESULTS);
  const existing = readObjects_(sh);
  const existingKeys = new Set(existing.map(r=>String(r.ticket_id)+"|"+String(r.draw_id)));
  const rows = [];
  gen.filter(t=>purchasedIds.has(String(t.ticket_id))).forEach(t=>{
    const key = String(t.ticket_id)+"|"+drawId;
    if (existingKeys.has(key)) return;
    const nums = String(t.numbers).split("-").map(Number);
    const matched = nums.filter(n=>winningNumbers.includes(n));
    const count = matched.length;
    const tier = count===6?"JACKPOT":count===5?"FIRST":count===4?"SECOND":count===3?"THIRD":"NO_PRIZE";
    rows.push(["R"+Utilities.getUuid().slice(0,8),t.ticket_id,drawId,count,matched.join("-"),tier,new Date()]);
  });
  if (rows.length) sh.getRange(sh.getLastRow()+1,1,rows.length,7).setValues(rows);
  return {checked:rows.length,results:rows.map(r=>({ticketId:r[1],matches:r[3],tier:r[5]}))};
}

function importDrawsCsv(csvText) {
  const rows = Utilities.parseCsv(csvText);
  if (rows.length < 2) throw new Error("CSV không có dữ liệu.");
  let imported=0, skipped=0;
  const errors=[];
  rows.slice(1).forEach((r,index)=>{
    const line=index+2;
    if (r.length < 8) {
      skipped++;
      errors.push({line,message:"Thiếu dữ liệu; cần đủ 8 cột."});
      return;
    }
    try {
      addDraw({drawId:r[0],date:r[1],numbers:r.slice(2,8).map(Number),source:"CSV"});
      imported++;
    } catch(e) {
      skipped++;
      errors.push({line,message:String(e && e.message ? e.message : e)});
    }
  });
  return {imported,skipped,errors};
}

function exportExcel() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const blob = DriveApp.getFileById(ss.getId()).getBlob().getAs(MimeType.MICROSOFT_EXCEL);
  const name = "Vietlott_645_Backup_" + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd_HHmm") + ".xlsx";
  const file = DriveApp.createFile(blob.setName(name));
  return {name:file.getName(),url:file.getUrl()};
}

function setSetting(key,value) {
  const allowed = ["budget_vnd","ticket_price_vnd","auto_source_url"];
  if (!allowed.includes(key)) throw new Error("Thiết lập không được hỗ trợ.");
  if (key === "auto_source_url") validateHttpsUrl_(value);
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.SETTINGS);
  const values = sh.getDataRange().getValues();
  for (let i=1;i<values.length;i++) if (String(values[i][0])===key) {
    sh.getRange(i+1,2).setValue(value); return {ok:true};
  }
  sh.appendRow([key,value]); return {ok:true};
}

// Adapter tự động: chỉ bật khi người dùng cấu hình một API JSON đáng tin cậy.
// JSON mong đợi: {draws:[{drawId,date,numbers:[1,2,3,4,5,6]}]}
function syncConfiguredSource() {
  const url = String(getSettings_().auto_source_url || "").trim();
  if (!url) {
    log_("WARN","Chưa cấu hình nguồn API kết quả; tự động đồng bộ đang tắt.");
    return {ok:false,message:"Chưa cấu hình nguồn API. V1 dùng nhập tay/CSV để tránh lấy sai dữ liệu."};
  }
  validateHttpsUrl_(url);
  const response = UrlFetchApp.fetch(url,{muteHttpExceptions:true,followRedirects:true});
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) throw new Error("Nguồn dữ liệu trả HTTP " + response.getResponseCode());
  const payload = JSON.parse(response.getContentText());
  if (!payload || !Array.isArray(payload.draws)) throw new Error("JSON nguồn không đúng định dạng.");
  let imported=0;
  payload.draws.forEach(d=>{
    try { addDraw({drawId:d.drawId,date:d.date,numbers:d.numbers,source:url}); imported++; } catch(e) {}
  });
  const sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.SETTINGS);
  const vals=sh.getDataRange().getValues();
  for(let i=1;i<vals.length;i++) if(vals[i][0]==="last_sync_at") sh.getRange(i+1,2).setValue(new Date());
  return {ok:true,imported};
}

function installDailySyncTrigger() {
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==="syncConfiguredSource").forEach(t=>ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("syncConfiguredSource").timeBased().everyDays(1).atHour(21).create();
  return {ok:true,message:"Đã cài trigger kiểm tra hằng ngày khoảng 21:00; nguồn API cần được cấu hình trước."};
}

function getSettings_() {
  const sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.SETTINGS);
  const out={};
  if (!sh || sh.getLastRow()<2) return out;
  sh.getRange(2,1,sh.getLastRow()-1,2).getValues().forEach(r=>out[String(r[0])]=r[1]);
  return out;
}
function validateHttpsUrl_(value) {
  const url = String(value || "").trim();
  if (!url) return;
  if (!/^https:/i.test(url)) {
    throw new Error("Nguồn dữ liệu phải dùng HTTPS.");
  }
  const match = /^https:\/\/([^\/?#]+)(?:[\/?#]|$)/i.exec(url);
  if (!match || !match[1] || match[1].includes("@") || /\s/.test(match[1])) {
    throw new Error("URL nguồn dữ liệu không hợp lệ hoặc chứa thông tin đăng nhập.");
  }
}
function readObjects_(sh) {
  if (!sh || sh.getLastRow()<2) return [];
  const values=sh.getDataRange().getValues();
  const headers=values.shift();
  return values.filter(r=>r.some(v=>v!=="")).map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]])));
}
function sampleSix_() {
  const a=Array.from({length:45},(_,i)=>i+1);
  for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  return a.slice(0,6).sort((x,y)=>x-y);
}
function distributionScore_(nums) {
  const odd=nums.filter(n=>n%2).length;
  const low=nums.filter(n=>n<=22).length;
  const sum=nums.reduce((a,b)=>a+b,0);
  const consecutive=nums.slice(1).filter((n,i)=>n-nums[i]===1).length;
  // Heuristic for diversity only; it does NOT increase draw probability.
  return 10 - Math.abs(odd-3)*0.7 - Math.abs(low-3)*0.7 - Math.abs(sum-138)/45 - consecutive*0.35;
}
function intersectionCount_(a,b){return a.filter(n=>b.includes(n)).length;}
function validateSix_(nums) {
  if(nums.length!==6 || nums.some(n=>!Number.isInteger(n)||n<1||n>45) || new Set(nums).size!==6) throw new Error("Cần đúng 6 số nguyên khác nhau trong khoảng 1–45.");
}
function log_(level,message) {
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  const sh=ss && ss.getSheetByName(SHEETS.LOG);
  if(sh) sh.appendRow([new Date(),level,message]);
}
