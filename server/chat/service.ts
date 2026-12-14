import { and, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  conversationMembers,
  conversations,
  messages,
  notifications,
  reactions,
  users,
  type Conversation,
  type ConversationMember,
  type Message,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { isPhoneColumnMissing, normalizePhoneSearch, normalizeUsernameSearch } from "../auth/phone";
import { signFileToken } from "../auth/file-token";
import { canModerateMessages, canPost, directKeyFor, getMembership, isAdminRole, type MemberRole } from "./permissions";
import { formatLastSeen, isOnline, typingUserIds } from "./presence";
import { attachmentKindMatches, isChatAttachmentKeyFor } from "./storage";

export const MAX_PINNED = 3;
export const PAGE_SIZE = 60;

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

export type PublicUser = {
  id: number;
  name: string | null;
  username: string;
  avatarUrl: string | null;
  bio: string | null;
  online: boolean;
  lastSeenLabel: string;
};

export function toPublicUser(row: {
  id: number;
  name: string | null;
  username: string;
  avatarUrl: string | null;
  bio?: string | null;
  lastSeenAt: Date | string | null;
}): PublicUser {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    avatarUrl: row.avatarUrl,
    bio: row.bio ?? null,
    online: isOnline(row.lastSeenAt),
    lastSeenLabel: formatLastSeen(row.lastSeenAt),
  };
}

export function messagePreview(message: {
  kind: string;
  body: string | null;
  attachmentName: string | null;
  deletedAt: Date | null;
}): string {
  if (message.deletedAt) return "Mensagem apagada";
  switch (message.kind) {
    case "image":
      return message.body?.trim() || "Foto";
    case "video":
      return message.body?.trim() || "Vídeo";
    case "audio":
      return "Mensagem de áudio";
    case "file":
      return message.attachmentName ? `Arquivo: ${message.attachmentName}` : "Arquivo";
    default:
      return message.body ?? "";
  }
}

export type ConversationSummary = {
  id: number;
  kind: "direct" | "group" | "channel";
  title: string;
  description: string | null;
  avatarUrl: string | null;
  role: MemberRole;
  archived: boolean;
  muted: boolean;
  unread: number;
  memberCount: number;
  pinnedCount: number;
  inviteCode: string | null;
  lastMessageAt: string;
  peer: PublicUser | null;
  lastMessage: {
    id: number;
    preview: string;
    senderId: number | null;
    senderName: string | null;
    kind: string;
    createdAt: string;
    deleted: boolean;
  } | null;
};

function displayTitle(conversation: Conversation, peer: PublicUser | null): string {
  if (conversation.kind === "direct") {
    return peer?.name || peer?.username || "Conversa";
  }
  return conversation.title || (conversation.kind === "channel" ? "Canal sem nome" : "Grupo sem nome");
}

