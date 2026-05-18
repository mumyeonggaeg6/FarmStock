import { maybeApplyEvent } from "./events.js";

const START_CASH = 10_000_000;
const STORAGE_KEY = "agri-stock-save-v2";
const LEGACY_KEYS = ["agri-stock-save-v1", "farmstock-save-v1"];
const AUTO_INTERVAL_MS = 2800;

let data = null;
let dates = [];
let dayIndex = 0;
let multipliers = {};
let prevPrices = {};
let selectedId = null;
let chart = null;
let allocChart = null;
let currentView = "market";
let daysPlayed = 0;

const state = {
  cash: START_CASH,
  holdings: {},
  events: [],
  trades: [],
  profile: { nickname: "농부 투자자" },
};

const $ = (id) => document.getElementById(id);

function formatWon(n) {
  return Math.round(n).toLocaleString("ko-KR") + "원";
}

function formatNum(n) {
  return Math.round(n).toLocaleString("ko-KR");
}

function holdingOf(symId) {
  return state.holdings[symId];
}

function formatDate(ymd) {
  if (!ymd || ymd.length !== 8) return "—";
  return `${ymd.slice(0, 4)}.${ymd.slice(4, 6)}.${ymd.slice(6, 8)}`;
}

function buildDateIndex(history) {
  const set = new Set();
  for (const series of Object.values(history)) {
    for (const pt of series) set.add(pt.date);
  }
  return [...set].sort();
}

function basePriceAt(symId, date) {
  const series = data.history[symId];
  if (!series?.length) return null;
  let last = series[0].price;
  for (const pt of series) {
    if (pt.date > date) break;
    last = pt.price;
    if (pt.date === date) return pt.price;
  }
  return last;
}

function currentPrice(symId) {
  const base = basePriceAt(symId, dates[dayIndex]);
  if (base == null) return null;
  return Math.round(base * (multipliers[symId] ?? 1));
}

function allSymbols() {
  return data.symbols;
}

function save() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      cash: state.cash,
      holdings: state.holdings,
      dayIndex,
      multipliers,
      events: state.events.slice(0, 50),
      trades: state.trades.slice(0, 120),
      profile: state.profile,
      daysPlayed,
    }),
  );
}

function loadSave() {
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      for (const key of LEGACY_KEYS) {
        raw = localStorage.getItem(key);
        if (raw) break;
      }
    }
    if (!raw) return false;
    const s = JSON.parse(raw);
    state.cash = s.cash ?? START_CASH;
    state.holdings = s.holdings ?? {};
    dayIndex = s.dayIndex ?? 0;
    multipliers = s.multipliers ?? {};
    state.events = s.events ?? [];
    state.trades = s.trades ?? [];
    state.profile = s.profile ?? { nickname: "농부 투자자" };
    daysPlayed = s.daysPlayed ?? dayIndex;
    return true;
  } catch {
    return false;
  }
}

function resetGame() {
  if (!confirm("진행 상황을 초기화하고 처음부터 시작할까요?")) return;
  localStorage.removeItem(STORAGE_KEY);
  for (const key of LEGACY_KEYS) localStorage.removeItem(key);
  state.cash = START_CASH;
  state.holdings = {};
  state.events = [];
  state.trades = [];
  multipliers = {};
  daysPlayed = 0;
  dayIndex = Math.floor(dates.length * 0.35);
  prevPrices = {};
  initPricesSnapshot();
  pushEvent({
    title: "시뮬레이션 시작",
    detail: "KAMIS 공공데이터 소매가에 AI 랜덤 이벤트가 가미됩니다.",
    impact: 0,
    at: Date.now(),
  });
  render();
}

function initPricesSnapshot() {
  prevPrices = {};
  for (const sym of allSymbols()) {
    prevPrices[sym.id] = currentPrice(sym.id);
  }
}

function portfolioEquity() {
  let eq = 0;
  for (const [id, h] of Object.entries(state.holdings)) {
    const p = currentPrice(id);
    if (p != null) eq += p * h.qty;
  }
  return eq;
}

function totalAssets() {
  return state.cash + portfolioEquity();
}

function advanceDay() {
  if (dayIndex >= dates.length - 1) {
    pushEvent({
      title: "시뮬레이션 종료",
      detail: `공공데이터 기간(${formatDate(dates[0])} ~ ${formatDate(dates.at(-1))})이 끝났습니다. 초기화 후 다시 플레이하세요.`,
      impact: 0,
      at: Date.now(),
    });
    render();
    return;
  }

  const snapshot = {};
  for (const sym of allSymbols()) {
    snapshot[sym.id] = currentPrice(sym.id);
  }

  dayIndex += 1;
  daysPlayed += 1;
  const { multipliers: nextMul, log } = maybeApplyEvent(allSymbols(), multipliers, 0.58);
  multipliers = nextMul;
  if (log) pushEvent(log);

  prevPrices = snapshot;
  save();
  render();
}

