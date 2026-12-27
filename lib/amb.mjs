// Заявки каналов на 90% реферальной доли. Обычная доля остаётся 70%.
// Клиент не может назначить себе 90%: статус меняет только ключ базы.
// Отдельной функции на Vercel нет, вход идёт через /api/seen?op=a.
import { timingSafeEqual } from "node:crypto";

const BUILDER = "0xa02a1872ebbf3a5d2f0d8b236ef16f0fe62b16d0";

const env = (end) => process.env[`KV_${end}`] || Object.entries(process.env).find(([k]) => k.endsWith(`_${end}`) && !k.includes("READ_ONLY"))?.[1];
const hits = new Map();

function limited(key, max, windowMs) {
  const now = Date.now();
  const row = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (row.length >= max) return true;
  row.push(now);
  hits.set(key, row);
  return false;
}

function addrOk(s) {
  return /^0x[0-9a-f]{40}$/.test(s);
}

export function cleanChannel(s) {
  const t = String(s || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (t.length < 3 || t.length > 80) return "";
  if (!/^[\p{L}\p{N} @./_+\-:?&=%#]+$/u.test(t)) return "";
  return t;
}

export function cleanNote(s) {
  const t = String(s || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return "";
  return t.length > 160 ? t.slice(0, 160) : t;
}

function keyState(got) {
  const want = String(process.env.FOUNDER_KEY || "");
  if (want.length < 8) return "missing";
  const a = Buffer.from(String(got || ""));
  const b = Buffer.from(want);
  if (a.length !== b.length) return "no";
  return timingSafeEqual(a, b) ? "ok" : "no";
}

async function kv(commands) {
  const URL_ = env("REST_API_URL"), TOKEN = env("REST_API_TOKEN");
  if (!URL_ || !TOKEN) return null;
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error("kv " + r.status);
  const j = await r.json();
  return Array.isArray(j) ? j : [];
}

function cell(res, i) {
  const row = res && res[i];
  if (!row) return null;
  return row.result !== undefined ? row.result : row;
}

function send(res, code, body) {
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.status(code).send(JSON.stringify(body));
}

function ipOf(req) {
  return String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim() || "x";
}

function bodyOf(req) {
  if (typeof req.body === "object" && req.body) return req.body;
  try { return JSON.parse(req.body || "{}"); } catch { return {}; }
}

function statusOf(row) {
  const s = row && row.status;
  return s === "ok" || s === "pending" || s === "no" ? s : "none";
}

function pub(row) {
  const status = statusOf(row);
  return {
    status,
    rate: status === "ok" ? 0.9 : 0.7,
    channel: status === "none" ? "" : (row.channel || ""),
    note: status === "none" ? "" : (row.note || ""),
  };
}

async function load(user) {
  const res = await kv([["HGET", "totum:amb", user]]);
  if (!res) return undefined;
  const raw = cell(res, 0);
  if (!raw || typeof raw !== "string") return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function save(user, row) {
  await kv([["HSET", "totum:amb", user, JSON.stringify(row)]]);
}

function rowsOf(raw) {
  const rows = [];
  const push = (addr, value) => {
    let row = null;
    try { row = JSON.parse(value); } catch { row = null; }
    if (!row || typeof row !== "object") return;
    const a = String(addr || row.addr || "").toLowerCase();
    if (!addrOk(a)) return;
    const status = statusOf(row);
    if (status === "none") return;
    rows.push({
      addr: a,
      channel: row.channel || "",
      note: row.note || "",
      status,
      at: row.at || "",
      decided: row.decided || "",
    });
  };
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) push(raw[i], raw[i + 1]);
  } else if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) push(k, v);
  }
  return rows;
}

async function adminList(req, res) {
  const ip = ipOf(req);
  if (limited("ambadm:" + ip, 30, 10 * 60 * 1000)) return send(res, 429, { error: "Слишком часто" });
  const state = keyState(req.headers["x-founder-key"] || "");
  if (state === "missing") return send(res, 503, { error: "База закрыта: на сервере не задан ключ." });
  if (state !== "ok") return send(res, 401, { error: "Неверный ключ." });
  const db = await kv([["HGETALL", "totum:amb"]]);
  if (!db) return send(res, 503, { error: "База не подключена" });
  const rows = rowsOf(cell(db, 0));
  const order = { pending: 0, ok: 1, no: 2 };
  rows.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(b.at).localeCompare(String(a.at)));
  return send(res, 200, { rows, pending: rows.filter((r) => r.status === "pending").length });
}

