import { gte, sql } from "drizzle-orm";
import { adminOperationMetrics } from "../../drizzle/schema";
import { getDb } from "../db";

export type ClientPlatform = "web" | "mobile" | "unknown";
export type MetricOutcome = "success" | "failure" | "rate_limited";
export type MetricReason =
  | "accepted"
  | "invalid"
  | "gateway"
  | "storage"
  | "validation"
  | "internal"
  | "rate_limit"
  | "suspended";

export function normalizeClientPlatform(value: unknown): ClientPlatform {
  const header = Array.isArray(value) ? value[0] : value;
  if (typeof header !== "string") return "unknown";
  const normalized = header.trim().toLowerCase();
  return normalized === "web" || normalized === "mobile" ? normalized : "unknown";
}

export async function recordOperationMetric(input: {
  operation: string;
  platform: ClientPlatform;
  outcome: MetricOutcome;
  reason: MetricReason;
}): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    const bucketDay = new Date().toISOString().slice(0, 10);
    await db.insert(adminOperationMetrics).values({
      bucketDay,
      operation: input.operation,
      platform: input.platform,
      outcome: input.outcome,
      reason: input.reason,
      count: 1,
    }).onDuplicateKeyUpdate({
      set: {
        count: sql`${adminOperationMetrics.count} + 1`,
        updatedAt: new Date(),
      },
    });
  } catch {
    // Metrics are best-effort and must never block login, messages, or media.
  }
}

export async function listOperationMetrics(days = 7) {
  const db = await getDb();
  if (!db) return [];
  const start = new Date(Date.now() - Math.max(1, days - 1) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const rows = await db.select({
    operation: adminOperationMetrics.operation,
    platform: adminOperationMetrics.platform,
    outcome: adminOperationMetrics.outcome,
    reason: adminOperationMetrics.reason,
    count: sql<number>`sum(${adminOperationMetrics.count})`,
  })
    .from(adminOperationMetrics)
    .where(gte(adminOperationMetrics.bucketDay, start))
    .groupBy(
      adminOperationMetrics.operation,
      adminOperationMetrics.platform,
      adminOperationMetrics.outcome,
      adminOperationMetrics.reason
    );
  return rows.map(row => ({ ...row, count: Number(row.count) }));
}
