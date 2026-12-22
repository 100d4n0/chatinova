import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { createClient } from "redis";
import { RoomServiceClient } from "livekit-server-sdk";
import { getDb } from "../db";
import { getUpdateStatus } from "./updates";
import { getAgentHeartbeat } from "./updates";

export type HealthState = "online" | "offline" | "unavailable";
export type ServiceHealth = { name: string; state: HealthState; checkedAt: string; latencyMs: number | null; message: string };
const DEFAULT_TIMEOUT_MS = 4_000;

function withTimeout<T>(promise: Promise<T>, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  return Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), timeoutMs))]);
}
function messageFor(error: unknown): string { return error instanceof Error && error.message === "timeout" ? "Tempo limite excedido" : "Falha ao consultar o serviço"; }
function result(name: string, state: HealthState, started: number, message: string): ServiceHealth { return { name, state, checkedAt: new Date().toISOString(), latencyMs: Date.now() - started, message }; }
async function check(name: string, operation: () => Promise<void>, unavailableMessage: string): Promise<ServiceHealth> {
  const started = Date.now();
  try { await withTimeout(operation()); return result(name, "online", started, "Operacional"); }
  catch (error) { return result(name, error instanceof Error && error.message === "not-configured" ? "unavailable" : "offline", started, error instanceof Error && error.message === "not-configured" ? unavailableMessage : messageFor(error)); }
}

async function checkMySql(): Promise<ServiceHealth> {
  if (!process.env.DATABASE_URL?.trim()) return result("mysql", "unavailable", Date.now(), "DATABASE_URL não configurada");
  return check("mysql", async () => { const db = await getDb(); if (!db) throw new Error("not-configured"); await db.execute("SELECT 1"); }, "Banco de dados não configurado");
}
async function checkRedis(): Promise<ServiceHealth> {
  if (!process.env.REDIS_URL?.trim()) return result("redis", "unavailable", Date.now(), "REDIS_URL não configurada");
  const client = createClient({ url: process.env.REDIS_URL }); const started = Date.now();
  try { await withTimeout(client.connect()); await withTimeout(client.ping()); return result("redis", "online", started, "Operacional"); }
  catch (error) { return result("redis", "offline", started, messageFor(error)); }
  finally { if (client.isOpen) await client.quit().catch(() => undefined); }
}
async function checkS3(): Promise<ServiceHealth> {
  const endpoint = process.env.S3_INTERNAL_ENDPOINT?.trim() || process.env.S3_ENDPOINT?.trim(); const bucket = process.env.S3_BUCKET?.trim();
  if (!endpoint || !bucket || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) return result("minio", "unavailable", Date.now(), "Storage S3 não configurado");
  return check("minio", async () => { const client = new S3Client({ endpoint, region: process.env.S3_REGION?.trim() || "us-east-1", forcePathStyle: true, credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! } }); try { await client.send(new HeadBucketCommand({ Bucket: bucket })); } finally { client.destroy(); } }, "Storage S3 não configurado");
}
async function checkLiveKit(): Promise<ServiceHealth> {
  const url = process.env.LIVEKIT_URL?.trim(); const key = process.env.LIVEKIT_API_KEY?.trim(); const secret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!url || !key || !secret) return result("livekit", "unavailable", Date.now(), "LiveKit não configurado");
  return check("livekit", async () => { const serviceUrl = url.replace(/^wss?:\/\//, value => value === "wss://" ? "https://" : "http://"); await new RoomServiceClient(serviceUrl, key, secret).listRooms([]); }, "LiveKit não configurado");
}
async function checkSms(): Promise<ServiceHealth> {
  const base = process.env.SMS_GATEWAY_URL?.trim(); if (!base) return result("smsGateway", "unavailable", Date.now(), "Gateway SMS não configurado");
  return check("smsGateway", async () => { const response = await withTimeout(fetch(`${base.replace(/\/+$/, "")}/api/v1/health`, { method: "GET", headers: { accept: "application/json" } })); if (!response.ok) throw new Error(`HTTP ${response.status}`); }, "Gateway SMS não configurado");
}
async function checkAgent(): Promise<ServiceHealth> {
  if (!process.env.UPDATE_AGENT_URL?.trim() || !process.env.UPDATE_AGENT_TOKEN?.trim()) return result("updateAgent", "unavailable", Date.now(), "Agente local não configurado");
  const heartbeat = getAgentHeartbeat();
  const timeoutMs = Number(process.env.AGENT_HEARTBEAT_TIMEOUT_MS) > 0 ? Number(process.env.AGENT_HEARTBEAT_TIMEOUT_MS) : 120000;
  if (!heartbeat || Date.now() - heartbeat > timeoutMs) return result("updateAgent", "offline", Date.now(), "Nenhum heartbeat recente do agente local");
  return result("updateAgent", "online", Date.now(), `Heartbeat recebido há ${Date.now() - heartbeat} ms`);
}

async function latestBackup(): Promise<{ available: boolean; file: string | null; modifiedAt: string | null }> {
  const dir = process.env.BACKUP_DIR?.trim() || "/var/backups/chatinova";
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const candidates = await Promise.all(entries.filter(entry => entry.isFile() && /^mysql-\d{8}-\d{6}\.sql\.gz$/.test(entry.name)).map(async entry => ({ name: entry.name, modifiedAt: (await stat(join(dir, entry.name))).mtime.toISOString() })));
    candidates.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)); const latest = candidates[0];
    return { available: Boolean(latest), file: latest?.name ?? null, modifiedAt: latest?.modifiedAt ?? null };
  } catch { return { available: false, file: null, modifiedAt: null }; }
}

export async function getAdminHealth() {
  const [mobileVersion, backup, mysql, redis, minio, livekit, smsGateway, updateAgent] = await Promise.all([
    Promise.resolve(process.env.EXPO_APP_VERSION?.trim() || "0.8.72"), latestBackup(), checkMySql(), checkRedis(), checkS3(), checkLiveKit(), checkSms(), checkAgent(),
  ]);
  const configuredWebVersion = process.env.APP_VERSION?.trim();
  let update: Awaited<ReturnType<typeof getUpdateStatus>> | null = null;
  try { update = await getUpdateStatus(); } catch { /* estado do MySQL já está reportado acima */ }
  return {
    checkedAt: new Date().toISOString(), version: { web: configuredWebVersion && configuredWebVersion.toLowerCase() !== "unknown" ? configuredWebVersion : "1.0.3", mobile: mobileVersion }, lastBackup: backup, updateAgent,
    services: [result("app", "online", Date.now(), "Operacional"), mysql, redis, minio, livekit, smsGateway],
    update: update ? { currentVersion: update.currentVersion, activeJob: update.activeJob ? { id: update.activeJob.id, status: update.activeJob.status } : null } : null,
  };
}
export const healthInternals = { withTimeout, messageFor };