function pushEvent(log) {
  state.events.unshift(log);
  if (state.events.length > 40) state.events.pop();
}

let autoTimer = null;

function setAuto(on) {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
  if (on) {
    autoTimer = setInterval(() => {
      if (dayIndex < dates.length - 1) advanceDay();
      else {
        $("auto-mode").checked = false;
        setAuto(false);
      }
    }, AUTO_INTERVAL_MS);
  }
}

function openTrade(sym, side) {
  const price = currentPrice(sym.id);
  if (price == null) return;

  $("dialog-title").textContent = side === "buy" ? "매수" : "매도";
  $("dialog-product").textContent = `${sym.name} (${sym.variety}) · ${sym.ticker}`;
  $("dialog-price").textContent = price.toLocaleString("ko-KR");
  $("dialog-unit").textContent = `/ ${sym.unit}`;
  const hold = holdingOf(sym.id);
  const holdEl = $("dialog-holding");
  if (hold?.qty) {
    holdEl.hidden = false;
    holdEl.textContent = `보유 ${formatNum(hold.qty)} ${sym.unit} · 매수 평균 ${formatWon(hold.avgCost)}`;
    if (side === "sell") $("trade-qty").max = hold.qty;
    else $("trade-qty").removeAttribute("max");
  } else {
    holdEl.hidden = true;
    holdEl.textContent = "";
    $("trade-qty").removeAttribute("max");
  }
  $("trade-qty").value = 1;
  $("dialog-total").textContent = price.toLocaleString("ko-KR");
  $("dialog-submit").textContent = side === "buy" ? "매수하기" : "매도하기";
  $("dialog-submit").dataset.side = side;
  $("dialog-submit").dataset.symId = sym.id;

  $("trade-dialog").showModal();

  const updateTotal = () => {
    const q = Math.max(1, parseInt($("trade-qty").value, 10) || 1);
    $("dialog-total").textContent = (price * q).toLocaleString("ko-KR");
  };
  $("trade-qty").oninput = updateTotal;
}

function executeTrade(symId, side, qty) {
  const sym = allSymbols().find((s) => s.id === symId);
  const price = currentPrice(symId);
  if (!sym || price == null || qty < 1) return false;

  const total = price * qty;
  const date = dates[dayIndex];

  if (side === "buy") {
    if (total > state.cash) {
      alert("현금이 부족합니다.");
      return false;
    }
    state.cash -= total;
    const h = state.holdings[symId] ?? { qty: 0, avgCost: 0 };
    const newQty = h.qty + qty;
    h.avgCost = (h.avgCost * h.qty + total) / newQty;
    h.qty = newQty;
    state.holdings[symId] = h;
  } else {
    const h = state.holdings[symId];
    if (!h || h.qty < qty) {
      alert("보유 수량이 부족합니다.");
      return false;
    }
    h.qty -= qty;
    state.cash += total;
    if (h.qty <= 0) delete state.holdings[symId];
  }

  state.trades.unshift({
    side,
    symId,
    name: sym.name,
    qty,
    price,
    total,
    date,
    at: Date.now(),
  });
  if (state.trades.length > 100) state.trades.pop();
  save();
  render();
  return true;
}

function renderStats() {
  const equity = portfolioEquity();
  const total = state.cash + equity;
  const pnl = ((total - START_CASH) / START_CASH) * 100;

  $("stat-date").textContent = formatDate(dates[dayIndex]);
  $("stat-cash").textContent = formatWon(state.cash);
  $("stat-equity").textContent = formatWon(equity);
  $("stat-total").textContent = formatWon(total);

  const pnlEl = $("stat-pnl");
  pnlEl.textContent = `${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}%`;
  pnlEl.className = `stat-value mono ${pnl >= 0 ? "up" : "down"}`;
}

