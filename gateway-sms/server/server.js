import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

function requiredSecret(name) {
  const value = process.env[name] || "";
  if (!/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(`${name} precisa conter exatamente 64 caracteres hexadecimais. Gere com: openssl rand -hex 32`);
  }
  return value;
}

function positiveInteger(name, fallback, maximum) {
  const raw = process.env[name];
  const value = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} precisa ser um inteiro entre 1 e ${maximum}`);
  }
  return value;
}

const port = Number(process.env.PORT || 8787);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error("PORT precisa ser um inteiro entre 0 e 65535");
}
const apiKey = requiredSecret("GATEWAY_API_KEY");
const deviceToken = requiredSecret("GATEWAY_DEVICE_TOKEN");
if (apiKey === deviceToken) throw new Error("GATEWAY_API_KEY e GATEWAY_DEVICE_TOKEN precisam ser diferentes");
const dataFile = process.env.DATA_FILE || "/data/messages.json";
const maxBodyBytes = 64 * 1024;
const maxQueueSize = positiveInteger("MAX_QUEUE_SIZE", 1000, 100000);
const maxHistorySize = positiveInteger("MAX_HISTORY_SIZE", 5000, 1000000);
const messageRateLimit = positiveInteger("MESSAGE_RATE_LIMIT_PER_MINUTE", 60, 100000);
const messageLockTimeoutMs = positiveInteger("MESSAGE_LOCK_TIMEOUT_MS", 120000, 3600000);
const rateWindowMs = 60_000;

mkdirSync(dirname(dataFile), { recursive: true, mode: 0o700 });
if (!existsSync(dataFile)) writeFileSync(dataFile, "[]\n", { encoding: "utf8", mode: 0o600 });

function loadMessages() {
  const value = JSON.parse(readFileSync(dataFile, "utf8"));
  if (!Array.isArray(value)) throw new Error("O arquivo persistente do gateway não contém uma fila válida");
  return value;
}

let messages = loadMessages();
let mutationQueue = Promise.resolve();
let tempFileSequence = 0;

function persistMessages() {
  const snapshot = JSON.stringify(messages, null, 2) + "\n";
  const tempFile = `${dataFile}.${process.pid}.${++tempFileSequence}.tmp`;
  writeFileSync(tempFile, snapshot, { encoding: "utf8", mode: 0o600 });
  renameSync(tempFile, dataFile);
}

function transact(mutator) {
  const operation = mutationQueue.then(() => {
    const previousMessages = messages.map(item => ({ ...item }));
    const previousRateTimes = [...acceptedMessageTimes];
    const result = mutator();
    if (result?.persist === false) return result;
    try {
      persistMessages();
      return result;
    } catch (error) {
      messages = previousMessages;
      acceptedMessageTimes.splice(0, acceptedMessageTimes.length, ...previousRateTimes);
      throw error;
    }
  });
  mutationQueue = operation.catch(() => {});
  return operation;
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function noContent(res) {
  res.writeHead(204, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end();
}

function sameSecret(received, expected) {
  if (typeof received !== "string" || typeof expected !== "string") return false;
  const receivedBytes = Buffer.from(received, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

function authorized(req, secret) {
  const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  return sameSecret(req.headers["x-api-key"], secret) || sameSecret(bearer, secret);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    req.on("data", chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBodyBytes) {
        settled = true;
        reject(new Error("body_too_large"));
        req.removeAllListeners("data");
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", error => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}

function phone(value) {
  return typeof value === "string" && /^\+[1-9]\d{7,14}$/.test(value);
}

function messageView(item) {
  return {
    id: item.id,
    to: item.to,
    text: item.text,
    status: item.status,
    createdAt: item.createdAt,
    sentAt: item.sentAt ?? null,
    error: item.error ?? null,
  };
}

function pruneHistory() {
  let excess = messages.length - maxHistorySize;
  if (excess <= 0) return;
  for (let index = 0; index < messages.length && excess > 0;) {
    const status = messages[index].status;
    if (status === "sent" || status === "failed") {
      messages.splice(index, 1);
      excess -= 1;
    } else {
      index += 1;
    }
  }
}

const acceptedMessageTimes = [];
function rateLimitRetryAfter() {
  const now = Date.now();
  while (acceptedMessageTimes.length > 0 && acceptedMessageTimes[0] <= now - rateWindowMs) {
    acceptedMessageTimes.shift();
  }
  if (acceptedMessageTimes.length >= messageRateLimit) {
    return Math.max(1, Math.ceil((acceptedMessageTimes[0] + rateWindowMs - now) / 1000));
  }
  acceptedMessageTimes.push(now);
  return 0;
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    json(res, 400, { error: "invalid_url" });
    return;
  }

  if (req.method === "GET" && url.pathname === "/health") {
    await mutationQueue;
    json(res, 200, { ok: true, service: "nexo-sms-gateway" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/v1/messages") {
    if (!authorized(req, apiKey)) {
      json(res, 401, { error: "unauthorized" });
      return;
    }
    try {
      const body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        json(res, 400, { error: "invalid_json_object" });
        return;
      }
      const to = typeof body.to === "string" ? body.to.trim() : "";
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!phone(to)) {
        json(res, 400, { error: "to must be an international phone number" });
        return;
      }
      if (!text || text.length > 480) {
        json(res, 400, { error: "text must contain 1 to 480 characters" });
        return;
      }
      let result;
      try {
        result = await transact(() => {
          if (messages.filter(item => item.status === "queued").length >= maxQueueSize) {
            return { persist: false, error: "queue_full" };
          }
          const retryAfter = rateLimitRetryAfter();
          if (retryAfter > 0) return { persist: false, error: "rate_limited", retryAfter };
          const item = {
            id: randomBytes(12).toString("hex"),
            to,
            text,
            status: "queued",
            createdAt: new Date().toISOString(),
          };
          messages.push(item);
          pruneHistory();
          return { item };
        });
      } catch {
        json(res, 500, { error: "queue_persistence_failed" });
        return;
      }
      if (result.error === "queue_full") {
        json(res, 429, { error: "queue_full" }, { "Retry-After": "60" });
        return;
      }
      if (result.error === "rate_limited") {
        json(res, 429, { error: "rate_limited" }, { "Retry-After": String(result.retryAfter) });
        return;
      }
      json(res, 202, messageView(result.item));
    } catch (error) {
      json(res, error?.message === "body_too_large" ? 413 : 400, { error: error?.message || "invalid_request" });
    }
    return;
  }

  const messageMatch = url.pathname.match(/^\/api\/v1\/messages\/([a-f0-9]+)$/);
  if (req.method === "GET" && messageMatch) {
    if (!authorized(req, apiKey)) {
      json(res, 401, { error: "unauthorized" });
      return;
    }
    await mutationQueue;
    const item = messages.find(entry => entry.id === messageMatch[1]);
    if (!item) {
      json(res, 404, { error: "not_found" });
      return;
    }
    json(res, 200, messageView(item));
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/v1/device/next") {
    if (!sameSecret(req.headers["x-device-token"], deviceToken)) {
      json(res, 401, { error: "unauthorized" });
      return;
    }
    let result;
    try {
      result = await transact(() => {
        const now = Date.now();
        const item = messages.find(entry => {
          if (entry.status === "queued") return true;
          if (entry.status !== "sending") return false;
          const lockedAt = Date.parse(entry.lockedAt || entry.createdAt);
          return !Number.isFinite(lockedAt) || now - lockedAt > messageLockTimeoutMs;
        });
        if (!item) return { persist: false };
        item.status = "sending";
        item.deviceId = String(url.searchParams.get("deviceId") || "android").slice(0, 80);
        item.lockedAt = new Date().toISOString();
        item.claimToken = randomBytes(32).toString("hex");
        return { item, claim: { id: item.id, to: item.to, text: item.text, claimToken: item.claimToken } };
      });
    } catch {
      json(res, 500, { error: "queue_persistence_failed" });
      return;
    }
    if (!result.item) {
      noContent(res);
      return;
    }
    json(res, 200, result.claim);
    return;
  }

  const statusMatch = url.pathname.match(/^\/api\/v1\/device\/messages\/([a-f0-9]+)\/status$/);
  if (req.method === "POST" && statusMatch) {
    if (!sameSecret(req.headers["x-device-token"], deviceToken)) {
      json(res, 401, { error: "unauthorized" });
      return;
    }
    try {
      const body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        json(res, 400, { error: "invalid_json_object" });
        return;
      }
      const item = messages.find(entry => entry.id === statusMatch[1]);
      if (!item) {
        json(res, 404, { error: "not_found" });
        return;
      }
      if (body.status !== "sent" && body.status !== "failed") {
        json(res, 400, { error: "status must be sent or failed" });
        return;
      }
      let result;
      try {
        result = await transact(() => {
          const item = messages.find(entry => entry.id === statusMatch[1]);
          if (!item) return { persist: false, error: "not_found" };
          if (item.status !== "sending" || !sameSecret(body.claimToken, item.claimToken)) {
            return { persist: false, error: "claim_conflict" };
          }
          item.status = body.status;
          item.sentAt = new Date().toISOString();
          item.error = body.status === "failed" ? String(body.error || "send_failed").slice(0, 300) : null;
          delete item.claimToken;
          delete item.lockedAt;
          pruneHistory();
          return { item };
        });
      } catch {
        json(res, 500, { error: "queue_persistence_failed" });
        return;
      }
      if (result.error === "not_found") {
        json(res, 404, { error: "not_found" });
        return;
      }
      if (result.error === "claim_conflict") {
        json(res, 409, { error: "claim_conflict" });
        return;
      }
      json(res, 200, messageView(result.item));
    } catch (error) {
      json(res, 400, { error: error?.message || "invalid_request" });
    }
    return;
  }

  json(res, 404, { error: "not_found" });
});

server.requestTimeout = 30000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
server.listen(port, "0.0.0.0", () => {
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  console.log(`Nexo SMS Gateway listening on ${actualPort}`);
});
