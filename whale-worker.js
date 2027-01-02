const MIN_USD = 100000;
const WINDOW_MS = 2000;
const HL = "wss://api.hyperliquid.xyz/ws";

let socket = null;
let ping = null;
let coin = "";
let stopped = true;
let tries = 0;
let bucket = null;
let flushT = null;
let vol = [];

function post(msg) {
  postMessage(msg);
}

function dropSocket() {
  clearInterval(ping);
  ping = null;
  if (socket) {
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    try { socket.close(); } catch {}
    socket = null;
  }
}

function minuteUsd(now) {
  const cut = now - 60000;
  let sum = 0;
  const next = [];
  for (const row of vol) {
    if (row.t >= cut) {
      next.push(row);
      sum += row.usd;
    }
  }
  vol = next;
  return sum;
}

function emit(row) {
  if (!row || row.usd < MIN_USD || row.coin !== coin) return;
  const now = Date.now();
  post({
    type: "card",
    coin: row.coin,
    addr: row.addr,
    side: row.side,
    usd: row.usd,
    sz: row.sz,
    n: row.n,
    vwap: row.sz > 0 ? row.notional / row.sz : 0,
    t: row.t,
    minute: minuteUsd(now)
  });
}

function flush() {
  const row = bucket;
  bucket = null;
  clearTimeout(flushT);
  flushT = null;
  emit(row);
}

function arm() {
  clearTimeout(flushT);
  flushT = setTimeout(flush, WINDOW_MS);
}

function take(trade) {
  const px = +trade.px;
  const sz = +trade.sz;
  const usd = px * sz;
  if (!(usd > 0)) return;
  const time = +trade.time || Date.now();
  vol.push({ t: time, usd });
  const users = trade.users;
  if (!users || users.length < 2) return;
  const addr = String(trade.side === "B" ? users[0] : users[1] || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(addr)) return;
  if (bucket && bucket.addr === addr && bucket.side === trade.side && time - bucket.last <= WINDOW_MS) {
    bucket.usd += usd;
    bucket.sz += sz;
    bucket.n += 1;
    bucket.notional += usd;
    bucket.last = time;
    arm();
    return;
  }
  flush();
  bucket = { coin, addr, side: trade.side, usd, sz, n: 1, notional: usd, t: time, last: time };
  arm();
}

function connect() {
  if (stopped || !coin) return;
  dropSocket();
  let ws;
  try { ws = new WebSocket(HL); } catch { return schedule(); }
  socket = ws;
  ws.onopen = () => {
    tries = 0;
    if (ws !== socket) return;
    ws.send(JSON.stringify({ method: "subscribe", subscription: { type: "trades", coin } }));
    ping = setInterval(() => {
      if (socket === ws && ws.readyState === 1) ws.send(JSON.stringify({ method: "ping" }));
    }, 20000);
    post({ type: "status", state: "live", coin });
  };
  ws.onmessage = (ev) => {
    if (ws !== socket || typeof ev.data !== "string" || ev.data === "pong") return;
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.channel === "error") {
      post({ type: "status", state: "bad", coin, error: String(msg.data || "") });
      stopped = true;
      dropSocket();
      return;
    }
    if (msg.channel === "trades" && Array.isArray(msg.data)) {
      for (const trade of msg.data) take(trade);
    }
  };
  ws.onerror = () => {};
  ws.onclose = () => {
    if (ws !== socket || stopped) return;
    dropSocket();
    schedule();
  };
}

function schedule() {
  if (stopped) return;
  tries += 1;
  const wait = Math.min(15000, 1000 * 2 ** Math.min(tries, 4));
  post({ type: "status", state: "wait", coin });
  setTimeout(connect, wait);
}

onmessage = (ev) => {
  const cmd = ev.data || {};
  if (cmd.type === "stop") {
    stopped = true;
    flush();
    bucket = null;
    dropSocket();
    vol = [];
    return;
  }
  if (cmd.type === "watch" && cmd.coin && cmd.coin !== coin) {
    coin = cmd.coin;
    stopped = false;
    tries = 0;
    bucket = null;
    vol = [];
    connect();
    return;
  }
  if (cmd.type === "watch" && cmd.coin === coin && stopped) {
    stopped = false;
    tries = 0;
    connect();
  }
};
