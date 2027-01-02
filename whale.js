const MIN_USD = 100000;
const STOP_USD = 1000000;
const CAP = 255;
const MAX_CARDS = 30;

export function infer(posSzi, side, tradeSz) {
  const trade = (side === "B" ? 1 : -1) * tradeSz;
  const prev = posSzi - trade;
  const eps = Math.max(1e-9, Math.abs(trade) * 0.02);
  if (Math.abs(posSzi) <= eps) return "close";
  if (Math.abs(prev) <= eps) return "open";
  if (Math.sign(prev) !== Math.sign(posSzi)) return "flip";
  if (Math.abs(posSzi) > Math.abs(prev) + eps) return "add";
  return "reduce";
}

export function money(n) {
  const a = Math.abs(Number(n) || 0);
  const sign = n < 0 ? "−" : "";
  if (a >= 1e9) return sign + "$" + (a / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return sign + "$" + (a / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return sign + "$" + (a / 1e3).toFixed(1) + "K";
  return sign + "$" + Math.round(a);
}

const weights = [];
const counts = { state: [], orders: [], fills: [] };

function prune(now) {
  while (weights.length && now - weights[0].t > 60000) weights.shift();
  for (const key of Object.keys(counts)) {
    const arr = counts[key];
    while (arr.length && now - arr[0] > 60000) arr.shift();
  }
}

export function allow(kind, weight, limit, now = Date.now()) {
  prune(now);
  if (counts[kind].length >= limit) return false;
  const used = weights.reduce((sum, row) => sum + row.w, 0);
  if (used + weight > CAP) return false;
  weights.push({ t: now, w: weight });
  counts[kind].push(now);
  return true;
}

function t(s) {
  return window.totumT ? window.totumT(s) : s;
}

function short(addr) {
  if (!addr) return t("с графика");
  return addr.slice(0, 6) + "…" + addr.slice(-4);
}

function clock(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function dexOf(coin) {
  return coin.includes(":") ? coin.split(":")[0] : "";
}

function perpCoin(coin) {
  return !!coin && !coin.includes("/") && !coin.startsWith("@");
}

const cards = [];
const seen = [];
const cache = new Map();
const queue = [];
let pumping = false;
let worker = null;
let watching = "";
let picked = "";
let lastFills = 0;

function listEl() {
  return document.getElementById("whList");
}

function repeats(addr, time) {
  const cut = time - 600000;
  let n = 0;
  for (const row of seen) if (row.addr === addr && row.t >= cut && row.t <= time) n += 1;
  return n;
}

function signed(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "…";
  const body = money(x);
  return x > 0 ? "+" + body : body;
}

function esc(s) {
  return String(s ?? "").replace(/&/g, "\u0026amp;").replace(/</g, "\u0026lt;").replace(/>/g, "\u0026gt;").replace(/"/g, "\u0026quot;");
}

function titleOf(card) {
  const hold = card.action === "holdL" || card.action === "holdS" || card.action === "flat";
  return hold ? actionText(card) : actionText(card) + " " + money(card.usd);
}

function actionText(card) {
  const long = card.posSide ? card.posSide === "long" : card.side === "B";
  const way = long ? t("лонг") : t("шорт");
  if (card.action === "open") return t(long ? "Открыл лонг" : "Открыл шорт");
  if (card.action === "add") return t("Добрал") + " " + way;
  if (card.action === "reduce") return t("Сократил") + " " + way;
  if (card.action === "close") return t("Закрыл") + " " + way;
  if (card.action === "flip") return t(long ? "Перевернулся в лонг" : "Перевернулся в шорт");
  if (card.action === "holdL") return t("Держит лонг");
  if (card.action === "holdS") return t("Держит шорт");
  if (card.action === "flat") return t("Позиции нет");
  return card.side === "B" ? t("Лонг") : t("Шорт");
}

function gridOf(card) {
  if (!card.addr) {
    return `<p class="wh-note">${t("Адрес с графика не сохранён. PnL появится, когда этот счёт повторит набор.")}</p>`;
  }
  const known = card.action != null;
  const nowCls = card.pnl == null ? "" : card.pnl >= 0 ? "pos" : "neg";
  const pastCls = card.realized == null ? "" : card.realized >= 0 ? "pos" : "neg";
  const flat = card.action === "flat" || (known && !(card.posUsd > 0));
  const posMain = !known ? "…" : flat ? t("Позиции нет") : money(card.posUsd);
  const posSub = !flat && card.posUsd
    ? `${t(card.posSide === "short" ? "шорт" : "лонг")}${card.lev ? ` · ${esc(card.lev)}x` : ""}${card.margin ? ` ${t(card.margin === "cross" ? "кросс" : "изолированная")}` : ""}`
    : "";
  const entryMain = card.entry || (known ? "—" : "…");
  const entrySub = card.liq
    ? `${t("ликвидация")} ${esc(card.liq)}${card.liqPct == null ? "" : ` · ${card.liqPct > 0 ? "+" : "−"}${Math.abs(card.liqPct).toFixed(1)}% ${t("от входа")}`}`
    : "";
  const roe = card.roe == null ? "" : `<small class="${card.roe >= 0 ? "pos" : "neg"}">${card.roe >= 0 ? "+" : "−"}${Math.abs(card.roe).toFixed(1)}%</small>`;
  return `<div class="wh-grid">
    <div><span>${t("Сейчас")}</span><b class="${nowCls}">${card.pnl == null ? "…" : signed(card.pnl)}</b>${roe}</div>
    <div><span>${t("Прошлый 6ч")}</span><b class="${pastCls}">${card.realized == null ? "…" : signed(card.realized)}</b></div>
    <div><span>${t("Позиция")}</span><b>${posMain}</b>${posSub ? `<small>${posSub}</small>` : ""}</div>
    <div><span>${t("вход")}</span><b>${esc(entryMain)}</b>${entrySub ? `<small>${entrySub}</small>` : ""}</div>
  </div>`;
}

function paint() {
  const root = listEl();
  if (!root) return;
  if (!cards.length) {
    root.innerHTML = `<div class="empty-state wh-empty"><b>${t("Пока тихо")}</b><p>${t("Сигналы с графика уже здесь. Крупный удар от $100 000 добавится сам.")}</p></div>`;
    return;
  }
  root.innerHTML = cards.map(card => {
    const share = card.src === "live" && card.minute > card.usd * 1.25
      ? Math.round(card.usd / card.minute * 100)
      : 0;
    const where = card.src === "live"
      ? (card.vwap ? `${t("средняя")} ${card.vwap.toPrecision(6)}` : "")
      : `${t("с графика")} ${money(card.usd)}`;
    const facts = [
      card.n ? `<span>${card.n} ${t("исполнений")}</span>` : "",
      share ? `<span>${share}% ${t("минуты")}</span>` : "",
      card.rep > 1 ? `<span>${card.rep} ${t("за 10 мин")}</span>` : "",
      card.accountPct != null ? `<span>${Math.round(card.accountPct)}% ${t("счёта")}</span>` : "",
      card.funding != null && Math.abs(card.funding) >= 1 ? `<span>${t("Фандинг")} ${signed(card.funding)}</span>` : "",
      card.stops === "none" ? `<span>${t("стоп не выставлен")}</span>` : "",
      card.stops && card.stops !== "none" ? `<span>${esc(card.stops)}</span>` : ""
    ].filter(Boolean).join("");
    const hist = picked === card.id && card.addr
      ? `<button class="btn ghost small" type="button" data-wh-hist="${esc(card.addr)}">${t("История этого адреса")}</button>`
      : "";
    const fills = picked === card.id && card.fills?.length
      ? `<div class="wh-meta wh-fills">${card.fills.map(row => `${row.side === "B" ? t("покупка") : t("продажа")} ${money(row.usd)}${row.px ? ` · ${esc(Number(row.px).toPrecision(6))}` : ""}${row.pnl ? ` · ${signed(row.pnl)}` : ""}`).join("<br>")}</div>`
      : "";
    return `<article class="wh-card ${card.side}${picked === card.id ? " on" : ""}" data-wh="${esc(card.id)}">
      <div class="wh-top"><b class="${card.side === "B" ? "pos" : "neg"}">${titleOf(card)}</b><span class="wh-addr">${esc(short(card.addr))}</span></div>
      ${gridOf(card)}
      <div class="wh-meta"><span>${where}</span><span>${clock(card.t)}</span></div>
      <div class="wh-facts">${facts}</div>
      ${hist}
      ${fills}
    </article>`;
  }).join("");
}

function upsert(card) {
  const at = cards.findIndex(row => row.id === card.id);
  if (at >= 0) cards[at] = card;
  else cards.unshift(card);
  if (cards.length > MAX_CARDS) cards.pop();
  paint();
}

async function postInfo(body, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function cached(key, ttl) {
  const row = cache.get(key);
  if (row && Date.now() - row.at < ttl) return row.data;
  return null;
}

function applyState(card, data) {
  const positions = data?.assetPositions || [];
  const hit = positions.map(row => row.position).find(row => row && (row.coin === card.coin || row.coin === card.coin.split(":").pop()));
  const szi = hit ? Number(hit.szi) : 0;
  if (!hit || Math.abs(szi) < 1e-8) {
    if (card.sz > 0) {
      card.action = "close";
      card.posSide = card.side === "B" ? "short" : "long";
    } else {
      card.action = "flat";
      card.posSide = "";
    }
    card.posUsd = 0;
    card.pnl = 0;
    card.roe = 0;
    card.entry = "";
    card.liq = "";
    card.lev = "";
    card.margin = "";
    return;
  }
  card.action = card.sz > 0 ? infer(szi, card.side, card.sz) : szi > 0 ? "holdL" : "holdS";
  card.posSide = szi > 0 ? "long" : "short";
  const account = Number(data.marginSummary?.accountValue);
  const value = Math.abs(Number(hit.positionValue));
  if (value > 0) card.posUsd = value;
  if (account > 0 && value > 0) card.accountPct = value / account * 100;
  const entry = Number(hit.entryPx);
  const liq = Number(hit.liquidationPx);
  if (entry > 0) card.entry = entry.toPrecision(6);
  const ref = card.vwap > 0 ? card.vwap : entry;
  if (liq > 0) {
    card.liq = liq.toPrecision(6);
    if (ref > 0) card.liqPct = (liq - ref) / ref * 100;
  }
  card.lev = hit.leverage?.value || "";
  card.margin = hit.leverage?.type || "";
  card.pnl = Number(hit.unrealizedPnl);
  const roe = Number(hit.returnOnEquity);
  if (Number.isFinite(roe)) card.roe = roe * 100;
  const fund = Number(hit.cumFunding?.sinceOpen);
  if (Number.isFinite(fund)) card.funding = fund;
}

function stopText(orders, coin) {
  const rows = (orders || []).filter(row => row.coin === coin || row.coin === coin.split(":").pop());
  const stops = [];
  const takes = [];
  for (const row of rows) {
    const px = Number(row.triggerPx || row.limitPx);
    if (!(px > 0)) continue;
    const kind = String(row.orderType || row.triggerCondition || "").toLowerCase();
    if (kind.includes("stop") || kind.includes("sl")) stops.push(px);
    else if (kind.includes("take") || kind.includes("tp")) takes.push(px);
    else if (row.isPositionTpsl || row.isTrigger) stops.push(px);
  }
  if (!stops.length && !takes.length) return "none";
  const bits = [];
  if (stops.length) bits.push(t("Стоп") + " " + stops[0].toPrecision(6));
  if (takes.length) bits.push(t("Тейк") + " " + takes[0].toPrecision(6));
  return bits.join(" · ");
}

async function enrich(card) {
  if (!card.addr) return;
  const dex = dexOf(card.coin);
  const key = card.addr + "|" + dex;
  let data = cached(key, 30000);
  if (!data) {
    if (!allow("state", 2, 20)) {
      card.asked = false;
      return;
    }
    try {
      const body = { type: "clearinghouseState", user: card.addr };
      if (dex) body.dex = dex;
      data = await postInfo(body);
      cache.set(key, { at: Date.now(), data });
    } catch {
      card.asked = false;
      return;
    }
  }
  applyState(card, data);
  upsert(card);
  if (card.usd >= STOP_USD) {
    const okey = "o|" + key;
    let orders = cached(okey, 30000);
    if (!orders) {
      if (allow("orders", 20, 3)) {
        const body = { type: "frontendOpenOrders", user: card.addr };
        if (dex) body.dex = dex;
        orders = await postInfo(body);
        cache.set(okey, { at: Date.now(), data: orders });
      }
    }
    if (orders) {
      card.stops = stopText(orders, card.coin);
      upsert(card);
    }
  }
}

function pump() {
  if (pumping) return;
  pumping = true;
  const step = () => {
    const job = queue.shift();
    if (!job) {
      pumping = false;
      return;
    }
    job().catch(() => {}).finally(() => setTimeout(step, 0));
  };
  step();
}

function ask(card) {
  if (card.asked) return;
  card.asked = true;
  queue.push(() => enrich(card));
  pump();
}

async function pastPnl(card) {
  if (!card?.addr || card.realized != null) return;
  const key = "f|" + card.addr + "|" + card.coin;
  let rows = cached(key, 90000);
  if (!rows) {
    if (!allow("fills", 120, 1)) return;
    rows = await postInfo({ type: "userFillsByTime", user: card.addr, startTime: Date.now() - 6 * 3600 * 1000 });
    if (!Array.isArray(rows)) rows = [];
    cache.set(key, { at: Date.now(), data: rows });
  }
  const mine = rows.filter(row => row.coin === card.coin || row.coin === card.coin.split(":").pop());
  card.realized = mine.reduce((sum, row) => sum + Number(row.closedPnl || 0), 0);
  card.fills = mine.slice(0, 8).map(row => ({
    side: row.side,
    px: row.px,
    usd: Number(row.px) * Number(row.sz),
    pnl: Number(row.closedPnl || 0),
    t: row.time
  }));
  upsert(card);
}

async function history(addr) {
  const card = cards.find(row => row.addr === addr);
  if (!card) return;
  await pastPnl(card);
  if (card.realized != null) return;
  const root = listEl();
  if (!root) return;
  const note = document.createElement("p");
  note.className = "muted small wh-err";
  note.textContent = t("Лимит ленты, история чуть позже");
  root.prepend(note);
}

function onChart(raw) {
  if (!raw || raw.coin !== watching || !(Number(raw.usd) > 0)) return;
  const side = raw.side === "A" ? "A" : "B";
  const addr = raw.addr || "";
  const when = Number(raw.t);
  if (addr) {
    for (let i = cards.length - 1; i >= 0; i--) {
      const row = cards[i];
      if (row.addr || row.side !== side) continue;
      if (Math.abs(row.t - when) < 3000 && Math.abs(row.usd - Number(raw.usd)) <= Math.max(1, Number(raw.usd) * 0.08)) cards.splice(i, 1);
    }
  }
  const id = (addr || "g") + "|" + side + "|" + when;
  const prev = cards.find(row => row.id === id);
  if (prev) {
    let changed = false;
    if (raw.usd > prev.usd) {
      prev.usd = raw.usd;
      prev.n = raw.n || prev.n;
      changed = true;
    }
    if (raw.addr && !prev.addr) {
      prev.addr = raw.addr;
      ask(prev);
      changed = true;
    }
    if (changed) paint();
    return;
  }
  const card = {
    id,
    coin: raw.coin,
    addr: addr,
    side,
    usd: Number(raw.usd),
    sz: raw.sz || 0,
    n: raw.n || 1,
    vwap: raw.vwap || 0,
    t: when,
    minute: raw.minute || 0,
    src: raw.src || "chart",
    rep: addr ? repeats(addr, when) : 1
  };
  upsert(card);
  if (card.addr) ask(card);
}

function seed(coin) {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem("totum.dwh." + coin) || "[]"); } catch {}
  for (const row of saved) {
    onChart({ coin, side: row.side, usd: row.usd, n: row.n, t: row.t > 1e12 ? row.t : row.t * 1000, src: "chart" });
  }
  for (const row of window.__totumWhaleSnap || []) {
    if (row.coin === coin) onChart({ ...row, src: "chart" });
  }
}

function onCard(raw) {
  if (raw.coin !== watching || !(raw.usd >= MIN_USD)) return;
  seen.push({ addr: raw.addr, t: raw.t });
  while (seen.length && seen[0].t < raw.t - 600000) seen.shift();
  const card = {
    id: raw.addr + "|" + raw.side + "|" + raw.t,
    coin: raw.coin,
    addr: raw.addr,
    side: raw.side,
    usd: raw.usd,
    sz: raw.sz,
    n: raw.n,
    vwap: raw.vwap,
    t: raw.t,
    minute: raw.minute,
    src: "live",
    rep: repeats(raw.addr, raw.t)
  };
  upsert(card);
  ask(card);
}

function note(text, bad) {
  const root = listEl();
  if (!root || cards.length) return;
  root.innerHTML = `<div class="empty-state wh-empty"><b class="${bad ? "wh-err" : ""}">${text}</b></div>`;
}

function active() {
  return !!document.getElementById("sidePanel")?.classList.contains("show-whales") && !document.hidden;
}

function coinNow() {
  return document.documentElement.dataset.hlCoin || "";
}

function ensureWorker() {
  if (worker) return;
  worker = new Worker("whale-worker.js?v=1798801000");
  worker.onmessage = (ev) => {
    const msg = ev.data || {};
    if (msg.type === "card") onCard(msg);
    if (msg.type === "status" && msg.state === "bad") note(t("Эта пара не отдаёт ленту сделок"), true);
    if (msg.type === "status" && msg.state === "wait") note(t("Лента китов переподключается"), false);
  };
  worker.onerror = () => note(t("Лента китов переподключается"), false);
}

function sync() {
  if (!active()) {
    watching = "";
    worker?.postMessage({ type: "stop" });
    return;
  }
  const coin = coinNow();
  if (!perpCoin(coin)) {
    watching = "";
    worker?.postMessage({ type: "stop" });
    cards.length = 0;
    note(t("Киты считаются по фьючерсам"), false);
    return;
  }
  if (coin === watching) return;
  watching = coin;
  cards.length = 0;
  seen.length = 0;
  picked = "";
  seed(coin);
  if (!cards.length) paint();
  ensureWorker();
  worker.postMessage({ type: "watch", coin });
}

function setWhales(side, jump, on) {
  side.classList.toggle("show-whales", on);
  document.body.classList.toggle("wh-on", on);
  if (on) side.classList.remove("show-trades");
  jump?.classList.toggle("on", on);
  document.querySelectorAll(".side-tabs [data-side]").forEach(btn => {
    if (on) btn.classList.toggle("on", btn.dataset.side === "whales");
    else if (btn.dataset.side === "whales") btn.classList.remove("on");
  });
  if (!on && !document.querySelector(".side-tabs [data-side].on")) {
    document.querySelector('.side-tabs [data-side="book"]')?.classList.add("on");
  }
}

function boot() {
  const list = listEl();
  const side = document.getElementById("sidePanel");
  if (!list || !side) return;
  const jump = document.getElementById("whJump");
  jump?.addEventListener("click", () => {
    const on = !side.classList.contains("show-whales");
    if (on && document.body.dataset.cp !== "chart") document.querySelector('#cpTabs [data-cp="chart"]')?.click();
    setWhales(side, jump, on);
    sync();
  });
  document.querySelector(".side-tabs")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest?.("[data-side]");
    if (!btn) return;
    setWhales(side, jump, btn.dataset.side === "whales");
    sync();
  });
  document.querySelector("#cpTabs")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest?.("[data-cp]");
    if (!btn || (btn.dataset.cp !== "book" && btn.dataset.cp !== "trades")) return;
    setWhales(side, jump, false);
    sync();
  });
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ["data-hl-coin"] });
  document.addEventListener("visibilitychange", sync);
  let fillBusy = false;
  setInterval(() => {
    if (!active() || !watching) return;
    for (const row of window.__totumWhaleSnap || []) {
      if (row.coin === watching) onChart({ ...row, src: "chart" });
    }
    const pending = cards.find(row => row.addr && !row.asked);
    if (pending) ask(pending);
    if (fillBusy) return;
    const card = cards.find(row => row.addr && row.realized == null);
    if (!card) return;
    fillBusy = true;
    pastPnl(card).catch(() => {}).finally(() => { fillBusy = false; });
  }, 2000);
  list.addEventListener("click", (ev) => {
    const hist = ev.target.closest?.("[data-wh-hist]");
    if (hist) {
      history(hist.dataset.whHist).catch(() => {});
      return;
    }
    const card = ev.target.closest?.("[data-wh]");
    if (!card) return;
    picked = picked === card.dataset.wh ? "" : card.dataset.wh;
    paint();
  });
  addEventListener("totum-lang", paint);
  sync();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