export async function listConversations(userId: number): Promise<ConversationSummary[]> {
  const d = await db();
  const rows = await d
    .select({ conversation: conversations, member: conversationMembers })
    .from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(eq(conversationMembers.userId, userId));
  if (rows.length === 0) return [];

  const ids = rows.map(row => row.conversation.id);
  const directIds = rows.filter(row => row.conversation.kind === "direct").map(row => row.conversation.id);

  const lastRows = await d
    .select({ conversationId: messages.conversationId, maxId: sql<number>`max(${messages.id})` })
    .from(messages)
    .where(inArray(messages.conversationId, ids))
    .groupBy(messages.conversationId);
  const lastIds = lastRows.map(row => Number(row.maxId)).filter(Boolean);

  const lastMessages = lastIds.length
    ? await d
        .select({ message: messages, senderName: users.name, senderUsername: users.username })
        .from(messages)
        .leftJoin(users, eq(users.id, messages.senderId))
        .where(inArray(messages.id, lastIds))
    : [];
  const lastByConversation = new Map(lastMessages.map(row => [row.message.conversationId, row]));

  const unreadRows = await d
    .select({ conversationId: messages.conversationId, unread: sql<number>`count(*)` })
    .from(messages)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, messages.conversationId),
        eq(conversationMembers.userId, userId)
      )
    )
    .where(
      and(
        inArray(messages.conversationId, ids),
        gt(messages.id, conversationMembers.lastReadMessageId),
        isNull(messages.deletedAt),
        sql`(${messages.senderId} is null or ${messages.senderId} <> ${userId})`
      )
    )
    .groupBy(messages.conversationId);
  const unreadByConversation = new Map(unreadRows.map(row => [row.conversationId, Number(row.unread)]));

  const memberRows = await d
    .select({ conversationId: conversationMembers.conversationId, count: sql<number>`count(*)` })
    .from(conversationMembers)
    .where(inArray(conversationMembers.conversationId, ids))
    .groupBy(conversationMembers.conversationId);
  const memberCountByConversation = new Map(memberRows.map(row => [row.conversationId, Number(row.count)]));

  const pinnedRows = await d
    .select({ conversationId: messages.conversationId, count: sql<number>`count(*)` })
    .from(messages)
    .where(and(inArray(messages.conversationId, ids), sql`${messages.pinnedAt} is not null`))
    .groupBy(messages.conversationId);
  const pinnedByConversation = new Map(pinnedRows.map(row => [row.conversationId, Number(row.count)]));

  const peerRows = directIds.length
    ? await d
        .select({
          conversationId: conversationMembers.conversationId,
          id: users.id,
          name: users.name,
          username: users.username,
          avatarUrl: users.avatarUrl,
          bio: users.bio,
          lastSeenAt: users.lastSeenAt,
        })
        .from(conversationMembers)
        .innerJoin(users, eq(users.id, conversationMembers.userId))
        .where(and(inArray(conversationMembers.conversationId, directIds), ne(conversationMembers.userId, userId)))
    : [];
  const peerByConversation = new Map(peerRows.map(row => [row.conversationId, toPublicUser(row)]));

  return rows
    .map(({ conversation, member }) => {
      const peer = peerByConversation.get(conversation.id) ?? null;
      const last = lastByConversation.get(conversation.id);
      return {
        id: conversation.id,
        kind: conversation.kind,
        title: displayTitle(conversation, peer),
        description: conversation.description,
        avatarUrl: conversation.kind === "direct" ? peer?.avatarUrl ?? null : conversation.avatarUrl,
        role: member.role,
        archived: member.archived,
        muted: member.muted,
        unread: unreadByConversation.get(conversation.id) ?? 0,
        memberCount: memberCountByConversation.get(conversation.id) ?? 1,
        pinnedCount: pinnedByConversation.get(conversation.id) ?? 0,
        inviteCode: conversation.kind === "direct" ? null : conversation.inviteCode,
        lastMessageAt: new Date(conversation.lastMessageAt).toISOString(),
        peer,
        lastMessage: last
          ? {
              id: last.message.id,
              preview: messagePreview(last.message),
              senderId: last.message.senderId,
              senderName: last.senderName || last.senderUsername,
              kind: last.message.kind,
              createdAt: new Date(last.message.createdAt).toISOString(),
              deleted: Boolean(last.message.deletedAt),
            }
          : null,
      } satisfies ConversationSummary;
    })
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
}

export type ReactionView = { emoji: string; count: number; mine: boolean };

export type MessageView = {
  id: number;
  conversationId: number;
  senderId: number | null;
  senderName: string | null;
  senderAvatar: string | null;
  kind: "text" | "image" | "video" | "file" | "audio" | "system";
  body: string | null;
  attachmentName: string | null;
  attachmentMime: string | null;
  attachmentSize: number | null;
  durationSec: number | null;
  replyTo: { id: number; body: string; senderName: string | null } | null;
  forwardedFromTitle: string | null;
  pinned: boolean;
  edited: boolean;
  deleted: boolean;
  createdAt: string;
  reactions: ReactionView[];
  mine: boolean;
  /** Short-lived token for `/api/files/:id?ft=...`; null when there is no attachment. */
  fileToken: string | null;
};

