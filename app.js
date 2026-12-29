import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
let lastTickets = [];

const status = (message) => {
  document.getElementById("status").textContent = message || "";
};

window.show = (id, button) => {
  document.querySelectorAll(".section").forEach((element) => element.classList.remove("active"));
  document.getElementById(id).classList.add("active");
  document.querySelectorAll(".nav button").forEach((element) => element.classList.remove("active"));
  button.classList.add("active");
};

window.generate = async () => {
  const count = Math.max(1, Math.min(10, Number(document.getElementById("count").value) || 1));
  status("Đang sinh dãy...");
  try {
    const settings = await getSettings();
    const budget = Number(settings.budget_vnd || 100000);
    const price = Number(settings.ticket_price_vnd || 10000);
    const budgetMax = Math.max(0, Math.min(10, Math.floor(budget / price)));

    const candidates = [];
    const seen = new Set();
    while (candidates.length < Math.max(300, count * 100)) {
      const nums = sampleSix();
      const key = nums.join("-");
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ nums, score: distributionScore(nums) });
    }
    candidates.sort((a, b) => b.score - a.score);

    const selected = [];
    while (selected.length < count && candidates.length) {
      let bestIndex = 0;
      let bestValue = -Infinity;
      candidates.forEach((candidate, index) => {
        const overlapPenalty = selected.reduce(
          (sum, chosen) => sum + intersectionCount(candidate.nums, chosen.nums) ** 2,
          0
        );
        const value = candidate.score - overlapPenalty * 1.8;
        if (value > bestValue) {
          bestValue = value;
          bestIndex = index;
        }
      });
      selected.push(candidates.splice(bestIndex, 1)[0]);
    }

    const rows = selected.map((item) => ({
      ticket_id: `T${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`,
      target_draw_id: "UNSPECIFIED",
      algorithm: "RANDOM_DIVERSE_V1",
      numbers: item.nums.join("-"),
      score: Number(item.score.toFixed(3)),
      purchased: false,
      notes: "Portfolio diversity heuristic; not predictive"
    }));
    const { error } = await supabase.from("generated_tickets").insert(rows);
    if (error) throw error;

    lastTickets = rows;
    document.getElementById("generated").innerHTML = rows.map((ticket, index) => `
      <div class="ticket">
        <label style="margin:0">
          <input type="checkbox" class="buyCheck" value="${escapeHtml(ticket.ticket_id)}"
            style="width:auto" ${index >= budgetMax ? "disabled" : ""}>
          Dãy ${index + 1}${index >= budgetMax ? " (vượt ngân sách)" : ""}
        </label>
        <div class="balls">${ticket.numbers.split("-").map((number) => `<span class="ball">${number.padStart(2, "0")}</span>`).join("")}</div>
      </div>
    `).join("");
    document.getElementById("buyActions").style.display = "flex";
    status(`Đã lưu ${rows.length} dãy. Ngân sách cho phép tối đa ${budgetMax} vé.`);
    await refresh();
  } catch (error) {
    status(`Lỗi: ${error.message}`);
  }
};

window.savePurchases = async () => {
  const ids = [...document.querySelectorAll(".buyCheck:checked")].map((input) => input.value);
  if (!ids.length) {
    status("Bạn chưa chọn dãy nào.");
    return;
  }
  status("Đang ghi nhận vé...");
  try {
    const settings = await getSettings();
    const cost = Number(settings.ticket_price_vnd || 10000);
    const budget = Number(settings.budget_vnd || 100000);
    const { data: existing, error: existingError } = await supabase
      .from("purchased_tickets")
      .select("ticket_id,cost_vnd")
      .eq("status", "PURCHASED");
    if (existingError) throw existingError;
    const existingIds = new Set(existing.map((item) => item.ticket_id));
    const duplicates = ids.filter((id) => existingIds.has(id));
    if (duplicates.length) throw new Error("Một hoặc nhiều dãy đã được đánh dấu mua.");
    const alreadyCost = existing.reduce((sum, item) => sum + Number(item.cost_vnd || 0), 0);
    if (alreadyCost + ids.length * cost > budget) throw new Error("Vượt ngân sách đã cấu hình.");

    const rows = ids.map((ticketId) => ({
      purchase_id: `P${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`,
      ticket_id: ticketId,
      draw_id: "UNSPECIFIED",
      cost_vnd: cost,
      status: "PURCHASED"
    }));
    const { error } = await supabase.from("purchased_tickets").insert(rows);
    if (error) throw error;
    const { error: updateError } = await supabase
      .from("generated_tickets")
      .update({ purchased: true })
      .in("ticket_id", ids);
    if (updateError) throw updateError;
    status(`Đã ghi nhận ${rows.length} vé, tổng ${(rows.length * cost).toLocaleString("vi-VN")}đ.`);
    await refresh();
  } catch (error) {
    status(`Lỗi: ${error.message}`);
  }
};

