import { and, asc, eq, lte, ne, or, sql } from "drizzle-orm";
import {
  conversationMembers,
  conversations,
  messages,
  notifications,
  scheduledMessages,
  userBlocks,
  users,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { canPost, getMembership } from "./permissions";
import { hasPhoneFallbackName, HIDDEN_PHONE_DISPLAY_NAME } from "./privacy";
import { notifyMessageRecipients } from "./push";
import { isBlockedBetween } from "./safety";
import { DISAPPEARING_TTL_OPTIONS } from "./service";

const MAX_SCHEDULE_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SCHEDULED_PER_USER_CONVERSATION = 100;
const WORKER_BATCH_SIZE = 25;

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

function expiryAt(ttlSeconds: number | null, sentAt: Date): Date | null {
  return ttlSeconds && DISAPPEARING_TTL_OPTIONS.includes(ttlSeconds as (typeof DISAPPEARING_TTL_OPTIONS)[number])
    ? new Date(sentAt.getTime() + ttlSeconds * 1000)
    : null;
}

export type ScheduledMessageView = {
  id: number;
  conversationId: number;
  body: string;
  scheduledAt: string;
  status: "scheduled" | "failed";
  lastError: string | null;
};

export async function createScheduledMessage(
  userId: number,
  input: { conversationId: number; body: string; scheduledAt: string }
): Promise<{ id: number; scheduledAt: string }> {
  const membership = await getMembership(input.conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (!canPost(membership.conversation.kind, membership.member.role)) {
    throw new Error("Só administradores podem programar publicações neste canal");
  }
  const body = input.body.trim();
  if (!body || body.length > 4000) throw new Error("A mensagem deve ter de 1 a 4.000 caracteres");
  const scheduledAt = new Date(input.scheduledAt);
  const now = Date.now();
  if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= now) {
    throw new Error("Escolha um horário futuro");
  }
  if (scheduledAt.getTime() > now + MAX_SCHEDULE_AHEAD_MS) {
    throw new Error("É possível programar mensagens por até 30 dias");
  }
  if (membership.conversation.kind === "direct") {
    const d = await db();
    const peers = await d.select({ userId: conversationMembers.userId }).from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, input.conversationId), ne(conversationMembers.userId, userId))).limit(1);
    if (peers[0] && await isBlockedBetween(userId, peers[0].userId)) throw new Error("Esta conversa está bloqueada");
  }

  const d = await db();
  const [countRow] = await d.select({ count: sql<number>`count(*)` }).from(scheduledMessages).where(and(
    eq(scheduledMessages.senderId, userId),
    eq(scheduledMessages.conversationId, input.conversationId),
    eq(scheduledMessages.status, "scheduled"),
  ));
  if (Number(countRow?.count ?? 0) >= MAX_SCHEDULED_PER_USER_CONVERSATION) {
    throw new Error("Você já tem muitas mensagens programadas nesta conversa");
  }
  const [inserted] = await d.insert(scheduledMessages).values({
    conversationId: input.conversationId,
    senderId: userId,
    body,
    scheduledAt,
  });
  return { id: Number(inserted.insertId), scheduledAt: scheduledAt.toISOString() };
}

export async function listScheduledMessages(conversationId: number, userId: number): Promise<ScheduledMessageView[]> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  const d = await db();
  const rows = await d.select({
    id: scheduledMessages.id,
    conversationId: scheduledMessages.conversationId,
    body: scheduledMessages.body,
    scheduledAt: scheduledMessages.scheduledAt,
    status: scheduledMessages.status,
    lastError: scheduledMessages.lastError,
  }).from(scheduledMessages).where(and(
    eq(scheduledMessages.conversationId, conversationId),
    eq(scheduledMessages.senderId, userId),
    or(eq(scheduledMessages.status, "scheduled"), eq(scheduledMessages.status, "failed")),
  )).orderBy(asc(scheduledMessages.scheduledAt), asc(scheduledMessages.id)).limit(100);
  return rows.map(row => ({
    ...row,
    scheduledAt: new Date(row.scheduledAt).toISOString(),
    status: row.status as "scheduled" | "failed",
  }));
}

export async function cancelScheduledMessage(userId: number, scheduledId: number): Promise<{ canceled: true }> {
  const d = await db();
  await d.transaction(async tx => {
    const [row] = await tx.select({ id: scheduledMessages.id, status: scheduledMessages.status })
      .from(scheduledMessages)
      .where(and(eq(scheduledMessages.id, scheduledId), eq(scheduledMessages.senderId, userId)))
      .for("update")
      .limit(1);
    if (!row) throw new Error("Mensagem programada não encontrada");
    if (row.status !== "scheduled") throw new Error("Esta mensagem não pode mais ser cancelada");
    await tx.update(scheduledMessages).set({ status: "canceled", canceledAt: new Date() })
      .where(eq(scheduledMessages.id, scheduledId));
  });
  return { canceled: true };
}

type SentScheduledMessage = {
  conversationId: number;
  senderId: number;
  messageId: number;
  body: string;
  senderName: string;
};

