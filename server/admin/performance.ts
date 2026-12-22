import { statfs } from "node:fs/promises";
import { createClient } from "redis";
import { sql, gte, count } from "drizzle-orm";
import { adminOperationMetrics, adminUpdateJobs, messages, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { getAdminHealth, type HealthState } from "./health";

export type PerformanceAlert = {
  id: string;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  checkedAt: string;
};

const numberEnv = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

async function diskUsage() {
  const path = process.env.METRICS_DISK_PATH?.trim() || "/";
  try {
    const fs = await statfs(path);
    const totalBytes = Number(fs.blocks) * Number(fs.bsize);
    const freeBytes = Number(fs.bfree) * Number(fs.bsize);
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    return { state: "online" as const, path, totalBytes, usedBytes, freeBytes, usedPercent: totalBytes ? (usedBytes / totalBytes) * 100 : 0 };
  } catch {
    return { state: "unavailable" as const, path, totalBytes: null, usedBytes: null, freeBytes: null, usedPercent: null };
  }
}

async function redisStats() {
  if (!process.env.REDIS_URL?.trim()) return { state: "unavailable" as const, connected: false, keys: null, message: "REDIS_URL não configurada" };
  const client = createClient({ url: process.env.REDIS_URL });
  try {
    await client.connect();
    const [ping, keys] = await Promise.all([client.ping(), client.dbSize()]);
    return { state: "online" as const, connected: ping === "PONG", keys, message: "Operacional" };
  } catch {
    return { state: "offline" as const, connected: false, keys: null, message: "Redis indisponível" };
  } finally {
    if (client.isOpen) await client.quit().catch(() => undefined);
  }
}

async function databaseSize(db: Awaited<ReturnType<typeof getDb>>) {
  if (!db) return null;
  try {
    const rows = await db.execute(sql`SELECT COALESCE(SUM(data_length + index_length), 0) AS bytes FROM information_schema.tables WHERE table_schema = DATABASE()`);
    const row = (rows as unknown as { rows?: Array<{ bytes?: number | string }> }).rows?.[0] ?? (rows as unknown as Array<{ bytes?: number | string }>)[0];
    return Number(row?.bytes ?? 0);
  } catch {
    return null;
  }
}

function alertsFor(health: Awaited<ReturnType<typeof getAdminHealth>>, disk: Awaited<ReturnType<typeof diskUsage>>, errorRate: number, agentTimeoutMs: number, backupMaxAgeHours: number): PerformanceAlert[] {
  const checkedAt = new Date().toISOString();
  const alerts: PerformanceAlert[] = [];
  const add = (id: string, severity: PerformanceAlert["severity"], title: string, message: string) => alerts.push({ id, severity, title, message, checkedAt });
  const service = (name: string) => health.services.find(item => item.name === name);
  const criticalServices: Array<[string, string]> = [["mysql", "Banco de dados"], ["redis", "Redis"], ["smsGateway", "Gateway SMS"]];
  for (const [name, label] of criticalServices) {
    const item = service(name);
    if (item?.state === "offline") add(`${name}-offline`, "critical", `${label} offline`, item.message);
    else if (item?.state === "unavailable") add(`${name}-unavailable`, "warning", `${label} não configurado`, item.message);
  }
  if (disk.state === "online" && (disk.usedPercent ?? 0) >= numberEnv("METRICS_DISK_CRITICAL_PERCENT", 90)) add("disk-critical", "critical", "Espaço em disco crítico", `${disk.usedPercent?.toFixed(1)}% utilizado em ${disk.path}`);
  else if (disk.state === "online" && (disk.usedPercent ?? 0) >= numberEnv("METRICS_DISK_WARNING_PERCENT", 80)) add("disk-warning", "warning", "Espaço em disco baixo", `${disk.usedPercent?.toFixed(1)}% utilizado em ${disk.path}`);
  if (errorRate >= numberEnv("METRICS_ERROR_RATE_PERCENT", 10)) add("errors-high", "warning", "Taxa de erro elevada", `${errorRate.toFixed(1)}% das operações agregadas falharam ou foram limitadas na janela atual.`);
  const agent = service("updateAgent");
  if (agent?.state === "offline" || (agent?.state === "online" && agent.latencyMs !== null && agent.latencyMs > agentTimeoutMs)) add("agent-offline", "critical", "Agente local offline", "O host local não respondeu dentro do limite configurado.");
  const backupAt = health.lastBackup.modifiedAt ? Date.parse(health.lastBackup.modifiedAt) : 0;
  if (!backupAt || Date.now() - backupAt > backupMaxAgeHours * 60 * 60 * 1000) add("backup-late", "critical", "Backup atrasado", `Nenhum backup válido nas últimas ${backupMaxAgeHours} horas.`);
  if (!alerts.length) add("all-clear", "info", "Operação normal", "Nenhum alerta ativo nos limites configurados.");
  return alerts;
}

export async function getAdminPerformance() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const now = Date.now();
  const [onlineRow, minuteRow, responseRow, errorRows, jobRows, dbBytes, health, disk, redis] = await Promise.all([
    db.select({ count: count() }).from(users).where(gte(users.lastSeenAt, new Date(now - numberEnv("ONLINE_WINDOW_SECONDS", 120) * 1000))),
    db.select({ count: count() }).from(messages).where(gte(messages.createdAt, new Date(now - 60_000))),
    Promise.resolve(null),
    db.select({ outcome: adminOperationMetrics.outcome, count: sql<number>`SUM(${adminOperationMetrics.count})` }).from(adminOperationMetrics).where(gte(adminOperationMetrics.bucketDay, new Date(now - 6 * 86400000).toISOString().slice(0, 10))).groupBy(adminOperationMetrics.outcome),
    db.select({ status: adminUpdateJobs.status, count: count() }).from(adminUpdateJobs).where(gte(adminUpdateJobs.createdAt, new Date(now - 30 * 86400000))).groupBy(adminUpdateJobs.status),
    databaseSize(db), getAdminHealth(), diskUsage(), redisStats(),
  ]);
  const errorTotal = errorRows.reduce((sum, row) => sum + Number(row.count), 0);
  const errorCount = errorRows.filter(row => row.outcome !== "success").reduce((sum, row) => sum + Number(row.count), 0);
  const errorRate = errorTotal ? (errorCount / errorTotal) * 100 : 0;
  const alerts = alertsFor(health, disk, errorRate, numberEnv("AGENT_HEARTBEAT_TIMEOUT_MS", 120000), numberEnv("BACKUP_MAX_AGE_HOURS", 24));
  return {
    checkedAt: new Date().toISOString(),
    usersOnline: Number(onlineRow[0]?.count ?? 0),
    onlineWindowSeconds: numberEnv("ONLINE_WINDOW_SECONDS", 120),
    messagesPerMinute: Number(minuteRow[0]?.count ?? 0),
    averageResponseTimeMs: null as number | null,
    responseTimeStatus: "indisponível: o sistema ainda não registra latência de resposta por mensagem",
    errors: { total: errorTotal, failed: errorCount, ratePercent: errorRate },
    jobs: Object.fromEntries(jobRows.map(row => [row.status, Number(row.count)])),
    databaseBytes: dbBytes,
    storage: disk,
    redis,
    queues: { state: "unavailable" as const, pending: null, message: "Nenhuma fila persistente de mensagens está configurada" },
    websocket: { state: "unavailable" as const, connections: null, message: "O adaptador WebSocket não expõe contagem agregada" },
    sms: { state: health.services.find(item => item.name === "smsGateway")?.state ?? "unavailable" as HealthState },
    alerts,
  };
}

export const performanceInternals = { diskUsage, alertsFor };
