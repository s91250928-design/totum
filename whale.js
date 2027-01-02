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

function actionText(card) {
  const long = card.posSide ? card.posSide === "long" : card.side === "B";
  const way = long ? t("лонг") : t("шорт");
  if (card.action === "open") return t(long ? "Открыл лонг" : "Открыл шорт");
  if (card.action === "add") return t("Добрал") + " " + way;
  if (card.action === "reduce") return t("Сократил") + " " + way;
  if (card.action === "close") return t("Закрыл") + " " + way;
  if (card.action === "flip") return t(long ? "Перевернулся в лонг" : "Перевернулся в шорт");
  return card.side === "B" ? t("Лонг") : t("Шорт");
}

function paint() {
  const root = listEl();
  if (!root) return;
  if (!cards.length) {
    root.innerHTML = `<div class="empty-state wh-empty"><b>${t("Пока тихо")}</b><p>${t("Крупный удар от $100 000 появится здесь.")}</p></div>`;
    return;
  }
  root.innerHTML = cards.map(card => {
    const share = card.minute > 0 ? Math.round(card.usd / card.minute * 100) : 0;
    const facts = [
      `<span>${card.n} ${t("исполнений")}</span>`,
      share ? `<span>${share}% ${t("минуты")}</span>` : "",
      card.rep > 1 ? `<span>${card.rep} ${t("за 10 мин")}</span>` : "",
      card.accountPct != null ? `<span>${Math.round(card.accountPct)}% ${t("счёта")}</span>` : "",
      card.liqPct != null ? `<span>${t("ликвидация")} ${card.liqPct > 0 ? "+" : "−"}${Math.abs(card.liqPct).toFixed(1)}% ${t("от входа")}</span>` : "",
      card.lev ? `<span>${card.lev}x ${t(card.margin === "cross" ? "кросс" : "изолированная")}</span>` : "",
      card.pnl != null ? `<span class="${card.pnl >= 0 ? "pos" : "neg"}">${money(card.pnl)}</span>` : "",
      card.stops === "none" ? `<span>${t("стоп не выставлен")}</span>` : "",
      card.stops && card.stops !== "none" ? `<span>${card.stops}</span>` : ""
    ].filter(Boolean).join("");
    const hist = picked === card.id
      ? `<button class="btn ghost small" type="button" data-wh-hist="${card.addr}">${t("История этого адреса")}</button>`
      : "";
    const fills = picked === card.id && card.fills?.length
      ? `<div class="wh-meta">${card.fills.map(row => `${row.side === "B" ? t("Лонг") : t("Шорт")} ${money(row.usd)} · ${row.px}`).join("<br>")}</div>`
      : "";
    return `<article class="wh-card ${card.side}${picked === card.id ? " on" : ""}" data-wh="${card.id}">
      <div class="wh-top"><b class="${card.side === "B" ? "pos" : "neg"}">${actionText(card)} ${money(card.usd)}</b><span class="wh-addr">${short(card.addr)}</span></div>
      <div class="wh-meta"><span>${t("средняя")} ${card.vwap ? card.vwap.toPrecision(6) : "—"}</span><span>${clock(card.t)}</span></div>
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
  if (!hit) {
    card.action = "close";
    card.posSide = card.side === "B" ? "long" : "short";
    return;
  }
  const szi = Number(hit.szi);
  card.action = infer(szi, card.side, card.sz);
  card.posSide = szi >= 0 ? "long" : "short";
  const account = Number(data.marginSummary?.accountValue);
  const value = Math.abs(Number(hit.positionValue));
  if (account > 0 && value > 0) card.accountPct = value / account * 100;
  const entry = Number(hit.entryPx);
  const liq = Number(hit.liquidationPx);
  if (entry > 0 && liq > 0) card.liqPct = (liq - entry) / entry * 100;
  card.lev = hit.leverage?.value || "";
  card.margin = hit.leverage?.type || "";
  card.pnl = Number(hit.unrealizedPnl);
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
  const dex = dexOf(card.coin);
  const key = card.addr + "|" + dex;
  let data = cached(key, 30000);
  if (!data) {
    if (!allow("state", 2, 20)) return;
    const body = { type: "clearinghouseState", user: card.addr };
    if (dex) body.dex = dex;
    data = await postInfo(body);
    cache.set(key, { at: Date.now(), data });
  }
  applyState(card, data);
  if (card.usd >= STOP_USD) {
    const okey = "o|" + key;
    let orders = cached(okey, 30000);
    if (!orders) {
      if (allow("orders", 20, 6)) {
        const body = { type: "frontendOpenOrders", user: card.addr };
        if (dex) body.dex = dex;
        orders = await postInfo(body);
        cache.set(okey, { at: Date.now(), data: orders });
      }
    }
    if (orders) card.stops = stopText(orders, card.coin);
  }
  upsert(card);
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

async function history(addr) {
  const root = listEl();
  if (Date.now() - lastFills < 120000 || !allow("fills", 120, 1)) {
    if (root) {
      const note = document.createElement("p");
      note.className = "muted small wh-err";
      note.textContent = t("Лимит ленты, история чуть позже");
      root.prepend(note);
    }
    return;
  }
  lastFills = Date.now();
  const coin = watching;
  const rows = await postInfo({ type: "userFills", user: addr });
  const mine = (Array.isArray(rows) ? rows : []).filter(row => row.coin === coin).slice(0, 12);
  const card = cards.find(row => row.addr === addr);
  if (!card) return;
  card.fills = mine.map(row => ({
    side: row.side,
    usd: Number(row.px) * Number(row.sz),
    px: Number(row.px),
    t: row.time
  }));
  upsert(card);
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
  return document.body.dataset.cp === "whales" && !document.hidden;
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
  paint();
  ensureWorker();
  worker.postMessage({ type: "watch", coin });
}

function boot() {
  if (!listEl()) return;
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["data-cp"] });
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ["data-hl-coin"] });
  document.addEventListener("visibilitychange", sync);
  document.getElementById("whList").addEventListener("click", (ev) => {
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
