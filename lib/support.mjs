import net from "node:net";
import tls from "node:tls";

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

function b64(s) {
  return Buffer.from(String(s), "utf8").toString("base64");
}

function mime(msg) {
  const subject = "=?UTF-8?B?" + b64(msg.subject) + "?=";
  const text = b64(msg.body).replace(/(.{76})/g, "$1\r\n");
  const id = Date.now().toString(36) + "." + Math.random().toString(36).slice(2, 8) + "@totum.trade";
  const lines = [
    "From: Totum <" + TO + ">",
    "To: " + TO,
    msg.reply ? "Reply-To: " + msg.reply : "",
    "Subject: " + subject,
    "Date: " + new Date().toUTCString(),
    "Message-ID: <" + id + ">",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ].filter(Boolean);
  return lines.join("\r\n") + "\r\n\r\n" + text + "\r\n";
}

function smtpTalk(socket, from, pass, user, raw) {
  return new Promise((resolve, reject) => {
    let buf = "";
    let pending = [];
    let state = "banner";
    let dead = false;
    const timer = setTimeout(() => {
      if (dead) return;
      dead = true;
      socket.destroy();
      reject(new Error("timeout"));
    }, 10000);
    const fail = (code, text) => {
      if (dead) return;
      dead = true;
      clearTimeout(timer);
      const err = new Error(String(code) + " " + String(text).split("\n")[0].slice(0, 140));
      err.code = code;
      try { socket.destroy(); } catch {}
      reject(err);
    };
    const send = (line) => socket.write(line + "\r\n");
    const next = (code, text) => {
      if (dead) return;
      if (state === "banner") {
        if (code !== 220) return fail(code, text);
        state = "ehlo";
        return send("EHLO totum.trade");
      }
      if (state === "ehlo") {
        if (code !== 250) return fail(code, text);
        if (pass) {
          state = "auth";
          return send("AUTH LOGIN");
        }
        state = "mail";
        return send("MAIL FROM:<" + from + ">");
      }
      if (state === "auth" || state === "user") {
        if (code !== 334) return fail(code, text);
        state = state === "auth" ? "user" : "pass";
        return send(state === "user" ? b64(user) : b64(pass));
      }
      if (state === "pass") {
        if (code !== 235) return fail(code, text);
        state = "mail";
        return send("MAIL FROM:<" + from + ">");
      }
      if (state === "mail") {
        if (code !== 250) return fail(code, text);
        state = "rcpt";
        return send("RCPT TO:<" + TO + ">");
      }
      if (state === "rcpt") {
        if (code !== 250 && code !== 251) return fail(code, text);
        state = "data";
        return send("DATA");
      }
      if (state === "data") {
        if (code !== 354) return fail(code, text);
        state = "body";
        return socket.write(raw.replace(/^\./gm, "..") + "\r\n.\r\n");
      }
      if (state === "body") {
        if (code !== 250) return fail(code, text);
        clearTimeout(timer);
        try { socket.end("QUIT\r\n"); } catch {}
        resolve(text);
      }
    };
    socket.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    socket.on("data", (chunk) => {
      buf += chunk.toString("latin1");
      while (true) {
        const i = buf.indexOf("\n");
        if (i < 0) break;
        const line = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        pending.push(line);
        if (/^\d{3} /.test(line)) {
          const code = Number(line.slice(0, 3));
          const text = pending.join("\n");
          pending = [];
          next(code, text);
        }
      }
    });
  });
}

async function viaSmtp(msg) {
  const host = process.env.SMTP_HOST || "smtp.beget.com";
  const user = process.env.SMTP_USER || TO;
  const pass = String(process.env.SMTP_PASS || process.env.SUPPORT_SMTP_PASS || "");
  const raw = mime(msg);
  const attempts = pass ? [[465, true], [2525, false]] : [[465, true], [587, false], [2525, false]];
  let last = new Error("mail");
  for (const [port, secure] of attempts) {
    try {
      await new Promise((resolve, reject) => {
        const socket = secure
          ? tls.connect({ host, port, servername: host })
          : net.connect({ host, port });
        smtpTalk(socket, TO, pass, user, raw).then(resolve, reject);
      });
      return true;
    } catch (e) {
      last = e;
    }
  }
  throw last;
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
    let via = "resend";
    const sent = await viaResend(msg);
    if (!sent) {
      await viaSmtp(msg);
      via = "beget";
    }
    res.setHeader("x-totum-mail", via);
    return send(res, 200, { ok: true });
  } catch (err) {
    const body = { error: "Письмо не дошло до почты. Напишите ещё раз." };
    if (String(req.headers["x-totum-probe"] || "") === "1") body.detail = String(err && err.message || "mail").slice(0, 180);
    return send(res, 502, body);
  }
}
