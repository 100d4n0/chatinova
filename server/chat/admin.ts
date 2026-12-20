import { and, desc, eq, gte, isNull, like, or, sql } from "drizzle-orm";
import {
  adminAuditLog,
  conversationMembers,
  conversations,
  abuseReports,
  messages,
  suspensionHistory,
  users,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { isOnline } from "./presence";

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function adminMetrics() {
  const d = await db();
  const since7d = new Date(Date.now() - 7 * DAY_MS);

  const [userCount] = await d
    .select({ count: sql<number>`count(*)` })
    .from(users);
  const [activeCount] = await d
    .select({ count: sql<number>`count(*)` })
    .from(users)
    .where(gte(users.lastSeenAt, since7d));
  const [messageCount] = await d
    .select({ count: sql<number>`count(*)` })
    .from(messages);
  const [recentMessages] = await d
    .select({ count: sql<number>`count(*)` })
    .from(messages)
    .where(gte(messages.createdAt, since7d));
  const [directCount] = await d
    .select({ count: sql<number>`count(*)` })
    .from(conversations)
    .where(eq(conversations.kind, "direct"));
  const [groupCount] = await d
    .select({ count: sql<number>`count(*)` })
    .from(conversations)
    .where(eq(conversations.kind, "group"));
  const [channelCount] = await d
    .select({ count: sql<number>`count(*)` })
    .from(conversations)
    .where(eq(conversations.kind, "channel"));

  const start = new Date(Date.now() - 6 * DAY_MS);
  start.setHours(0, 0, 0, 0);
  const recent = await d
    .select({ createdAt: messages.createdAt })
    .from(messages)
    .where(gte(messages.createdAt, start));

  const dailyMap = new Map<string, number>();
  for (const row of recent) {
    const key = new Date(row.createdAt).toISOString().slice(0, 10);
    dailyMap.set(key, (dailyMap.get(key) ?? 0) + 1);
  }
  const daily = Array.from({ length: 7 }).map((_, index) => {
    const date = new Date(start.getTime() + index * DAY_MS);
    const key = date.toISOString().slice(0, 10);
    return { date: key, count: dailyMap.get(key) ?? 0 };
  });

  const topRows = await d
    .select({
      id: conversations.id,
      kind: conversations.kind,
      title: conversations.title,
      count: sql<number>`count(${messages.id})`,
    })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .groupBy(conversations.id, conversations.kind, conversations.title)
    .orderBy(desc(sql`count(${messages.id})`))
    .limit(6);

  const [memberCount] = await d
    .select({ count: sql<number>`count(*)` })
    .from(conversationMembers);

  return {
    users: Number(userCount?.count ?? 0),
    activeUsers: Number(activeCount?.count ?? 0),
    messages: Number(messageCount?.count ?? 0),
    messages7d: Number(recentMessages?.count ?? 0),
    directs: Number(directCount?.count ?? 0),
    groups: Number(groupCount?.count ?? 0),
    channels: Number(channelCount?.count ?? 0),
    memberships: Number(memberCount?.count ?? 0),
    daily,
    topConversations: topRows.map(row => ({
      id: row.id,
      kind: row.kind,
      title:
        row.title ?? (row.kind === "direct" ? "Conversa direta" : "Sem título"),
      messages: Number(row.count),
    })),
  };
}

export async function adminListUsers(query = "") {
  const d = await db();
  const term = query.trim().slice(0, 80);
  const rows = await d
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      phone: users.phone,
      phoneVerifiedAt: users.phoneVerifiedAt,
      role: users.role,
      suspendedUntil: users.suspendedUntil,
      suspensionPermanent: users.suspensionPermanent,
      suspensionReason: users.suspensionReason,
      lastSeenAt: users.lastSeenAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(term ? or(like(users.name, `%${term}%`), like(users.username, `%${term}%`), like(users.phone, `%${term}%`), sql`${users.id} = ${Number.isSafeInteger(Number(term)) ? Number(term) : -1}`) : undefined)
    .orderBy(desc(users.lastSeenAt))
    .limit(200);
  return rows.map(row => ({
    ...row,
    createdAt: new Date(row.createdAt).toISOString(),
    lastSeenAt: row.lastSeenAt ? new Date(row.lastSeenAt).toISOString() : null,
    online: isOnline(row.lastSeenAt),
  }));
}

export async function adminListSuspensionHistory(userId: number) {
  const d = await db();
  const rows = await d.select().from(suspensionHistory).where(eq(suspensionHistory.userId, userId)).orderBy(desc(suspensionHistory.id)).limit(100);
  return rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString(), suspendedUntil: row.suspendedUntil?.toISOString() ?? null }));
}

