import http from "node:http";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const port = Number(process.env.PORT || 8787);
const apiKey = process.env.GATEWAY_API_KEY || "change-me-api-key";
const deviceToken = process.env.GATEWAY_DEVICE_TOKEN || "change-me-device-token";
const dataFile = process.env.DATA_FILE || "/data/messages.json";
const maxBody = 64 * 1024;

mkdirSync(dirname(dataFile), { recursive: true });
if (!existsSync(dataFile)) writeFileSync(dataFile, "[]\n", "utf8");

function loadMessages() {
  try {
    const value = JSON.parse(readFileSync(dataFile, "utf8"));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

let messages = loadMessages();
let writing = Promise.resolve();
function saveMessages() {
  writing = writing.then(async () => writeFileSync(dataFile, `${JSON.stringify(messages, null, 2)}\n`, "utf8"));
  return writing;
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function noContent(res) {
  res.writeHead(204, { "Cache-Control": "no-store" });
  res.end();
}

function sameSecret(received, expected) {
  return typeof received === "string" && received.length === expected.length &&
    Buffer.from(received).equals(Buffer.from(expected));
}

function authorized(req, secret) {
  return sameSecret(req.headers["x-api-key"], secret) ||
    sameSecret(req.headers.authorization?.replace(/^Bearer\s+/i, ""), secret);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", chunk => {
      size += chunk.length;
      if (size > maxBody) {
        reject(new Error("body_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch { reject(new Error("invalid_json")); }
    });
    req.on("error", reject);
  });
}

function phone(value) {
  return typeof value === "string" && /^\+[1-9]\d{7,14}$/.test(value);
}

function messageView(item) {
  return { id: item.id, to: item.to, text: item.text, status: item.status, createdAt: item.createdAt, sentAt: item.sentAt ?? null, error: item.error ?? null };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-API-Key, X-Device-Token, Authorization");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

  if (req.method === "GET" && url.pathname === "/health") {
    json(res, 200, { ok: true, service: "nexo-sms-gateway", queued: messages.filter(item => item.status === "queued").length });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/v1/messages") {
    if (!authorized(req, apiKey)) { json(res, 401, { error: "unauthorized" }); return; }
    try {
      const body = await readBody(req);
      const to = typeof body.to === "string" ? body.to.trim() : "";
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!phone(to)) { json(res, 400, { error: "to must be an international phone number" }); return; }
      if (!text || text.length > 480) { json(res, 400, { error: "text must contain 1 to 480 characters" }); return; }
      const item = { id: randomBytes(12).toString("hex"), to, text, status: "queued", createdAt: new Date().toISOString() };
      messages.push(item);
      await saveMessages();
      json(res, 202, messageView(item));
    } catch (error) {
      json(res, error?.message === "body_too_large" ? 413 : 400, { error: error?.message || "invalid_request" });
    }
    return;
  }

  const messageMatch = url.pathname.match(/^\/api\/v1\/messages\/([a-f0-9]+)$/);
  if (req.method === "GET" && messageMatch) {
    if (!authorized(req, apiKey)) { json(res, 401, { error: "unauthorized" }); return; }
    const item = messages.find(entry => entry.id === messageMatch[1]);
    if (!item) { json(res, 404, { error: "not_found" }); return; }
    json(res, 200, messageView(item));
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/v1/device/next") {
    if (!sameSecret(req.headers["x-device-token"], deviceToken)) { json(res, 401, { error: "unauthorized" }); return; }
    const now = Date.now();
    const item = messages.find(entry => entry.status === "queued" || (entry.status === "sending" && now - Date.parse(entry.lockedAt || entry.createdAt) > 120000));
    if (!item) { noContent(res); return; }
    item.status = "sending";
    item.deviceId = String(url.searchParams.get("deviceId") || "android").slice(0, 80);
    item.lockedAt = new Date().toISOString();
    await saveMessages();
    json(res, 200, { id: item.id, to: item.to, text: item.text });
    return;
  }

  const statusMatch = url.pathname.match(/^\/api\/v1\/device\/messages\/([a-f0-9]+)\/status$/);
  if (req.method === "POST" && statusMatch) {
    if (!sameSecret(req.headers["x-device-token"], deviceToken)) { json(res, 401, { error: "unauthorized" }); return; }
    try {
      const body = await readBody(req);
      const item = messages.find(entry => entry.id === statusMatch[1]);
      if (!item) { json(res, 404, { error: "not_found" }); return; }
      if (body.status !== "sent" && body.status !== "failed") { json(res, 400, { error: "status must be sent or failed" }); return; }
      item.status = body.status;
      item.sentAt = new Date().toISOString();
      item.error = body.status === "failed" ? String(body.error || "send_failed").slice(0, 300) : null;
      await saveMessages();
      json(res, 200, messageView(item));
    } catch (error) {
      json(res, 400, { error: error?.message || "invalid_request" });
    }
    return;
  }

  json(res, 404, { error: "not_found" });
});

server.listen(port, "0.0.0.0", () => console.log(`Nexo SMS Gateway listening on ${port}`));