export async function getMessages(
  conversationId: number,
  userId: number,
  options: { beforeId?: number; limit?: number } = {}
): Promise<{ messages: MessageView[]; hasMore: boolean }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");

  const d = await db();
  const limit = Math.min(Math.max(options.limit ?? PAGE_SIZE, 1), 100);
  const where = options.beforeId
    ? and(eq(messages.conversationId, conversationId), lt(messages.id, options.beforeId))
    : eq(messages.conversationId, conversationId);

  const rows = await d
    .select({
      message: messages,
      senderName: users.name,
      senderUsername: users.username,
      senderAvatar: users.avatarUrl,
    })
    .from(messages)
    .leftJoin(users, eq(users.id, messages.senderId))
    .where(where)
    .orderBy(desc(messages.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  const ids = page.map(row => row.message.id);

  const reactionRows = ids.length
    ? await d.select().from(reactions).where(inArray(reactions.messageId, ids))
    : [];
  const reactionMap = new Map<number, Map<string, { count: number; mine: boolean }>>();
  for (const reaction of reactionRows) {
    const byEmoji = reactionMap.get(reaction.messageId) ?? new Map();
    const entry = byEmoji.get(reaction.emoji) ?? { count: 0, mine: false };
    entry.count += 1;
    if (reaction.userId === userId) entry.mine = true;
    byEmoji.set(reaction.emoji, entry);
    reactionMap.set(reaction.messageId, byEmoji);
  }

  const replyIds = page.map(row => row.message.replyToId).filter((id): id is number => Boolean(id));
  const replyRows = replyIds.length
    ? await d
        .select({ message: messages, senderName: users.name, senderUsername: users.username })
        .from(messages)
        .leftJoin(users, eq(users.id, messages.senderId))
        .where(inArray(messages.id, replyIds))
    : [];
  const replyMap = new Map(replyRows.map(row => [row.message.id, row]));

  const views: MessageView[] = page.map(({ message, senderName, senderUsername, senderAvatar }) => {
    const reply = message.replyToId ? replyMap.get(message.replyToId) : undefined;
    const emojiMap = reactionMap.get(message.id);
    return {
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      senderName: senderName || senderUsername || null,
      senderAvatar,
      kind: message.kind,
      body: message.body,
      attachmentName: message.attachmentName,
      attachmentMime: message.attachmentMime,
      attachmentSize: message.attachmentSize,
      durationSec: message.durationSec,
      replyTo: reply
        ? {
            id: reply.message.id,
            body: messagePreview(reply.message).slice(0, 140),
            senderName: reply.senderName || reply.senderUsername || null,
          }
        : null,
      forwardedFromTitle: message.forwardedFromTitle,
      pinned: Boolean(message.pinnedAt),
      edited: Boolean(message.editedAt),
      deleted: Boolean(message.deletedAt),
      createdAt: new Date(message.createdAt).toISOString(),
      reactions: emojiMap
        ? Array.from(emojiMap.entries()).map(([emoji, value]) => ({ emoji, ...value }))
        : [],
      mine: message.senderId === userId,
      fileToken: message.attachmentKey && !message.deletedAt ? signFileToken(message.id, userId) : null,
    };
  });

  return { messages: views, hasMore };
}

export async function getConversationHeader(conversationId: number, userId: number) {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  const d = await db();
  let peer: PublicUser | null = null;
  if (membership.conversation.kind === "direct") {
    const rows = await d
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        avatarUrl: users.avatarUrl,
        bio: users.bio,
        lastSeenAt: users.lastSeenAt,
      })
      .from(conversationMembers)
      .innerJoin(users, eq(users.id, conversationMembers.userId))
      .where(and(eq(conversationMembers.conversationId, conversationId), ne(conversationMembers.userId, userId)))
      .limit(1);
    peer = rows[0] ? toPublicUser(rows[0]) : null;
  }
  const memberRows = await d
    .select({ count: sql<number>`count(*)` })
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conversationId));
  const pinnedRows = await d
    .select()
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), sql`${messages.pinnedAt} is not null`))
    .orderBy(desc(messages.pinnedAt))
    .limit(MAX_PINNED);

  return {
    conversation: {
      id: membership.conversation.id,
      kind: membership.conversation.kind,
      title: displayTitle(membership.conversation, peer),
      description: membership.conversation.description,
      avatarUrl: membership.conversation.kind === "direct" ? peer?.avatarUrl ?? null : membership.conversation.avatarUrl,
      inviteCode: membership.conversation.inviteCode,
      role: membership.member.role,
      memberCount: Number(memberRows[0]?.count ?? 1),
      muted: membership.member.muted,
      archived: membership.member.archived,
    },
    peer,
    pinned: pinnedRows.map(message => ({
      id: message.id,
      preview: messagePreview(message),
      kind: message.kind,
    })),
  };
}

