import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const serverPath = join(dirname(fileURLToPath(import.meta.url)), "server.js");
const apiKey = "a".repeat(64);
const deviceToken = "b".repeat(64);
const validMessage = { to: "+15551234567", text: "Código de teste" };

async function startServer(t, overrides = {}) {
  const tempDir = mkdtempSync(join(tmpdir(), "nexo-sms-gateway-"));
  const dataFile = join(tempDir, "messages.json");
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT: "0",
      DATA_FILE: dataFile,
      GATEWAY_API_KEY: apiKey,
      GATEWAY_DEVICE_TOKEN: deviceToken,
      ...overrides,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  let errors = "";
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const timeout = setTimeout(() => rejectReady(new Error(`Gateway não iniciou. stdout=${output}; stderr=${errors}`)), 5000);
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    output += chunk;
    const match = output.match(/listening on (\d+)/);
    if (match) {
      clearTimeout(timeout);
      resolveReady(Number(match[1]));
    }
  });
  child.stderr.on("data", chunk => { errors += chunk; });
  child.once("error", error => rejectReady(error));
  child.once("exit", (code, signal) => {
    clearTimeout(timeout);
    rejectReady(new Error(`Gateway encerrou antes de iniciar: code=${code}; signal=${signal}; stderr=${errors}`));
  });

  const port = await ready;
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await new Promise(resolve => child.once("exit", resolve));
    rmSync(tempDir, { recursive: true, force: true });
  });
  return { baseUrl: `http://127.0.0.1:${port}`, dataFile, tempDir };
}

async function postMessage(baseUrl, key = apiKey, body = validMessage) {
  return fetch(`${baseUrl}/api/v1/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { "X-API-Key": key } : {}) },
    body: JSON.stringify(body),
  });
}

test("a recusa segredos ausentes e formato fraco no startup", () => {
  const result = spawnSync(process.execPath, [serverPath], {
    encoding: "utf8",
    timeout: 5000,
    env: { ...process.env, PORT: "0", DATA_FILE: join(tmpdir(), "gateway-invalid-secrets.json"), GATEWAY_API_KEY: "change-me-api-key", GATEWAY_DEVICE_TOKEN: "change-me-device-token" },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /GATEWAY_API_KEY precisa conter exatamente 64 caracteres hexadecimais/);
});

test("autentica a API, enfileira, consulta, entrega ao Android e atualiza status", async t => {
  const { baseUrl, dataFile } = await startServer(t);
  assert.equal((await fetch(`${baseUrl}/health`)).status, 200);
  assert.equal((await postMessage(baseUrl, "")).status, 401);

  const queuedResponse = await postMessage(baseUrl);
  assert.equal(queuedResponse.status, 202);
  const queued = await queuedResponse.json();
  assert.equal(queued.status, "queued");
  assert.equal((await fetch(`${baseUrl}/api/v1/messages/${queued.id}`)).status, 401);

  const messageResponse = await fetch(`${baseUrl}/api/v1/messages/${queued.id}`, { headers: { "X-API-Key": apiKey } });
  assert.equal(messageResponse.status, 200);
  assert.equal((await messageResponse.json()).to, validMessage.to);

  const nextUrl = `${baseUrl}/api/v1/device/next?deviceId=test-device`;
  assert.equal((await fetch(nextUrl)).status, 401);
  const nextResponse = await fetch(nextUrl, { headers: { "X-Device-Token": deviceToken } });
  assert.equal(nextResponse.status, 200);
  const claim = await nextResponse.json();
  assert.equal(claim.id, queued.id);
  assert.match(claim.claimToken, /^[0-9a-f]{64}$/);

  const statusUrl = `${baseUrl}/api/v1/device/messages/${queued.id}/status`;
  const staleStatus = await fetch(statusUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Device-Token": deviceToken },
    body: JSON.stringify({ status: "sent", claimToken: "c".repeat(64) }),
  });
  assert.equal(staleStatus.status, 409);

  const statusResponse = await fetch(statusUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Device-Token": deviceToken },
    body: JSON.stringify({ status: "sent", claimToken: claim.claimToken }),
  });
  assert.equal(statusResponse.status, 200);
  assert.equal((await statusResponse.json()).status, "sent");
  assert.equal((await fetch(statusUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Device-Token": deviceToken },
    body: JSON.stringify({ status: "sent", claimToken: claim.claimToken }),
  })).status, 409);
  assert.equal((await fetch(nextUrl, { headers: { "X-Device-Token": deviceToken } })).status, 204);
  assert.equal(JSON.parse(readFileSync(dataFile, "utf8"))[0].status, "sent");
});

test("confirmação de uma reivindicação expirada não sobrescreve a atual", async t => {
  const { baseUrl } = await startServer(t, { MESSAGE_LOCK_TIMEOUT_MS: "50" });
  const queued = await (await postMessage(baseUrl)).json();
  const nextUrl = `${baseUrl}/api/v1/device/next?deviceId=test-device`;
  const firstClaim = await (await fetch(nextUrl, { headers: { "X-Device-Token": deviceToken } })).json();
  assert.equal(firstClaim.id, queued.id);
  await new Promise(resolve => setTimeout(resolve, 80));
  const secondClaim = await (await fetch(nextUrl, { headers: { "X-Device-Token": deviceToken } })).json();
  assert.equal(secondClaim.id, queued.id);
  assert.notEqual(secondClaim.claimToken, firstClaim.claimToken);

  const statusUrl = `${baseUrl}/api/v1/device/messages/${queued.id}/status`;
  const delayed = await fetch(statusUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Device-Token": deviceToken },
    body: JSON.stringify({ status: "sent", claimToken: firstClaim.claimToken }),
  });
  assert.equal(delayed.status, 409);
  const current = await fetch(statusUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Device-Token": deviceToken },
    body: JSON.stringify({ status: "sent", claimToken: secondClaim.claimToken }),
  });
  assert.equal(current.status, 200);
});

test("limita o tamanho da fila", async t => {
  const { baseUrl } = await startServer(t, { MAX_QUEUE_SIZE: "1" });
  const responses = await Promise.all([postMessage(baseUrl), postMessage(baseUrl), postMessage(baseUrl)]);
  assert.equal(responses.filter(response => response.status === 202).length, 1);
  const rejected = responses.filter(response => response.status === 429);
  assert.equal(rejected.length, 2);
  assert.deepEqual(await Promise.all(rejected.map(async response => (await response.json()).error)), ["queue_full", "queue_full"]);
});

test("limita a taxa de mensagens aceitas", async t => {
  const { baseUrl } = await startServer(t, { MAX_QUEUE_SIZE: "10", MESSAGE_RATE_LIMIT_PER_MINUTE: "1" });
  assert.equal((await postMessage(baseUrl)).status, 202);
  const rejected = await postMessage(baseUrl);
  assert.equal(rejected.status, 429);
  assert.equal((await rejected.json()).error, "rate_limited");
  assert.ok(Number(rejected.headers.get("retry-after")) >= 1);
});

test("reverte mutações concorrentes quando a persistência falha", async t => {
  const { baseUrl, tempDir } = await startServer(t);
  chmodSync(tempDir, 0o500);
  const responses = await Promise.all([postMessage(baseUrl), postMessage(baseUrl)]);
  assert.deepEqual(responses.map(response => response.status), [500, 500]);
  chmodSync(tempDir, 0o700);
  const emptyQueue = await fetch(`${baseUrl}/api/v1/device/next`, { headers: { "X-Device-Token": deviceToken } });
  assert.equal(emptyQueue.status, 204);
});
