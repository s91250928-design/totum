// Письмо в поддержку. Отдельной функции на Vercel нет: этот обработчик висит на /api/seen?op=s.
const TO = "support@totum.trade";
const hits = new Map();

function limited(key, max, windowMs) {
  const now = Date.now();
  const row = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (row.length >= max) return true;
  row.push(now);
  hits.set(key, row);
  return false;
}

export function cleanText(s) {
  return String(s || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, 4000);
}

export function cleanLine(s, max) {
  return String(s || "").replace(/[\r\n\u0000-\u001F]/g, "").trim().slice(0, max);
}

export function isEmail(s) {
  return /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,120}\.[A-Za-z]{2,24}$/.test(s);
}

export function letter(row) {
  const text = cleanText(row.text);
  const contact = cleanLine(row.contact, 80);
  const wallet = /^0x[0-9a-fA-F]{40}$/.test(String(row.wallet || "")) ? String(row.wallet).toLowerCase() : "";
  const tg = cleanLine(row.tg, 40);
  const parts = [text, ""];
  if (contact) parts.push("Контакт: " + contact);
  if (wallet) parts.push("Кошелёк: " + wallet);
  if (tg) parts.push("Telegram: " + tg);
  parts.push("Время: " + new Date().toISOString());
  const subject = "Totum: " + text.replace(/\s+/g, " ").slice(0, 72);
  return { subject, body: parts.join("\n"), reply: isEmail(contact) ? contact : "" };
}

function send(res, code, body) {
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.status(code).send(JSON.stringify(body));
}

async function viaResend(msg) {
  const key = String(process.env.RESEND_API_KEY || "");
  if (key.length < 8) return false;
  const from = String(process.env.SUPPORT_FROM || "Totum <support@totum.trade>");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({
      from,
      to: [TO],
      subject: msg.subject,
      text: msg.body,
      ...(msg.reply ? { reply_to: msg.reply } : {}),
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error("resend " + r.status);
  return true;
}

async function viaForm(msg) {
  const body = new URLSearchParams({
    name: "Totum",
    message: msg.body,
    _subject: msg.subject,
  });
  if (msg.reply) body.set("email", msg.reply);
  const r = await fetch("https://shipmyform.com/to/" + encodeURIComponent(TO), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
      origin: "https://totum.trade",
      referer: "https://totum.trade/",
    },
    body,
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error("mail " + r.status);
  const j = await r.json().catch(() => ({}));
  if (j && (j.ok === true || j.success === true || j.success === "true")) return true;
  throw new Error("mail");
}

async function readJson(req) {
  const b = req.body;
  if (b && typeof b === "object") return b;
  if (typeof b === "string" && b.trim()) {
    try { return JSON.parse(b); } catch { return {}; }
  }
  if (req.readableEnded || req.complete) return {};
  return await new Promise((resolve) => {
    const chunks = [];
    const timer = setTimeout(() => resolve({}), 1200);
    req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on("end", () => {
      clearTimeout(timer);
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch { resolve({}); }
    });
    req.on("error", () => { clearTimeout(timer); resolve({}); });
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "method" });
  const len = Number(req.headers["content-length"] || 0);
  if (len > 20000) return send(res, 413, { error: "Длинное сообщение" });
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim() || "x";
  if (limited("sup:" + ip, 4, 30 * 60 * 1000) || limited("sup:all", 20, 10 * 60 * 1000)) {
    return send(res, 429, { error: "Слишком часто. Напишите чуть позже." });
  }
  let b = req.body;
  if (typeof b === "string") {
    try { b = JSON.parse(b || "{}"); } catch { b = {}; }
  }
  if (!b || typeof b !== "object" || !Object.keys(b).length) b = await readJson(req);
  if (!b || typeof b !== "object") b = {};
  if (String(b.company || "").trim()) return send(res, 200, { ok: true });
  const msg = letter(b);
  if (cleanText(b.text).length < 1) {
    return send(res, 400, { error: "Напишите, что случилось." });
  }
  try {
    const sent = await viaResend(msg);
    if (!sent) await viaForm(msg);
    return send(res, 200, { ok: true });
  } catch {
    return send(res, 502, { error: "Не получилось отправить. Напишите ещё раз." });
  }
}