export type MemberPublic = PublicUser & { role: MemberRole };

export async function getMembers(conversationId: number, userId: number): Promise<MemberPublic[]> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  const d = await db();
  const rows = await d
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      avatarUrl: users.avatarUrl,
      bio: users.bio,
      lastSeenAt: users.lastSeenAt,
      role: conversationMembers.role,
    })
    .from(conversationMembers)
    .innerJoin(users, eq(users.id, conversationMembers.userId))
    .where(eq(conversationMembers.conversationId, conversationId));
  return rows
    .map(row => ({ ...toPublicUser(row), role: row.role }))
    .sort((a, b) => a.name?.localeCompare(b.name ?? "") ?? 0);
}

export async function getTyping(conversationId: number, userId: number): Promise<string[]> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) return [];
  const ids = typingUserIds(conversationId).filter(id => id !== userId);
  if (ids.length === 0) return [];
  const d = await db();
  const rows = await d
    .select({ name: users.name, username: users.username })
    .from(users)
    .where(inArray(users.id, ids));
  return rows.map(row => row.name || row.username);
}

type SendInput = {
  conversationId: number;
  body?: string | null;
  kind?: "text" | "image" | "video" | "file" | "audio";
  attachmentKey?: string | null;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentSize?: number | null;
  durationSec?: number | null;
  replyToId?: number | null;
};

export async function sendMessage(userId: number, input: SendInput): Promise<{ id: number }> {
  const membership = await getMembership(input.conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (!canPost(membership.conversation.kind, membership.member.role)) {
    throw new Error("Só administradores publicam neste canal");
  }

  const body = input.body?.trim() || null;
  const kind = input.kind ?? "text";
  if (!body && !input.attachmentKey) throw new Error("Escreva uma mensagem");
  if (body && body.length > 4000) throw new Error("Mensagem muito longa (máx. 4000)");
  if (kind !== "text" && !input.attachmentKey) throw new Error("Anexo inválido");
  if (kind === "text" && input.attachmentKey) throw new Error("Anexo sem tipo de mensagem");
  if (input.attachmentKey) {
    if (!isChatAttachmentKeyFor(input.attachmentKey, input.conversationId)) {
      throw new Error("Anexo inválido para esta conversa");
    }
    if (!attachmentKindMatches(kind, input.attachmentMime)) {
      throw new Error("Tipo de anexo incompatível com a mensagem");
    }
  }

  const d = await db();
  if (input.replyToId) {
    const reply = await d
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, input.replyToId), eq(messages.conversationId, input.conversationId)))
      .limit(1);
    if (!reply[0]) throw new Error("Mensagem citada não encontrada");
  }

  const [inserted] = await d.insert(messages).values({
    conversationId: input.conversationId,
    senderId: userId,
    kind,
    body,
    attachmentKey: input.attachmentKey ?? null,
    attachmentName: input.attachmentName ?? null,
    attachmentMime: input.attachmentMime ?? null,
    attachmentSize: input.attachmentSize ?? null,
    durationSec: input.durationSec ?? null,
    replyToId: input.replyToId ?? null,
  });

  const messageId = Number(inserted.insertId);
  await d
    .update(conversations)
    .set({ lastMessageAt: new Date() })
    .where(eq(conversations.id, input.conversationId));
  await d
    .update(conversationMembers)
    .set({ lastReadMessageId: messageId })
    .where(
      and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, userId))
    );

  await notifyMembers(input.conversationId, userId, messageId, body);
  return { id: messageId };
}

