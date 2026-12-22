import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { adminUpdateJobs } from "../../drizzle/schema";
import { getDb, withMySqlAdvisoryLock } from "../db";

export const updateTypes = ["database", "web", "full"] as const;
export const updateStatuses = ["queued", "running", "succeeded", "failed", "rolled_back"] as const;
export type UpdateType = (typeof updateTypes)[number];
export type UpdateStatus = (typeof updateStatuses)[number];

let lastAgentPollAt: number | null = null;
let latestPublishedCache: { value: string; expiresAt: number } | null = null;

export function getAgentHeartbeat() {
  return lastAgentPollAt;
}

export function agentHeartbeat() {
  lastAgentPollAt = Date.now();
  return { ok: true as const, checkedAt: new Date(lastAgentPollAt).toISOString() };
}

// Deliberately accepts only a release tag (or the explicitly documented main ref).
// This value is passed to git only as an argument by the host agent, never as shell text.
export function validateUpdateRef(value: string): string {
  const ref = value.trim();
  if (ref === "main") return ref;
  if (!/^(?:atualiza-v)?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(ref) && !/^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(ref)) {
    throw new Error("Versão inválida: use uma tag atualiza-vX.Y.Z, semver ou main.");
  }
  return ref;
}

function requiredToken(): string {
  const token = process.env.UPDATE_AGENT_TOKEN?.trim();
  if (!token || token.length < 32) throw new Error("UPDATE_AGENT_TOKEN não está configurado com segurança.");
  return token;
}

export function safeTokenEquals(received: string, expected = requiredToken()): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function redact(value: string): string {
  return value
    .replace(/(UPDATE_AGENT_TOKEN|DATABASE_URL|PASSWORD|SECRET|API_KEY)\s*[=:]\s*[^\s]+/gi, "$1=[redacted]")
    .slice(0, 8000);
}

async function dbOrThrow() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db;
}

async function recoverStaleRunningJobs(db: Awaited<ReturnType<typeof dbOrThrow>>) {
  const cutoff = new Date(Date.now() - 10 * 60_000);
  await db.update(adminUpdateJobs).set({
    status: "failed",
    summary: "Execução interrompida: o agente não atualizou o job por mais de 10 minutos.",
    logs: "O job foi encerrado automaticamente para evitar que o painel permaneça preso em andamento.",
    finishedAt: new Date(),
    updatedAt: new Date(),
  }).where(and(eq(adminUpdateJobs.status, "running"), lt(adminUpdateJobs.updatedAt, cutoff)));
}