function renderMarket() {
  const q = ($("search").value || "").trim().toLowerCase();
  const tbody = $("market-body");
  tbody.innerHTML = "";

  for (const sym of allSymbols()) {
    const label = `${sym.name} ${sym.variety}`.toLowerCase();
    if (q && !label.includes(q) && !sym.ticker.toLowerCase().includes(q)) continue;

    const price = currentPrice(sym.id);
    const prev = prevPrices[sym.id] ?? price;
    const chg = prev && price ? ((price - prev) / prev) * 100 : 0;
    const mul = multipliers[sym.id] ?? 1;
    const aiActive = Math.abs(mul - 1) > 0.005;
    const hold = holdingOf(sym.id);
    const holdCell = hold?.qty
      ? `<div class="hold-qty mono">${formatNum(hold.qty)}</div>
         <div class="hold-cost">매수 ${formatNum(hold.avgCost)}원</div>`
      : "—";

    const tr = document.createElement("tr");
    if (sym.id === selectedId) tr.classList.add("selected");
    if (hold?.qty) tr.classList.add("has-holding");
    tr.innerHTML = `
      <td>
        <div class="sym-name">${sym.name}</div>
        <div class="sym-sub">${sym.ticker} · ${sym.variety}</div>
      </td>
      <td class="mono">${price != null ? price.toLocaleString("ko-KR") : "—"}</td>
      <td class="chg ${chg >= 0 ? "up" : "down"}">${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%</td>
      <td class="hold-cell">${holdCell}</td>
      <td>${aiActive ? `<span class="ai-badge">×${mul.toFixed(2)}</span>` : "—"}</td>
      <td class="trade-btns">
        <button type="button" class="btn btn-sm btn-buy" data-buy="${sym.id}">매수</button>
        <button type="button" class="btn btn-sm btn-sell" data-sell="${sym.id}">매도</button>
      </td>
    `;

    tr.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      selectedId = sym.id;
      renderChart();
      renderMarket();
    });

    tr.querySelector("[data-buy]").addEventListener("click", (e) => {
      e.stopPropagation();
      selectedId = sym.id;
      openTrade(sym, "buy");
    });
    tr.querySelector("[data-sell]").addEventListener("click", (e) => {
      e.stopPropagation();
      selectedId = sym.id;
      openTrade(sym, "sell");
    });

    tbody.appendChild(tr);
  }
}

function holdingEntries() {
  return Object.entries(state.holdings).filter(([, h]) => h.qty > 0);
}

function renderPortfolio() {
  const ul = $("portfolio-list");
  const entries = holdingEntries();
  if (!entries.length) {
    ul.innerHTML = '<li class="empty-msg">보유 종목이 없습니다. 시장에서 매수해 보세요.</li>';
    return;
  }

  ul.innerHTML = entries
    .map(([id, h]) => {
      const sym = allSymbols().find((s) => s.id === id);
      const price = currentPrice(id) ?? 0;
      const val = price * h.qty;
      const cost = h.avgCost * h.qty;
      const pnlPct = cost ? ((val - cost) / cost) * 100 : 0;
      const pnlWon = val - cost;
      const unit = sym?.unit ?? "단위";
      return `<li class="portfolio-item">
        <div class="pf-head">
          <strong>${sym?.name ?? id}</strong>
          <span class="pf-sub">${sym?.variety ?? ""} · ${sym?.ticker ?? ""}</span>
        </div>
        <dl class="pf-grid">
          <div><dt>보유량</dt><dd class="mono">${formatNum(h.qty)} ${unit}</dd></div>
          <div><dt>매수 평균가</dt><dd class="mono">${formatWon(h.avgCost)}</dd></div>
          <div><dt>매수 금액</dt><dd class="mono">${formatWon(cost)}</dd></div>
          <div><dt>현재가</dt><dd class="mono">${formatWon(price)}</dd></div>
          <div><dt>평가 금액</dt><dd class="mono">${formatWon(val)}</dd></div>
          <div><dt>평가 손익</dt><dd class="mono chg ${pnlPct >= 0 ? "up" : "down"}">${pnlWon >= 0 ? "+" : ""}${formatWon(pnlWon)} (${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(1)}%)</dd></div>
        </dl>
      </li>`;
    })
    .join("");
}