async function notifyMembers(
  conversationId: number,
  senderId: number,
  messageId: number,
  body: string | null
): Promise<void> {
  const d = await db();
  const rows = await d
    .select({
      userId: conversationMembers.userId,
      muted: conversationMembers.muted,
      username: users.username,
    })
    .from(conversationMembers)
    .innerJoin(users, eq(users.id, conversationMembers.userId))
    .where(and(eq(conversationMembers.conversationId, conversationId), ne(conversationMembers.userId, senderId)));
  if (rows.length === 0) return;

  const [conversation] = await d
    .select({ title: conversations.title, kind: conversations.kind })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);
  const [sender] = await d.select({ name: users.name, username: users.username }).from(users).where(eq(users.id, senderId)).limit(1);
  const senderLabel = sender?.name || sender?.username || "Alguém";
  const title = conversation?.kind === "channel" ? conversation.title || "Canal" : senderLabel;

  const targets = rows.filter(row => !row.muted);
  const mentionTargets = body
    ? targets.filter(row => new RegExp(`@${row.username}\\b`, "i").test(body))
    : [];

  const values = targets.slice(0, 100).map(row => ({
    userId: row.userId,
    conversationId,
    messageId,
    type: (mentionTargets.some(mention => mention.userId === row.userId)
      ? "mention"
      : conversation?.kind === "channel"
        ? "channel"
        : "message") as "message" | "mention" | "channel" | "system",
    title,
    body: body ? body.slice(0, 200) : "Novo anexo",
  }));
  if (values.length > 0) await d.insert(notifications).values(values);
}

export async function markRead(conversationId: number, userId: number): Promise<{ ok: true }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  const d = await db();
  const [row] = await d
    .select({ maxId: sql<number>`coalesce(max(${messages.id}), 0)` })
    .from(messages)
    .where(eq(messages.conversationId, conversationId));
  const maxId = Number(row?.maxId ?? 0);
  await d
    .update(conversationMembers)
    .set({ lastReadMessageId: maxId })
    .where(
      and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId))
    );
  await d
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.conversationId, conversationId),
        isNull(notifications.readAt)
      )
    );
  return { ok: true };
}

async function messageForMember(messageId: number, userId: number) {
  const d = await db();
  const rows = await d.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  const message = rows[0];
  if (!message) throw new Error("Mensagem não encontrada");
  const membership = await getMembership(message.conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  return { message, membership };
}

export async function toggleReaction(messageId: number, userId: number, emoji: string): Promise<{ active: boolean }> {
  const { message } = await messageForMember(messageId, userId);
  const clean = emoji.trim();
  if (!clean || clean.length > 8) throw new Error("Reação inválida");
  const d = await db();
  const existing = await d
    .select({ id: reactions.id })
    .from(reactions)
    .where(and(eq(reactions.messageId, messageId), eq(reactions.userId, userId), eq(reactions.emoji, clean)))
    .limit(1);
  if (existing[0]) {
    await d.delete(reactions).where(eq(reactions.id, existing[0].id));
    return { active: false };
  }
  await d.insert(reactions).values({ messageId, userId, emoji: clean });
  return { active: true };
}

export async function setPinned(messageId: number, userId: number, pinned: boolean): Promise<{ pinned: boolean }> {
  const { message, membership } = await messageForMember(messageId, userId);
  const allowed =
    membership.conversation.kind === "direct" || canModerateMessages(membership.conversation.kind, membership.member.role);
  if (!allowed) throw new Error("Sem permissão para fixar mensagens");
  const d = await db();
  if (pinned) {
    const [row] = await d
      .select({ count: sql<number>`count(*)` })
      .from(messages)
      .where(and(eq(messages.conversationId, message.conversationId), sql`${messages.pinnedAt} is not null`));
    if (Number(row?.count ?? 0) >= MAX_PINNED) {
      throw new Error(`Limite de ${MAX_PINNED} mensagens fixadas`);
    }
    await d.update(messages).set({ pinnedAt: new Date() }).where(eq(messages.id, messageId));
  } else {
    await d.update(messages).set({ pinnedAt: null }).where(eq(messages.id, messageId));
  }
  return { pinned };
}

export async function editMessage(messageId: number, userId: number, body: string): Promise<{ ok: true }> {
  const { message } = await messageForMember(messageId, userId);
  if (message.senderId !== userId) throw new Error("Só é possível editar suas mensagens");
  if (message.deletedAt) throw new Error("Mensagem apagada");
  if (message.kind !== "text") throw new Error("Só mensagens de texto podem ser editadas");
  const clean = body.trim();
  if (!clean) throw new Error("Escreva uma mensagem");
  const d = await db();
  await d.update(messages).set({ body: clean.slice(0, 4000), editedAt: new Date() }).where(eq(messages.id, messageId));
  return { ok: true };
}

export async function deleteMessage(messageId: number, userId: number): Promise<{ ok: true }> {
  const { message, membership } = await messageForMember(messageId, userId);
  const moderator = canModerateMessages(membership.conversation.kind, membership.member.role);
  if (message.senderId !== userId && !moderator) throw new Error("Sem permissão para apagar esta mensagem");
  const d = await db();
  await d
    .update(messages)
    .set({
      deletedAt: new Date(),
      body: null,
      attachmentKey: null,
      attachmentName: null,
      attachmentMime: null,
      attachmentSize: null,
      pinnedAt: null,
    })
    .where(eq(messages.id, messageId));
  return { ok: true };
}

export async function forwardMessage(
  messageId: number,
  userId: number,
  targetConversationIds: number[]
): Promise<{ forwarded: number }> {
  const { message, membership } = await messageForMember(messageId, userId);
  if (message.deletedAt) throw new Error("Mensagem apagada");
  const d = await db();
  const originTitle =
    membership.conversation.kind === "direct" ? "conversa direta" : membership.conversation.title || "conversa";
  let forwarded = 0;
  for (const targetId of targetConversationIds.slice(0, 10)) {
    const target = await getMembership(targetId, userId);
    if (!target || !canPost(target.conversation.kind, target.member.role)) continue;
    const [inserted] = await d.insert(messages).values({
      conversationId: targetId,
      senderId: userId,
      kind: message.kind,
      body: message.body,
      attachmentKey: message.attachmentKey,
      attachmentName: message.attachmentName,
      attachmentMime: message.attachmentMime,
      attachmentSize: message.attachmentSize,
      durationSec: message.durationSec,
      forwardedFromId: message.conversationId,
      forwardedFromTitle: originTitle,
    });
    await d.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, targetId));
    await notifyMembers(targetId, userId, Number(inserted.insertId), message.body);
    forwarded += 1;
  }
  if (forwarded === 0) throw new Error("Escolha uma conversa onde você possa enviar mensagens");
  return { forwarded };
}