window.addDraw = async () => {
  const drawId = document.getElementById("drawId").value.trim();
  const drawDate = document.getElementById("drawDate").value;
  const numbers = document.getElementById("drawNumbers").value
    .split(/[,\\s-]+/)
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => a - b);
  if (!drawId || !drawDate || numbers.length !== 6) {
    status("Thiếu mã kỳ, ngày quay hoặc 6 số.");
    return;
  }
  if (numbers.some((number) => !Number.isInteger(number) || number < 1 || number > 45) || new Set(numbers).size !== 6) {
    status("Cần đúng 6 số nguyên khác nhau trong khoảng 1–45.");
    return;
  }
  status("Đang lưu kết quả...");
  try {
    const { error } = await supabase.from("draw_history").insert([{
      draw_id: drawId,
      draw_date: drawDate,
      n1: numbers[0], n2: numbers[1], n3: numbers[2],
      n4: numbers[3], n5: numbers[4], n6: numbers[5],
      source: "MANUAL"
    }]);
    if (error) throw error;
    await checkDraw(drawId, numbers);
    status("Đã lưu kết quả.");
    await refresh();
  } catch (error) {
    status(`Lỗi: ${error.message}`);
  }
};

window.saveSettings = async () => {
  status("Đang lưu cấu hình...");
  try {
    const values = [
      ["budget_vnd", document.getElementById("budgetInput").value],
      ["ticket_price_vnd", document.getElementById("priceInput").value]
    ];
    const { error } = await supabase.from("settings").upsert(
      values.map(([key, value]) => ({ key, value }))
    );
    if (error) throw error;
    status("Đã lưu cấu hình.");
  } catch (error) {
    status(`Lỗi: ${error.message}`);
  }
};

async function refresh() {
  const [draws, drawCount, generated, purchased, wins, settings] = await Promise.all([
    supabase.from("draw_history").select("*").order("draw_date", { ascending: false }).limit(8),
    supabase.from("draw_history").select("draw_id", { count: "exact", head: true }),
    supabase.from("generated_tickets").select("ticket_id", { count: "exact", head: true }),
    supabase.from("purchased_tickets").select("purchase_id", { count: "exact", head: true }).neq("status", "CANCELLED"),
    supabase.from("ticket_results").select("matched_count").gte("matched_count", 3),
    getSettings()
  ]);
  for (const response of [draws, drawCount, generated, purchased, wins]) {
    if (response.error) throw response.error;
  }
  document.getElementById("drawCount").textContent = drawCount.count || 0;
  document.getElementById("generatedCount").textContent = generated.count || 0;
  document.getElementById("purchasedCount").textContent = purchased.count || 0;
  document.getElementById("prizeCount").textContent = wins.data.length;
  document.getElementById("budgetInput").value = settings.budget_vnd || 100000;
  document.getElementById("priceInput").value = settings.ticket_price_vnd || 10000;
  document.getElementById("recent").innerHTML = draws.data.length
    ? draws.data.map((draw) => `
        <div class="ticket"><b>${escapeHtml(draw.draw_id)}</b>
          <span>${[draw.n1, draw.n2, draw.n3, draw.n4, draw.n5, draw.n6].map((n) => String(n).padStart(2, "0")).join(" · ")}</span>
        </div>`).join("")
    : "Chưa có dữ liệu.";
}

async function getSettings() {
  const { data, error } = await supabase.from("settings").select("key,value");
  if (error) throw error;
  return Object.fromEntries(data.map((item) => [item.key, item.value]));
}

async function checkDraw(drawId, winningNumbers) {
  const { data: purchases, error: purchaseError } = await supabase
    .from("purchased_tickets")
    .select("ticket_id")
    .eq("draw_id", "UNSPECIFIED")
    .eq("status", "PURCHASED");
  if (purchaseError) throw purchaseError;
  const ticketIds = purchases.map((item) => item.ticket_id);
  if (!ticketIds.length) return;
  const { data: tickets, error: ticketError } = await supabase
    .from("generated_tickets")
    .select("ticket_id,numbers")
    .in("ticket_id", ticketIds);
  if (ticketError) throw ticketError;
  const rows = tickets.map((ticket) => {
    const numbers = ticket.numbers.split("-").map(Number);
    const matched = numbers.filter((number) => winningNumbers.includes(number));
    const count = matched.length;
    const tier = count === 6 ? "JACKPOT" : count === 5 ? "FIRST" : count === 4 ? "SECOND" : count === 3 ? "THIRD" : "NO_PRIZE";
    return {
      result_id: `R${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`,
      ticket_id: ticket.ticket_id,
      draw_id: drawId,
      matched_count: count,
      matched_numbers: matched.join("-"),
      prize_tier: tier
    };
  });
  const { error } = await supabase.from("ticket_results").insert(rows);
  if (error) throw error;
  await supabase.from("purchased_tickets").update({ draw_id: drawId }).eq("draw_id", "UNSPECIFIED");
}

function sampleSix() {
  const numbers = Array.from({ length: 45 }, (_, index) => index + 1);
  for (let i = numbers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
  }
  return numbers.slice(0, 6).sort((a, b) => a - b);
}

function distributionScore(numbers) {
  const odd = numbers.filter((number) => number % 2).length;
  const low = numbers.filter((number) => number <= 22).length;
  const sum = numbers.reduce((total, number) => total + number, 0);
  const consecutive = numbers.slice(1).filter((number, index) => number - numbers[index] === 1).length;
  return 10 - Math.abs(odd - 3) * 0.7 - Math.abs(low - 3) * 0.7 - Math.abs(sum - 138) / 45 - consecutive * 0.35;
}

function intersectionCount(a, b) {
  return a.filter((number) => b.includes(number)).length;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

refresh().catch((error) => status(`Lỗi tải dữ liệu: ${error.message}`));