async function decide(req, res, b) {
  const ip = ipOf(req);
  if (limited("ambdec:" + ip, 40, 10 * 60 * 1000)) return send(res, 429, { error: "Слишком часто" });
  const state = keyState(req.headers["x-founder-key"] || "");
  if (state === "missing") return send(res, 503, { error: "База закрыта: на сервере не задан ключ." });
  if (state !== "ok") return send(res, 401, { error: "Неверный ключ." });
  const user = String(b.user || "").toLowerCase();
  const act = b.act === "ok" ? "ok" : b.act === "no" ? "no" : "";
  if (!act || !addrOk(user)) return send(res, 400, { error: "Не понял заявку" });
  const row = await load(user);
  if (row === undefined) return send(res, 503, { error: "База не подключена" });
  if (!row) return send(res, 404, { error: "Заявки нет" });
  row.status = act;
  row.decided = new Date().toISOString();
  await save(user, row);
  return send(res, 200, pub(row));
}

async function apply(req, res, b) {
  const ip = ipOf(req);
  if (limited("ambip:" + ip, 20, 10 * 60 * 1000)) return send(res, 429, { error: "Слишком часто" });
  const user = String(b.user || "").toLowerCase();
  if (!addrOk(user)) return send(res, 400, { error: "Подключите кошелёк" });
  if (user === BUILDER) return send(res, 400, { error: "Этот кошелёк и так получает комиссию Totum." });
  if (limited("ambu:" + user, 8, 10 * 60 * 1000)) return send(res, 429, { error: "Слишком часто" });
  const channel = cleanChannel(b.channel);
  const note = cleanNote(b.note);
  let row = await load(user);
  if (row === undefined) return send(res, 503, { error: "База не подключена" });
  const now = new Date().toISOString();
  if (!row) {
    if (!channel) return send(res, 400, { error: "Напишите канал: t.me или @имя" });
    row = { addr: user, channel, note, status: "pending", at: now, decided: "" };
  } else if (row.status === "ok") {
    if (channel) row.channel = channel;
    if (note) row.note = note;
  } else {
    if (!channel) return send(res, 400, { error: "Напишите канал: t.me или @имя" });
    row.channel = channel;
    row.note = note;
    row.status = "pending";
    row.at = now;
  }
  row.addr = user;
  await save(user, row);
  return send(res, 200, pub(row));
}

export default async function handler(req, res) {
  res.setHeader("cache-control", "no-store");
  try {
    const url = new URL(req.url || "/", "http://x");
    if (req.method === "GET") {
      if (url.searchParams.get("list") === "1") return await adminList(req, res);
      const ip = ipOf(req);
      if (limited("ambg:" + ip, 90, 60 * 1000)) return send(res, 429, { error: "Слишком часто" });
      const user = String(url.searchParams.get("user") || "").toLowerCase();
      if (!user) return send(res, 200, { status: "none", rate: 0.7, channel: "", note: "" });
      if (!addrOk(user)) return send(res, 400, { error: "адрес" });
      const row = await load(user);
      if (row === undefined) return send(res, 503, { error: "База не подключена", status: "none", rate: 0.7 });
      return send(res, 200, pub(row));
    }
    if (req.method !== "POST") return send(res, 405, { error: "method" });
    const b = bodyOf(req);
    if (b.act === "ok" || b.act === "no") return await decide(req, res, b);
    return await apply(req, res, b);
  } catch {
    return send(res, 500, { error: "Не вышло записать" });
  }
}