export async function startDirect(userId: number, peerId: number): Promise<{ conversationId: number }> {
  if (userId === peerId) throw new Error("Escolha outra pessoa");
  const d = await db();
  const peer = await d.select({ id: users.id }).from(users).where(eq(users.id, peerId)).limit(1);
  if (!peer[0]) throw new Error("Usuário não encontrado");
  const key = directKeyFor(userId, peerId);
  const existing = await d.select().from(conversations).where(eq(conversations.directKey, key)).limit(1);
  if (existing[0]) return { conversationId: existing[0].id };
  const [inserted] = await d.insert(conversations).values({ kind: "direct", ownerId: userId, directKey: key });
  const conversationId = Number(inserted.insertId);
  await d.insert(conversationMembers).values([
    { conversationId, userId, role: "owner" },
    { conversationId, userId: peerId, role: "member" },
  ]);
  return { conversationId };
}

async function createConversation(
  userId: number,
  kind: "group" | "channel",
  input: { title: string; description?: string | null; memberIds?: number[] }
): Promise<{ conversationId: number }> {
  const title = input.title.trim();
  if (title.length < 2) throw new Error("Dê um nome com pelo menos 2 caracteres");
  const d = await db();
  const inviteCode = nanoid(10);
  const [inserted] = await d.insert(conversations).values({
    kind,
    title: title.slice(0, 120),
    description: input.description?.trim() || null,
    ownerId: userId,
    inviteCode,
  });
  const conversationId = Number(inserted.insertId);
  const uniqueMembers = Array.from(new Set((input.memberIds ?? []).filter(id => id !== userId))).slice(0, 200);
  const existing = uniqueMembers.length
    ? await d.select({ id: users.id }).from(users).where(inArray(users.id, uniqueMembers))
    : [];
  await d.insert(conversationMembers).values([
    { conversationId, userId, role: "owner" },
    ...existing.map(row => ({ conversationId, userId: row.id, role: "member" as const })),
  ]);
  await d.insert(messages).values({
    conversationId,
    senderId: null,
    kind: "system",
    body:
      kind === "channel"
        ? "Canal criado. Só administradores publicam aqui."
        : "Grupo criado. Convide o time para começar a conversa.",
  });
  return { conversationId };
}