function renderMyPage() {
  const entries = holdingEntries();
  const equity = portfolioEquity();
  const total = totalAssets();
  const pnlWon = total - START_CASH;
  const pnlPct = (pnlWon / START_CASH) * 100;

  $("profile-name").textContent = state.profile.nickname || "농부 투자자";
  $("mp-start-capital").textContent = formatWon(START_CASH);
  $("mp-total").textContent = formatWon(total);
  const mpPnl = $("mp-pnl");
  mpPnl.textContent = `${pnlWon >= 0 ? "+" : ""}${formatWon(pnlWon)} (${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)}%)`;
  mpPnl.className = `mono chg ${pnlPct >= 0 ? "up" : "down"}`;
  $("mp-holdings-count").textContent = String(entries.length);
  $("mp-trade-count").textContent = String(state.trades.length);
  $("mp-days-played").textContent = `${daysPlayed}일 / ${dates.length}일`;
  $("mp-holdings-hint").textContent =
    entries.length ? `${entries.length}개 품목 보유 중` : "보유 중인 품목이 없습니다";

  const tbody = $("mypage-holdings-body");
  if (!entries.length) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="empty-cell">보유 종목이 없습니다. 시장 탭에서 매수하세요.</td></tr>';
  } else {
    tbody.innerHTML = entries
      .map(([id, h]) => {
        const sym = allSymbols().find((s) => s.id === id);
        const price = currentPrice(id) ?? 0;
        const val = price * h.qty;
        const cost = h.avgCost * h.qty;
        const pnl = val - cost;
        const pnlPctRow = cost ? (pnl / cost) * 100 : 0;
        const unit = sym?.unit ?? "";
        return `<tr>
          <td>
            <div class="sym-name">${sym?.name ?? id}</div>
            <div class="sym-sub">${sym?.ticker ?? ""} · ${sym?.variety ?? ""}</div>
          </td>
          <td class="mono">${formatNum(h.qty)} ${unit}</td>
          <td class="mono">${formatWon(h.avgCost)}</td>
          <td class="mono">${formatWon(price)}</td>
          <td class="mono">${formatWon(val)}</td>
          <td class="mono chg ${pnl >= 0 ? "up" : "down"}">${pnl >= 0 ? "+" : ""}${formatWon(pnl)}<br><small>(${pnlPctRow >= 0 ? "+" : ""}${pnlPctRow.toFixed(1)}%)</small></td>
          <td>
            <button type="button" class="btn btn-sm btn-sell" data-quick-sell="${id}">매도</button>
          </td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll("[data-quick-sell]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sym = allSymbols().find((s) => s.id === btn.dataset.quickSell);
        if (sym) {
          setView("market");
          openTrade(sym, "sell");
        }
      });
    });
  }

  renderAllocationChart(entries);
}

function renderAllocationChart(entries) {
  const ctx = $("allocation-chart")?.getContext("2d");
  if (!ctx) return;

  const byCat = {};
  for (const [id, h] of entries) {
    const sym = allSymbols().find((s) => s.id === id);
    const cat = sym?.category ?? "기타";
    const val = (currentPrice(id) ?? 0) * h.qty;
    byCat[cat] = (byCat[cat] ?? 0) + val;
  }

  const labels = Object.keys(byCat);
  const values = Object.values(byCat);

  if (allocChart) allocChart.destroy();

  if (!labels.length) {
    allocChart = new Chart(ctx, {
      type: "doughnut",
      data: { labels: ["보유 없음"], datasets: [{ data: [1], backgroundColor: ["#2a3d34"] }] },
      options: { plugins: { legend: { labels: { color: "#8aa396" } } } },
    });
    return;
  }

  const colors = {
    농산: "#3dd68c",
    축산: "#e6b450",
    수산: "#6eb5ff",
    곡물: "#c9a0ff",
    기타: "#8aa396",
  };

  allocChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: labels.map((l) => colors[l] ?? colors.기타),
          borderWidth: 0,
        },
      ],
    },
    options: {
      plugins: {
        legend: { position: "bottom", labels: { color: "#8aa396", font: { family: "Noto Sans KR" } } },
      },
    },
  });
}

function renderEvents() {
  const ul = $("event-log");
  if (!state.events.length) {
    ul.innerHTML = '<li class="empty-msg">AI 브리핑이 여기 표시됩니다.</li>';
    return;
  }
  ul.innerHTML = state.events
    .map((e) => {
      const cls = e.impact > 0 ? "up" : e.impact < 0 ? "down" : "";
      return `<li>
        <div class="evt-time">${new Date(e.at).toLocaleTimeString("ko-KR")}</div>
        <strong>${e.title}</strong>
        <div class="evt-impact ${cls}">${e.detail}</div>
      </li>`;
    })
    .join("");
}

function renderTrades() {
  const ul = $("trade-log");
  if (!state.trades.length) {
    ul.innerHTML = '<li class="empty-msg">거래 내역이 없습니다.</li>';
    return;
  }
  ul.innerHTML = state.trades
    .map((t) => {
      const side = t.side === "buy" ? "매수" : "매도";
      const unitPrice = t.price ?? (t.qty ? Math.round(t.total / t.qty) : 0);
      return `<li class="${t.side}">
        <span>${formatDate(t.date)}</span>
        <strong>${side}</strong> ${t.name} ${t.qty}단위 @${formatNum(unitPrice)}원 · ${formatWon(t.total)}
      </li>`;
    })
    .join("");
}

function renderChart() {
  if (!selectedId) {
    const first = allSymbols()[0];
    if (first) selectedId = first.id;
  }
  const sym = allSymbols().find((s) => s.id === selectedId);
  if (!sym) return;

  $("chart-title").textContent = `${sym.name} (${sym.variety})`;
  $("chart-meta").textContent = `${sym.ticker} · ${sym.category}`;

  const series = data.history[sym.id] || [];
  const endIdx = dates.indexOf(dates[dayIndex]);
  const slice = series.filter((pt) => dates.indexOf(pt.date) <= endIdx).slice(-60);

  const labels = slice.map((pt) => formatDate(pt.date));
  const publicPrices = slice.map((pt) => pt.price);
  const simPrices = slice.map((pt) => Math.round(pt.price * (multipliers[sym.id] ?? 1)));

  const ctx = $("price-chart").getContext("2d");
  if (chart) chart.destroy();

  chart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "공공데이터(소매)",
          data: publicPrices,
          borderColor: "rgba(138, 163, 150, 0.9)",
          backgroundColor: "transparent",
          borderDash: [4, 4],
          tension: 0.25,
          pointRadius: 0,
        },
        {
          label: "시뮬레이션 가격",
          data: simPrices,
          borderColor: "#3dd68c",
          backgroundColor: "rgba(61, 214, 140, 0.08)",
          fill: true,
          tension: 0.25,
          pointRadius: 2,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: "#8aa396", font: { family: "Noto Sans KR" } } },
      },
      scales: {
        x: { ticks: { color: "#8aa396", maxTicksLimit: 8 }, grid: { color: "rgba(42,61,52,0.4)" } },
        y: { ticks: { color: "#8aa396" }, grid: { color: "rgba(42,61,52,0.4)" } },
      },
    },
  });
}

function setView(view) {
  currentView = view;
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  $("view-market").classList.toggle("active", view === "market");
  $("view-mypage").classList.toggle("active", view === "mypage");
  if (view === "mypage") renderMyPage();
}

function editNickname() {
  const name = prompt("닉네임을 입력하세요", state.profile.nickname || "농부 투자자");
  if (name?.trim()) {
    state.profile.nickname = name.trim().slice(0, 20);
    save();
    renderMyPage();
  }
}

function render() {
  renderStats();
  renderMarket();
  renderPortfolio();
  renderEvents();
  renderTrades();
  renderChart();
  if (currentView === "mypage") renderMyPage();
}

async function loadMarketData() {
  const res = await fetch("./data/market_history.json");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function bindUi() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });

  $("btn-next-day").addEventListener("click", advanceDay);
  $("btn-reset").addEventListener("click", resetGame);
  $("btn-edit-name").addEventListener("click", editNickname);
  $("search").addEventListener("input", renderMarket);
  $("auto-mode").addEventListener("change", (e) => setAuto(e.target.checked));

  $("dialog-close").addEventListener("click", () => $("trade-dialog").close());
  $("dialog-cancel").addEventListener("click", () => $("trade-dialog").close());

  $("trade-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const side = $("dialog-submit").dataset.side;
    const symId = $("dialog-submit").dataset.symId;
    const qty = parseInt($("trade-qty").value, 10) || 1;
    if (executeTrade(symId, side, qty)) $("trade-dialog").close();
  });
}

async function init() {
  bindUi();
  try {
    data = await loadMarketData();
    if (!data?.symbols?.length || !data?.history) {
      throw new Error("market data invalid");
    }
  } catch (e) {
    $("data-source").textContent =
      "데이터를 불러오지 못했습니다. scripts/preprocess.py 실행 후 새로고침하세요.";
    console.error(e);
    return;
  }

  dates = buildDateIndex(data.history);
  for (const sym of allSymbols()) {
    multipliers[sym.id] = multipliers[sym.id] ?? 1;
  }

  const loaded = loadSave();
  if (!loaded) {
    dayIndex = Math.floor(dates.length * 0.35);
    daysPlayed = 0;
    pushEvent({
      title: "시뮬레이션 시작",
      detail: "KAMIS 공공데이터 소매가 + AI 랜덤 이벤트로 가격이 변동합니다.",
      impact: 0,
      at: Date.now(),
    });
  }

  initPricesSnapshot();
  $("data-source").textContent = data.source;
  render();
}

init();
