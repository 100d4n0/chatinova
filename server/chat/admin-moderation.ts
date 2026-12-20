import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { abuseReports, adminAuditLog, messages, notifications, sessions, stories, suspensionHistory, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { deletePrivateObject } from "./storage";

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

export async function adminRecordAudit(actorId: number, action: string, detail: string) {
  const d = await db();
  await d.insert(adminAuditLog).values({ actorId, action: action.slice(0, 64), detail: detail.slice(0, 500) });
}

export async function adminListUserSessions(userId: number) {
  const d = await db();
  const rows = await d.select({ id: sessions.id, createdAt: sessions.createdAt, expiresAt: sessions.expiresAt })
    .from(sessions).where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.createdAt)).limit(100);
  return rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString() }));
}

export async function adminRevokeUserSession(actorId: number, userId: number, sessionId: string) {
  const d = await db();
  const [row] = await d.select({ id: sessions.id }).from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId))).limit(1);
  if (!row) throw new Error("Sessão não encontrada ou já revogada");
  await d.delete(sessions).where(eq(sessions.id, row.id));
  await d.insert(adminAuditLog).values({ actorId, action: "session.revoke", targetUserId: userId, detail: "Sessão individual revogada pelo painel" });
  return { ok: true as const };
}

export async function adminRevokeAllUserSessions(actorId: number, userId: number) {
  const d = await db();
  await d.delete(sessions).where(eq(sessions.userId, userId));
  await d.insert(adminAuditLog).values({ actorId, action: "session.revokeAll", targetUserId: userId, detail: "Todas as sessões revogadas pelo painel" });
  return { ok: true as const };
}

export async function adminSetSuspension(actorId: number, userId: number, hours: number | null, reason: string | null, permanent = false) {
  const d = await db();
  const [target] = await d.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  if (!target) throw new Error("Usuário não encontrado");
  if (target.role === "admin") throw new Error("Contas administrativas não podem ser suspensas por este painel");
  const cleanReason = reason?.trim().slice(0, 500) || "";
  if (hours === null && !permanent) {
    if (!cleanReason) throw new Error("Informe o motivo da reativação");
    await d.transaction(async tx => {
      await tx.update(users).set({ suspendedUntil: null, suspensionPermanent: false, suspensionReason: null }).where(eq(users.id, userId));
      await tx.insert(suspensionHistory).values({ userId, actorId, action: "reactivated", permanent: false, suspendedUntil: null, reason: cleanReason });
    });
    await d.insert(adminAuditLog).values({ actorId, action: "user.reactivate", targetUserId: userId, detail: "Suspensão removida" });
    return { suspendedUntil: null };
  }
  if (!permanent && (hours === null || !Number.isInteger(hours) || hours < 1 || hours > 720)) throw new Error("Duração de suspensão inválida");
  if (!cleanReason) throw new Error("Informe o motivo da suspensão");
  const suspendedUntil = permanent ? null : new Date(Date.now() + (hours as number) * 60 * 60 * 1000);
  await d.transaction(async tx => {
    await tx.update(users).set({ suspendedUntil, suspensionPermanent: permanent, suspensionReason: cleanReason }).where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.insert(suspensionHistory).values({ userId, actorId, action: "suspended", permanent, suspendedUntil, reason: cleanReason });
    await tx.insert(adminAuditLog).values({ actorId, action: "user.suspend", targetUserId: userId, detail: `${permanent ? "permanente" : `${hours}h`}; ${cleanReason.slice(0, 350)}` });
  });
  return { suspendedUntil: suspendedUntil?.toISOString() ?? null, permanent };
}

export async function adminReportContext(reportId: number) {
  const d = await db();
  const [report] = await d.select({
    id: abuseReports.id, targetUserId: abuseReports.targetUserId,
    reporterId: abuseReports.reporterId, messageId: abuseReports.messageId,
    storyId: abuseReports.storyId, conversationId: abuseReports.conversationId,
  }).from(abuseReports).where(eq(abuseReports.id, reportId)).limit(1);
  if (!report) throw new Error("Denúncia não encontrada");
  const [target] = await d.select({ name: users.name, username: users.username }).from(users).where(eq(users.id, report.targetUserId)).limit(1);
  const [reporter] = await d.select({ name: users.name, username: users.username }).from(users).where(eq(users.id, report.reporterId)).limit(1);
  let content: { type: "message" | "story" | "conversation"; preview: string | null; kind?: string; createdAt?: string; deleted: boolean; hasMedia?: boolean; mediaMime?: string | null; mediaName?: string | null } | null = null;
  if (report.messageId) {
    const [row] = await d.select({ body: messages.body, kind: messages.kind, attachmentKey: messages.attachmentKey, attachmentMime: messages.attachmentMime, attachmentName: messages.attachmentName, createdAt: messages.createdAt, deletedAt: messages.deletedAt })
      .from(messages).where(and(eq(messages.id, report.messageId), eq(messages.senderId, report.targetUserId))).limit(1);
    if (row) content = { type: "message", preview: row.body?.slice(0, 1000) ?? null, kind: row.kind, createdAt: row.createdAt.toISOString(), deleted: Boolean(row.deletedAt), hasMedia: Boolean(row.attachmentKey) && !row.deletedAt, mediaMime: row.attachmentMime, mediaName: row.attachmentName };
  } else if (report.storyId) {
    const [row] = await d.select({ body: stories.body, kind: stories.kind, attachmentKey: stories.attachmentKey, attachmentMime: stories.attachmentMime, createdAt: stories.createdAt, deletedAt: stories.deletedAt })
      .from(stories).where(and(eq(stories.id, report.storyId), eq(stories.userId, report.targetUserId))).limit(1);
    if (row) content = { type: "story", preview: row.body?.slice(0, 1000) ?? null, kind: row.kind, createdAt: row.createdAt.toISOString(), deleted: Boolean(row.deletedAt), hasMedia: Boolean(row.attachmentKey) && !row.deletedAt, mediaMime: row.attachmentMime, mediaName: null };
  } else if (report.conversationId) {
    content = { type: "conversation", preview: `Conversa #${report.conversationId}`, deleted: false };
  }
  return { target: target ? { ...target, id: report.targetUserId } : null, reporter: reporter ? { ...reporter, id: report.reporterId } : null, content };
}