export function createGroup(
  userId: number,
  input: { title: string; description?: string | null; memberIds?: number[] }
) {
  return createConversation(userId, "group", input);
}

export function createChannel(
  userId: number,
  input: { title: string; description?: string | null; memberIds?: number[] }
) {
  return createConversation(userId, "channel", input);
}

export async function joinByInvite(userId: number, code: string): Promise<{ conversationId: number }> {
  const clean = code.trim();
  if (!clean) throw new Error("Informe o código de convite");
  const d = await db();
  const rows = await d.select().from(conversations).where(eq(conversations.inviteCode, clean)).limit(1);
  const conversation = rows[0];
  if (!conversation) throw new Error("Convite não encontrado");
  const existing = await getMembership(conversation.id, userId);
  if (existing) return { conversationId: conversation.id };
  await d.insert(conversationMembers).values({ conversationId: conversation.id, userId, role: "member" });
  const [me] = await d.select({ name: users.name, username: users.username }).from(users).where(eq(users.id, userId)).limit(1);
  await d.insert(messages).values({
    conversationId: conversation.id,
    senderId: null,
    kind: "system",
    body: `${me?.name || me?.username || "Alguém"} entrou no ${conversation.kind === "channel" ? "canal" : "grupo"}.`,
  });
  return { conversationId: conversation.id };
}

export async function invitePreview(code: string) {
  const d = await db();
  const rows = await d.select().from(conversations).where(eq(conversations.inviteCode, code.trim())).limit(1);
  const conversation = rows[0];
  if (!conversation) return null;
  return {
    id: conversation.id,
    kind: conversation.kind,
    title: conversation.title,
    description: conversation.description,
  };
}

export async function addMembers(conversationId: number, userId: number, memberIds: number[]): Promise<{ added: number }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (!isAdminRole(membership.member.role)) throw new Error("Só administradores adicionam membros");
  if (membership.conversation.kind === "direct") throw new Error("Conversa direta não aceita novos membros");
  const d = await db();
  const unique = Array.from(new Set(memberIds.filter(id => id !== userId))).slice(0, 200);
  const valid = unique.length ? await d.select({ id: users.id }).from(users).where(inArray(users.id, unique)) : [];
  if (valid.length === 0) return { added: 0 };
  await d
    .insert(conversationMembers)
    .values(valid.map(row => ({ conversationId, userId: row.id, role: "member" as const })))
    .onDuplicateKeyUpdate({ set: { role: "member" } });
  return { added: valid.length };
}

export async function removeMember(conversationId: number, actorId: number, targetId: number): Promise<{ ok: true }> {
  const membership = await getMembership(conversationId, actorId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (!isAdminRole(membership.member.role)) throw new Error("Só administradores removem membros");
  if (membership.conversation.ownerId === targetId) throw new Error("O dono não pode ser removido");
  const d = await db();
  await d
    .delete(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, targetId)));
  return { ok: true };
}

export async function setMemberRole(
  conversationId: number,
  actorId: number,
  targetId: number,
  role: "admin" | "member"
): Promise<{ ok: true }> {
  const membership = await getMembership(conversationId, actorId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (membership.conversation.ownerId !== actorId) throw new Error("Só o dono altera papéis");
  if (targetId === actorId) throw new Error("Você já é o dono");
  const d = await db();
  await d
    .update(conversationMembers)
    .set({ role })
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, targetId)));
  return { ok: true };
}

export async function leaveConversation(conversationId: number, userId: number): Promise<{ ok: true }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) return { ok: true };
  const d = await db();
  await d
    .delete(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)));

  if (membership.conversation.kind === "direct") {
    await d.delete(conversations).where(eq(conversations.id, conversationId));
    await d.delete(messages).where(eq(messages.conversationId, conversationId));
    return { ok: true };
  }

  const remaining = await d
    .select({ userId: conversationMembers.userId, role: conversationMembers.role })
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conversationId));
  if (remaining.length === 0) {
    await d.delete(conversations).where(eq(conversations.id, conversationId));
    await d.delete(messages).where(eq(messages.conversationId, conversationId));
    return { ok: true };
  }
  if (membership.member.role === "owner") {
    const next = remaining.find(row => row.role === "admin") ?? remaining[0];
    await d.update(conversations).set({ ownerId: next.userId }).where(eq(conversations.id, conversationId));
    await d
      .update(conversationMembers)
      .set({ role: "owner" })
      .where(
        and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, next.userId))
      );
  }
  return { ok: true };
}