function versionParts(value: string): number[] | null {
  const match = value.match(/^atualiza-v(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  return match ? match.slice(1, 4).map(Number) : null;
}

async function getLatestPublishedVersion(): Promise<string> {
  const configured = process.env.LATEST_UPDATE_TAG?.trim();
  const fallback = configured && versionParts(configured) ? configured : "atualiza-v0.8.95";
  if (latestPublishedCache && latestPublishedCache.expiresAt > Date.now()) return latestPublishedCache.value;
  const repository = process.env.UPDATE_REPOSITORY?.trim() || "100d4n0/chatinova";
  try {
    const response = await fetch(`https://api.github.com/repos/${repository}/tags?per_page=100`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "chatinova-admin" },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`);
    const payload = await response.json() as Array<{ name?: string }>;
    const tags = payload.map(tag => tag.name?.trim() ?? "").filter((tag): tag is string => Boolean(versionParts(tag)));
    tags.sort((left, right) => {
      const a = versionParts(left)!;
      const b = versionParts(right)!;
      for (let index = 0; index < a.length; index += 1) {
        if (a[index] !== b[index]) return b[index] - a[index];
      }
      return right.localeCompare(left);
    });
    const value = tags[0] || fallback;
    latestPublishedCache = { value, expiresAt: Date.now() + 60_000 };
    return value;
  } catch {
    latestPublishedCache = { value: fallback, expiresAt: Date.now() + 15_000 };
    return fallback;
  }
}

export async function getUpdateStatus() {
  const db = await dbOrThrow();
  await recoverStaleRunningJobs(db);
  const [active] = await db.select().from(adminUpdateJobs).where(inArray(adminUpdateJobs.status, ["queued", "running"])).orderBy(desc(adminUpdateJobs.createdAt)).limit(1);
  const [latestJob] = await db.select().from(adminUpdateJobs).orderBy(desc(adminUpdateJobs.createdAt)).limit(1);
  let migration: { id: number; hash: string; appliedAt: string | null } | null = null;
  try {
    const result = await db.execute("SELECT id, hash, created_at FROM __drizzle_migrations ORDER BY id DESC LIMIT 1");
    const row = ((result as unknown as [Array<{ id: number; hash: string; created_at: number | null }>])[0]?.[0] ?? null);
    migration = row ? { id: Number(row.id), hash: row.hash, appliedAt: row.created_at ? new Date(Number(row.created_at)).toISOString() : null } : null;
  } catch { /* old installations may not expose the migration table */ }
  const configuredVersion = process.env.APP_VERSION?.trim();
  const latestPublishedVersion = await getLatestPublishedVersion();
  return { currentVersion: configuredVersion && configuredVersion.toLowerCase() !== "unknown" ? configuredVersion : "1.0.3", latestPublishedVersion, migration, activeJob: active ?? null, latestJob: latestJob ?? null, agentConfigured: Boolean(process.env.UPDATE_AGENT_URL && process.env.UPDATE_AGENT_TOKEN) };
}

export async function createUpdateJob(requestedBy: number, type: UpdateType, requestedVersion: string) {
  const version = validateUpdateRef(requestedVersion);
  return withMySqlAdvisoryLock("chatinova:update-job", async () => {
    const db = await dbOrThrow();
    await recoverStaleRunningJobs(db);
    const [active] = await db.select({ id: adminUpdateJobs.id }).from(adminUpdateJobs).where(inArray(adminUpdateJobs.status, ["queued", "running"])).limit(1);
    if (active) throw new Error("Já existe uma atualização aguardando execução ou em andamento.");
    const id = randomBytes(12).toString("hex");
    await db.insert(adminUpdateJobs).values({ id, type, requestedVersion: version, requestedBy, status: "queued", summary: "Aguardando o agente local do host.", logs: null });
    return getUpdateJob(id);
  });
}

export async function getUpdateJob(id: string) {
  const db = await dbOrThrow();
  const [job] = await db.select().from(adminUpdateJobs).where(eq(adminUpdateJobs.id, id)).limit(1);
  if (!job) throw new Error("Job de atualização não encontrado.");
  return job;
}

export async function listUpdateJobs(limit = 50) {
  const db = await dbOrThrow();
  return db.select().from(adminUpdateJobs).orderBy(desc(adminUpdateJobs.createdAt)).limit(Math.min(limit, 100));
}

export async function agentPoll() {
  agentHeartbeat();
  const db = await dbOrThrow();
  return withMySqlAdvisoryLock("chatinova:update-job", async () => {
    await recoverStaleRunningJobs(db);
    const [job] = await db.select().from(adminUpdateJobs).where(eq(adminUpdateJobs.status, "queued")).orderBy(adminUpdateJobs.createdAt).limit(1);
    if (!job) return null;
    await db.update(adminUpdateJobs).set({ status: "running", startedAt: new Date(), summary: "Agente local iniciou a execução.", updatedAt: new Date() }).where(eq(adminUpdateJobs.id, job.id));
    return getUpdateJob(job.id);
  });
}

export async function agentCallback(input: { jobId: string; status: Exclude<UpdateStatus, "queued">; summary?: string; logs?: string }) {
  const db = await dbOrThrow();
  const job = await getUpdateJob(input.jobId);
  if (job.status !== "running") throw new Error("Callback rejeitado: o job não está em execução.");
  const summary = redact(input.summary?.trim() || (input.status === "succeeded" ? "100% — Atualização concluída." : input.status === "running" ? "Atualização em andamento." : "Atualização falhou."));
  const logs = input.logs ? redact(input.logs) : null;
  await db.update(adminUpdateJobs).set({ status: input.status, summary, logs, ...(input.status === "running" ? {} : { finishedAt: new Date() }), updatedAt: new Date() }).where(and(eq(adminUpdateJobs.id, input.jobId), eq(adminUpdateJobs.status, "running")));
  return getUpdateJob(input.jobId);
}

export function hashAgentToken(token: string): string { return createHash("sha256").update(token).digest("hex"); }
