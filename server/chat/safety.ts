import { and, eq, or } from "drizzle-orm";
import { abuseReports, conversationMembers, messages, stories, userBlocks, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { findDirectContactIds } from "./privacy";

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

export async function getBlockStatus(userId: number, targetUserId: number) {
  if (userId === targetUserId) return { blockedByMe: false, blockedByPeer: false };
  const d = await db();
  const [mine, theirs] = await Promise.all([
    d.select({ id: userBlocks.id }).from(userBlocks)
      .where(and(eq(userBlocks.userId, userId), eq(userBlocks.blockedUserId, targetUserId))).limit(1),
    d.select({ id: userBlocks.id }).from(userBlocks)
      .where(and(eq(userBlocks.userId, targetUserId), eq(userBlocks.blockedUserId, userId))).limit(1),
  ]);
  return { blockedByMe: Boolean(mine[0]), blockedByPeer: Boolean(theirs[0]) };
}

export async function isBlockedBetween(userA: number, userB: number): Promise<boolean> {
  if (userA === userB) return false;
  const d = await db();
  const rows = await d.select({ id: userBlocks.id }).from(userBlocks).where(or(
    and(eq(userBlocks.userId, userA), eq(userBlocks.blockedUserId, userB)),
    and(eq(userBlocks.userId, userB), eq(userBlocks.blockedUserId, userA)),
  )).limit(1);
  return Boolean(rows[0]);
}

/** Returns every account blocked in either direction for this viewer. */
export async function listBlockedUserIds(userId: number): Promise<Set<number>> {
  const d = await db();
  const rows = await d
    .select({ userId: userBlocks.userId, blockedUserId: userBlocks.blockedUserId })
    .from(userBlocks)
    .where(or(eq(userBlocks.userId, userId), eq(userBlocks.blockedUserId, userId)));
  return new Set(
    rows.map(row => (row.userId === userId ? row.blockedUserId : row.userId))
  );
}

export async function setUserBlocked(userId: number, targetUserId: number, blocked: boolean) {
  if (userId === targetUserId) throw new Error("Você não pode bloquear a si mesmo");
  const d = await db();
  const target = await d.select({ id: users.id }).from(users).where(eq(users.id, targetUserId)).limit(1);
  if (!target[0]) throw new Error("Pessoa não encontrada");
  if (blocked) {
    await d.insert(userBlocks).values({ userId, blockedUserId: targetUserId })
      .onDuplicateKeyUpdate({ set: { createdAt: new Date() } });
  } else {
    await d.delete(userBlocks).where(and(eq(userBlocks.userId, userId), eq(userBlocks.blockedUserId, targetUserId)));
  }
  return { blocked };
}

export type ReportReason = "spam" | "harassment" | "inappropriate" | "impersonation" | "other";

export async function submitAbuseReport(input: {
  reporterId: number;
  targetUserId: number;
  conversationId?: number | null;
  messageId?: number | null;
  storyId?: number | null;
  reason: ReportReason;
  details?: string | null;
}) {
  if (input.reporterId === input.targetUserId) throw new Error("Você não pode denunciar a si mesmo");
  const d = await db();
  const target = await d.select({ id: users.id }).from(users).where(eq(users.id, input.targetUserId)).limit(1);
  if (!target[0]) throw new Error("Pessoa não encontrada");

  if (input.conversationId) {
    const reporterMembership = await d.select({ id: conversationMembers.id }).from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, input.reporterId))).limit(1);
    const targetMembership = await d.select({ id: conversationMembers.id }).from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, input.targetUserId))).limit(1);
    if (!reporterMembership[0] || !targetMembership[0]) throw new Error("Denúncia inválida para esta conversa");
  }

  if (input.messageId) {
    const message = await d.select({ id: messages.id, conversationId: messages.conversationId, senderId: messages.senderId })
      .from(messages).where(eq(messages.id, input.messageId)).limit(1);
    if (!message[0] || message[0].senderId !== input.targetUserId || (input.conversationId && message[0].conversationId !== input.conversationId)) {
      throw new Error("Mensagem não encontrada para denúncia");
    }
    if (!input.conversationId) {
      const reporterMembership = await d.select({ id: conversationMembers.id }).from(conversationMembers)
        .where(and(eq(conversationMembers.conversationId, message[0].conversationId), eq(conversationMembers.userId, input.reporterId))).limit(1);
      if (!reporterMembership[0]) throw new Error("Você não participa desta conversa");
    }
  }

  if (input.storyId) {
    const [story] = await d.select({ id: stories.id, userId: stories.userId })
      .from(stories).where(and(eq(stories.id, input.storyId), eq(stories.userId, input.targetUserId))).limit(1);
    if (!story) throw new Error("Story não encontrado para denúncia");
    const contacts = await findDirectContactIds(d, input.reporterId, [input.targetUserId]);
    if (!contacts.has(input.targetUserId) || await isBlockedBetween(input.reporterId, input.targetUserId)) {
      throw new Error("Você não tem acesso a este Story");
    }
  }
  if (Number(Boolean(input.messageId)) + Number(Boolean(input.storyId)) > 1) {
    throw new Error("A denúncia só pode apontar para um conteúdo por vez");
  }

  const [created] = await d.insert(abuseReports).values({
    reporterId: input.reporterId,
    targetUserId: input.targetUserId,
    conversationId: input.conversationId ?? null,
    messageId: input.messageId ?? null,
    storyId: input.storyId ?? null,
    reason: input.reason,
    details: input.details?.trim().slice(0, 2000) || null,
  });
  return { id: Number(created.insertId) };
}