/** Resolves report media only for the authenticated admin HTTP stream. */
export async function adminReportMedia(reportId: number) {
  const d = await db();
  const [report] = await d.select({ targetUserId: abuseReports.targetUserId, messageId: abuseReports.messageId, storyId: abuseReports.storyId })
    .from(abuseReports).where(eq(abuseReports.id, reportId)).limit(1);
  if (!report) throw new Error("Denúncia não encontrada");
  if (report.messageId) {
    const [message] = await d.select({ attachmentKey: messages.attachmentKey, attachmentMime: messages.attachmentMime, attachmentName: messages.attachmentName, deletedAt: messages.deletedAt })
      .from(messages).where(and(eq(messages.id, report.messageId), eq(messages.senderId, report.targetUserId))).limit(1);
    if (!message?.attachmentKey || message.deletedAt) return null;
    return { type: "message" as const, key: message.attachmentKey, mimeType: message.attachmentMime || "application/octet-stream", fileName: message.attachmentName || "arquivo" };
  }
  if (report.storyId) {
    const [story] = await d.select({ attachmentKey: stories.attachmentKey, attachmentMime: stories.attachmentMime, deletedAt: stories.deletedAt })
      .from(stories).where(and(eq(stories.id, report.storyId), eq(stories.userId, report.targetUserId))).limit(1);
    if (!story?.attachmentKey || story.deletedAt) return null;
    return { type: "story" as const, key: story.attachmentKey, mimeType: story.attachmentMime || "", fileName: "story" };
  }
  return null;
}

export async function adminModerateReport(actorId: number, reportId: number, action: "warn" | "remove_content" | "suspend", durationHours?: number, reason?: string) {
  const d = await db();
  const [report] = await d.select({ id: abuseReports.id, targetUserId: abuseReports.targetUserId, messageId: abuseReports.messageId, storyId: abuseReports.storyId })
    .from(abuseReports).where(eq(abuseReports.id, reportId)).limit(1);
  if (!report) throw new Error("Denúncia não encontrada");
  if (action === "warn") {
    await d.insert(notifications).values({ userId: report.targetUserId, type: "system", title: "Aviso da moderação", body: "Uma denúncia foi analisada. Revise as regras da comunidade." });
    await d.insert(adminAuditLog).values({ actorId, action: "moderation.warn", targetUserId: report.targetUserId, detail: `denúncia #${reportId}` });
  } else if (action === "remove_content") {
    if (report.messageId) {
      const [message] = await d.select({ id: messages.id, attachmentKey: messages.attachmentKey }).from(messages).where(and(eq(messages.id, report.messageId), eq(messages.senderId, report.targetUserId))).limit(1);
      if (!message) throw new Error("Mensagem não encontrada");
      await d.update(messages).set({ deletedAt: new Date(), body: null, attachmentKey: null, attachmentName: null, attachmentMime: null, attachmentSize: null, pinnedAt: null }).where(eq(messages.id, message.id));
      if (message.attachmentKey) await deletePrivateObject(message.attachmentKey).catch(() => undefined);
    } else if (report.storyId) {
      const [story] = await d.select({ id: stories.id, attachmentKey: stories.attachmentKey }).from(stories).where(and(eq(stories.id, report.storyId), eq(stories.userId, report.targetUserId), isNull(stories.deletedAt))).limit(1);
      if (!story) throw new Error("Story não encontrado ou já removido");
      await d.update(stories).set({ deletedAt: new Date() }).where(eq(stories.id, story.id));
      if (story.attachmentKey) await deletePrivateObject(story.attachmentKey).catch(() => undefined);
    } else throw new Error("Esta denúncia não aponta para uma mensagem ou Story que possa ser removido");
    await d.insert(adminAuditLog).values({ actorId, action: "moderation.removeContent", targetUserId: report.targetUserId, detail: `conteúdo da denúncia #${reportId}` });
  } else {
    await adminSetSuspension(actorId, report.targetUserId, durationHours ?? 24, reason || `Denúncia #${reportId}`);
  }
  await d.update(abuseReports).set({ status: "resolved", reviewedBy: actorId }).where(eq(abuseReports.id, reportId));
  return { ok: true as const };
}