export async function processDueScheduledMessages(): Promise<{ processed: number; sent: SentScheduledMessage[] }> {
  const d = await db();
  const now = new Date();
  return d.transaction(async tx => {
    const due = await tx.select().from(scheduledMessages)
      .where(and(eq(scheduledMessages.status, "scheduled"), lte(scheduledMessages.scheduledAt, now)))
      .orderBy(asc(scheduledMessages.scheduledAt), asc(scheduledMessages.id))
      .limit(WORKER_BATCH_SIZE)
      .for("update", { skipLocked: true });
    const sent: SentScheduledMessage[] = [];
    let processed = 0;

    for (const job of due) {
      const [membership] = await tx.select({ conversation: conversations, member: conversationMembers })
        .from(conversationMembers)
        .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
        .where(and(
          eq(conversationMembers.conversationId, job.conversationId),
          eq(conversationMembers.userId, job.senderId),
        )).limit(1);
      if (!membership || !canPost(membership.conversation.kind, membership.member.role)) {
        await tx.update(scheduledMessages).set({ status: "failed", lastError: "Sem permissão para enviar nesta conversa." })
          .where(eq(scheduledMessages.id, job.id));
        processed++;
        continue;
      }

      if (membership.conversation.kind === "direct") {
        const peers = await tx.select({ userId: conversationMembers.userId }).from(conversationMembers)
          .where(and(eq(conversationMembers.conversationId, job.conversationId), ne(conversationMembers.userId, job.senderId))).limit(1);
        const [block] = peers[0] ? await tx.select({ id: userBlocks.id }).from(userBlocks).where(or(
          and(eq(userBlocks.userId, job.senderId), eq(userBlocks.blockedUserId, peers[0].userId)),
          and(eq(userBlocks.userId, peers[0].userId), eq(userBlocks.blockedUserId, job.senderId)),
        )).limit(1) : [];
        if (block) {
          await tx.update(scheduledMessages).set({ status: "failed", lastError: "A conversa foi bloqueada antes do envio." })
            .where(eq(scheduledMessages.id, job.id));
          processed++;
          continue;
        }
      }

      const sentAt = new Date();
      const [inserted] = await tx.insert(messages).values({
        conversationId: job.conversationId,
        senderId: job.senderId,
        kind: "text",
        body: job.body,
        createdAt: sentAt,
        expiresAt: expiryAt(membership.conversation.disappearingTtlSeconds, sentAt),
      });
      const messageId = Number(inserted.insertId);
      await tx.update(conversations).set({ lastMessageAt: sentAt }).where(eq(conversations.id, job.conversationId));
      await tx.update(conversationMembers).set({ lastReadMessageId: messageId }).where(and(
        eq(conversationMembers.conversationId, job.conversationId),
        eq(conversationMembers.userId, job.senderId),
      ));

      const recipients = await tx.select({ userId: conversationMembers.userId, muted: conversationMembers.muted })
        .from(conversationMembers).where(and(
          eq(conversationMembers.conversationId, job.conversationId),
          ne(conversationMembers.userId, job.senderId),
          eq(conversationMembers.muted, false),
        ));
      if (recipients.length) {
        const [sender] = await tx.select({ name: users.name, username: users.username, phone: users.phone, hidePhoneFromNonContacts: users.hidePhoneFromNonContacts })
          .from(users).where(eq(users.id, job.senderId)).limit(1);
        const senderName = sender?.hidePhoneFromNonContacts && sender && hasPhoneFallbackName({ name: sender.name, username: sender.username ?? "", phone: sender.phone })
          ? HIDDEN_PHONE_DISPLAY_NAME
          : sender?.name || sender?.username || "Alguém";
        const title = membership.conversation.kind === "direct"
          ? senderName
          : membership.conversation.title || (membership.conversation.kind === "channel" ? "Canal" : "Grupo");
        await tx.insert(notifications).values(recipients.slice(0, 100).map(recipient => ({
          userId: recipient.userId,
          conversationId: job.conversationId,
          messageId,
          type: membership.conversation.kind === "channel" ? "channel" as const : "message" as const,
          title,
          body: job.body.slice(0, 200),
        })));
        sent.push({ conversationId: job.conversationId, senderId: job.senderId, messageId, body: job.body, senderName });
      }
      await tx.update(scheduledMessages).set({ status: "sent", messageId, sentAt, lastError: null })
        .where(eq(scheduledMessages.id, job.id));
      processed++;
    }
    return { processed, sent };
  });
}

let workerRunning = false;

export function startScheduledMessageWorker(): void {
  const tick = async () => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      const result = await processDueScheduledMessages();
      if (result.processed) console.info(`[Scheduled] Processed ${result.processed} due message(s)`);
      for (const sent of result.sent) {
        void notifyMessageRecipients({ ...sent, kind: "text" })
          .catch(error => console.error("[Scheduled] Push notification failed:", error));
      }
    } catch (error) {
      console.error("[Scheduled] Worker tick failed; due messages will be retried:", error);
    } finally {
      workerRunning = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), 10_000);
  timer.unref();
}