export async function adminSetRole(
  actorId: number,
  targetId: number,
  role: "admin" | "user"
) {
  if (actorId === targetId && role === "user") {
    throw new Error(
      "Você não pode remover o seu próprio acesso administrativo"
    );
  }
  const d = await db();
  if (role === "admin") {
    const [target] = await d.select({ suspendedUntil: users.suspendedUntil }).from(users).where(eq(users.id, targetId)).limit(1);
    if (target?.suspendedUntil && target.suspendedUntil.getTime() > Date.now()) {
      throw new Error("Reative a conta antes de promovê-la a administradora");
    }
  }
  if (role === "user") {
    const [row] = await d
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .where(eq(users.role, "admin"));
    if (Number(row?.count ?? 0) <= 1)
      throw new Error("É necessário pelo menos um administrador");
  }
  await d.update(users).set({ role }).where(eq(users.id, targetId));
  await d.insert(adminAuditLog).values({
    actorId,
    action: "user.setRole",
    targetUserId: targetId,
    detail: `novo papel: ${role}`,
  });
  return { ok: true as const };
}

/** Recent administrative actions, newest first. */
export async function adminListAudit(limit = 50) {
  const d = await db();
  const rows = await d
    .select({
      id: adminAuditLog.id,
      actorId: adminAuditLog.actorId,
      actorName: users.name,
      action: adminAuditLog.action,
      targetUserId: adminAuditLog.targetUserId,
      detail: adminAuditLog.detail,
      createdAt: adminAuditLog.createdAt,
    })
    .from(adminAuditLog)
    .leftJoin(users, eq(users.id, adminAuditLog.actorId))
    .orderBy(desc(adminAuditLog.id))
    .limit(Math.min(Math.max(limit, 1), 200));
  return rows.map(row => ({ ...row, createdAt: new Date(row.createdAt).toISOString() }));
}

export async function adminListChannels() {
  const d = await db();
  const rows = await d
    .select({
      id: conversations.id,
      title: conversations.title,
      description: conversations.description,
      inviteCode: conversations.inviteCode,
      ownerName: users.name,
      ownerUsername: users.username,
      createdAt: conversations.createdAt,
      lastMessageAt: conversations.lastMessageAt,
      members: sql<number>`(select count(*) from conversation_members cm where cm.conversationId = ${conversations.id})`,
      messageCount: sql<number>`(select count(*) from messages m where m.conversationId = ${conversations.id})`,
    })
    .from(conversations)
    .leftJoin(users, eq(users.id, conversations.ownerId))
    .where(and(eq(conversations.kind, "channel")))
    .orderBy(desc(conversations.lastMessageAt))
    .limit(100);
  return rows.map(row => ({
    ...row,
    owner: row.ownerName || row.ownerUsername || "—",
    createdAt: new Date(row.createdAt).toISOString(),
    lastMessageAt: new Date(row.lastMessageAt).toISOString(),
    members: Number(row.members),
    messageCount: Number(row.messageCount),
  }));
}

export async function adminListReports(view: "active" | "snoozed" | "all" = "active") {
  const d = await db();
  const rows = await d.select({
    id: abuseReports.id,
    reporterId: abuseReports.reporterId,
    targetUserId: abuseReports.targetUserId,
    conversationId: abuseReports.conversationId,
      messageId: abuseReports.messageId,
      storyId: abuseReports.storyId,
    reason: abuseReports.reason,
    details: abuseReports.details,
    status: abuseReports.status,
    reviewedBy: abuseReports.reviewedBy,
    createdAt: abuseReports.createdAt,
  }).from(abuseReports)
    .where(view === "active" ? or(eq(abuseReports.status, "open"), eq(abuseReports.status, "reviewing")) : view === "snoozed" ? eq(abuseReports.status, "snoozed") : undefined)
    .orderBy(desc(abuseReports.createdAt)).limit(100);
  return rows.map(row => ({ ...row, createdAt: new Date(row.createdAt).toISOString() }));
}

export async function adminSetReportStatus(
  actorId: number,
  reportId: number,
  status: "open" | "reviewing" | "snoozed" | "resolved" | "dismissed"
) {
  const d = await db();
  const [report] = await d.select({ id: abuseReports.id }).from(abuseReports).where(eq(abuseReports.id, reportId)).limit(1);
  if (!report) throw new Error("Denúncia não encontrada");
  await d.update(abuseReports).set({ status, reviewedBy: status === "open" ? null : actorId }).where(eq(abuseReports.id, reportId));
  return { ok: true as const };
}