export async function updateConversation(
  conversationId: number,
  userId: number,
  input: { title?: string; description?: string | null }
): Promise<{ ok: true }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (!isAdminRole(membership.member.role)) throw new Error("Só administradores editam a conversa");
  if (membership.conversation.kind === "direct") throw new Error("Edite o seu perfil para mudar esta conversa");
  const title = input.title?.trim();
  if (title !== undefined && title.length < 2) throw new Error("Nome muito curto");
  const d = await db();
  await d
    .update(conversations)
    .set({
      ...(title !== undefined ? { title: title.slice(0, 120) } : {}),
      ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
    })
    .where(eq(conversations.id, conversationId));
  return { ok: true };
}

export async function setConversationFlags(
  conversationId: number,
  userId: number,
  flags: { archived?: boolean; muted?: boolean }
): Promise<{ ok: true }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  const d = await db();
  await d
    .update(conversationMembers)
    .set({
      ...(flags.archived !== undefined ? { archived: flags.archived } : {}),
      ...(flags.muted !== undefined ? { muted: flags.muted } : {}),
    })
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)));
  return { ok: true };
}

export async function searchUsers(userId: number, query: string): Promise<PublicUser[]> {
  const username = normalizeUsernameSearch(query);
  const phone = normalizePhoneSearch(query);
  if (!username && !phone) return [];
  const d = await db();
  const conditions = [
    ...(username ? [eq(users.username, username)] : []),
    // Exact match only: a `LIKE '%digits%'` would let anyone probe phone
    // numbers and discover profiles by guessing fragments.
    ...(phone
      ? [sql`replace(replace(replace(replace(replace(${users.phone}, '+', ''), ' ', ''), '-', ''), '(', ''), ')', '') = ${phone}`]
      : []),
  ];
  const searchCondition = or(...conditions);
  const selection = {
    id: users.id,
    name: users.name,
    username: users.username,
    avatarUrl: users.avatarUrl,
    bio: users.bio,
    lastSeenAt: users.lastSeenAt,
  };
  let rows;
  try {
    rows = await d
      .select(selection)
      .from(users)
      .where(and(ne(users.id, userId), searchCondition))
      .orderBy(desc(users.lastSeenAt))
      .limit(12);
  } catch (error) {
    if (!phone || !isPhoneColumnMissing(error)) throw error;
    if (!username) return [];
    rows = await d
      .select(selection)
      .from(users)
      .where(and(ne(users.id, userId), eq(users.username, username)))
      .orderBy(desc(users.lastSeenAt))
      .limit(12);
  }
  return rows.map(toPublicUser);
}

export async function listNotifications(userId: number) {
  const d = await db();
  const rows = await d
    .select({
      id: notifications.id,
      type: notifications.type,
      title: notifications.title,
      body: notifications.body,
      conversationId: notifications.conversationId,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.id))
    .limit(30);
  // Count every unread row, not only the 30 most recent ones shown in the panel.
  const [unreadRow] = await d
    .select({ count: sql<number>`count(*)` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  const unread = Number(unreadRow?.count ?? 0);
  return {
    unread,
    items: rows.map(row => ({
      ...row,
      createdAt: new Date(row.createdAt).toISOString(),
      read: Boolean(row.readAt),
    })),
  };
}

export async function markNotificationsRead(userId: number): Promise<{ ok: true }> {
  const d = await db();
  await d
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return { ok: true };
}

export async function totalUnread(userId: number): Promise<number> {
  const d = await db();
  const rows = await d
    .select({ unread: sql<number>`count(*)` })
    .from(messages)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, messages.conversationId),
        eq(conversationMembers.userId, userId)
      )
    )
    .where(
      and(
        gt(messages.id, conversationMembers.lastReadMessageId),
        isNull(messages.deletedAt),
        sql`(${messages.senderId} is null or ${messages.senderId} <> ${userId})`
      )
    );
  return Number(rows[0]?.unread ?? 0);
}
