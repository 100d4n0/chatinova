import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  conversationMembers,
  conversations,
  groupJoinRequests,
  groupSettings,
  hiddenMessages,
  messages,
  notifications,
  pollOptions,
  polls,
  pollVotes,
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
import { displayNameForViewer, findDirectContactIds, hasPhoneFallbackName, HIDDEN_PHONE_DISPLAY_NAME } from "./privacy";
import { attachmentKindMatches, isChatAttachmentKeyFor } from "./storage";
import { assertTopicInConversation } from "./topics";
import { isBlockedBetween } from "./safety";
import { assertValidAudioDuration } from "./audio";
import { getEffectiveGroupPermissions } from "./group-permissions";

export const MAX_PINNED = 3;
export const PAGE_SIZE = 60;
export const DISAPPEARING_TTL_OPTIONS = [86_400, 604_800, 7_776_000] as const;

function messageExpiresAt(ttlSeconds: number | null | undefined, sentAt = new Date()): Date | null {
  return ttlSeconds && DISAPPEARING_TTL_OPTIONS.includes(ttlSeconds as (typeof DISAPPEARING_TTL_OPTIONS)[number])
    ? new Date(sentAt.getTime() + ttlSeconds * 1000)
    : null;
}

function unexpiredMessages(now = new Date()) {
  return or(isNull(messages.expiresAt), gt(messages.expiresAt, now));
}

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
}, displayName: string | null = row.name): PublicUser {
  return {
    id: row.id,
    name: displayName,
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
  disappearingTtlSeconds: number | null;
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
    .where(and(inArray(messages.conversationId, ids), unexpiredMessages()))
    .groupBy(messages.conversationId);
  const lastIds = lastRows.map(row => Number(row.maxId)).filter(Boolean);

  const lastMessages = lastIds.length
    ? await d
        .select({ message: messages, senderName: users.name, senderUsername: users.username, senderPhone: users.phone, senderHidePhoneFromNonContacts: users.hidePhoneFromNonContacts })
        .from(messages)
        .leftJoin(users, eq(users.id, messages.senderId))
        .where(inArray(messages.id, lastIds))
    : [];
  const lastContactIds = await findDirectContactIds(d, userId, lastMessages.map(row => row.message.senderId).filter((id): id is number => id !== null));
  const hiddenPhonesByConversation = new Map<number, Set<string>>();
  for (const row of lastMessages) {
    const isGroup = rows.some(item => item.conversation.id === row.message.conversationId && item.conversation.kind === "group");
    if (isGroup && row.message.kind === "system" && row.message.body) {
      hiddenPhonesByConversation.set(row.message.conversationId, await hiddenPhonesInGroupForViewer(d, row.message.conversationId, userId));
    }
  }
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
        unexpiredMessages(),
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
    .where(and(inArray(messages.conversationId, ids), unexpiredMessages(), sql`${messages.pinnedAt} is not null`))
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
          phone: users.phone,
          hidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
        })
        .from(conversationMembers)
        .innerJoin(users, eq(users.id, conversationMembers.userId))
        .where(and(inArray(conversationMembers.conversationId, directIds), ne(conversationMembers.userId, userId)))
    : [];
  const peerByConversation = new Map(peerRows.map(row => [row.conversationId, toPublicUser(row, displayNameForViewer(row, userId, new Set([row.id])))]));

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
        disappearingTtlSeconds: conversation.disappearingTtlSeconds,
        lastMessageAt: new Date(conversation.lastMessageAt).toISOString(),
        peer,
        lastMessage: last
          ? {
              id: last.message.id,
              preview: messagePreview({ ...last.message, body: redactSystemPhone(last.message.body, hiddenPhonesByConversation.get(last.message.conversationId) ?? new Set()) }),
              senderId: last.message.senderId,
              senderName: senderNameForViewer({ id: last.message.senderId, name: last.senderName, username: last.senderUsername, phone: last.senderPhone, hidePhoneFromNonContacts: last.senderHidePhoneFromNonContacts }, userId, lastContactIds),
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
  kind: "text" | "image" | "video" | "file" | "audio" | "voice" | "sticker" | "animation" | "location" | "contact" | "system" | "poll";
  body: string | null;
  poll: {
    options: Array<{ id: number; label: string; voteCount: number; voters: Array<{ userId: number; name: string }> }>;
    totalVotes: number;
    myOptionId: number | null;
    closedAt: string | null;
  } | null;
  attachmentName: string | null;
  attachmentMime: string | null;
  attachmentSize: number | null;
  fileToken: string | null;
  durationSec: number | null;
  topicId: number | null;
  replyTo: { id: number; body: string; senderName: string | null } | null;
  forwardedFromTitle: string | null;
  pinned: boolean;
  edited: boolean;
  deleted: boolean;
  createdAt: string;
  expiresAt: string | null;
  reactions: ReactionView[];
  mine: boolean;
  readByPeer: boolean | null;
};

export async function getMessages(
  conversationId: number,
  userId: number,
  options: { beforeId?: number; limit?: number; topicId?: number | null; now?: Date } = {}
): Promise<{ messages: MessageView[]; hasMore: boolean }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");

  const now = options.now ?? new Date();
  const d = await db();
  let peerReadMessageId = 0;
  if (membership.conversation.kind === "direct") {
    const peerReadRows = await d
      .select({ lastReadMessageId: conversationMembers.lastReadMessageId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conversationId), ne(conversationMembers.userId, userId)))
      .limit(1);
    peerReadMessageId = peerReadRows[0]?.lastReadMessageId ?? 0;
  }
  const limit = Math.min(Math.max(options.limit ?? PAGE_SIZE, 1), 100);
  // In groups, `topicId: null` means the "Geral" tab; undefined means every
  // message (used by callers that do not know about topics, e.g. the app).
  const topicFilter =
    membership.conversation.kind === "group" && options.topicId !== undefined
      ? options.topicId === null
        ? isNull(messages.topicId)
        : eq(messages.topicId, options.topicId)
      : undefined;
  const where = and(
    options.beforeId
      ? and(eq(messages.conversationId, conversationId), lt(messages.id, options.beforeId))
      : eq(messages.conversationId, conversationId),
    ...(topicFilter ? [topicFilter] : [])
  );

  const rows = await d
    .select({
      message: messages,
      senderName: users.name,
      senderUsername: users.username,
      senderAvatar: users.avatarUrl,
      senderPhone: users.phone,
      senderHidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
    })
    .from(messages)
    .leftJoin(hiddenMessages, and(eq(hiddenMessages.messageId, messages.id), eq(hiddenMessages.userId, userId)))
    .leftJoin(users, eq(users.id, messages.senderId))
    .where(and(where, isNull(hiddenMessages.id), unexpiredMessages(now)))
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

  const pollIds = page.filter(row => row.message.kind === "poll").map(row => row.message.id);
  const pollMetaRows = pollIds.length ? await d.select().from(polls).where(inArray(polls.messageId, pollIds)) : [];
  const pollOptionRows = pollIds.length
    ? await d.select().from(pollOptions).where(inArray(pollOptions.messageId, pollIds)).orderBy(pollOptions.position)
    : [];
  const pollVoteRows = pollIds.length ? await d.select().from(pollVotes).where(inArray(pollVotes.messageId, pollIds)) : [];
  const voterRows = pollVoteRows.length
    ? await d.select({ id: users.id, name: users.name, username: users.username, phone: users.phone, hidePhoneFromNonContacts: users.hidePhoneFromNonContacts })
        .from(users).where(inArray(users.id, [...new Set(pollVoteRows.map(vote => vote.userId))]))
    : [];
  const voterContactIds = await findDirectContactIds(d, userId, voterRows.map(voter => voter.id));
  const voterNames = new Map(voterRows.map(voter => [voter.id, senderNameForViewer(
    { id: voter.id, name: voter.name, username: voter.username, phone: voter.phone, hidePhoneFromNonContacts: voter.hidePhoneFromNonContacts },
    userId,
    voterContactIds
  ) ?? "Participante"]));
  const pollByMessage = new Map<number, MessageView["poll"]>();
  for (const poll of pollMetaRows) {
    const options = pollOptionRows.filter(option => option.messageId === poll.messageId).map(option => {
      const votes = pollVoteRows.filter(vote => vote.optionId === option.id);
      return {
        id: option.id,
        label: option.label,
        voteCount: votes.length,
        voters: votes.map(vote => ({ userId: vote.userId, name: voterNames.get(vote.userId) ?? "Participante" })),
      };
    });
    pollByMessage.set(poll.messageId, {
      options,
      totalVotes: options.reduce((total, option) => total + option.voteCount, 0),
      myOptionId: pollVoteRows.find(vote => vote.messageId === poll.messageId && vote.userId === userId)?.optionId ?? null,
      closedAt: poll.closedAt ? new Date(poll.closedAt).toISOString() : null,
    });
  }

  const replyIds = page.map(row => row.message.replyToId).filter((id): id is number => Boolean(id));
  const replyRows = replyIds.length
    ? await d
        .select({ message: messages, senderName: users.name, senderUsername: users.username, senderPhone: users.phone, senderHidePhoneFromNonContacts: users.hidePhoneFromNonContacts })
        .from(messages)
        .leftJoin(users, eq(users.id, messages.senderId))
        .where(and(inArray(messages.id, replyIds), unexpiredMessages(now)))
    : [];
  const replyMap = new Map(replyRows.map(row => [row.message.id, row]));
  const directContactIds = await findDirectContactIds(d, userId, [...page.map(row => row.message.senderId), ...replyRows.map(row => row.message.senderId)].filter((id): id is number => id !== null));
  const hiddenSystemPhones = membership.conversation.kind === "group" && page.some(row => row.message.kind === "system" && row.message.body)
    ? await hiddenPhonesInGroupForViewer(d, conversationId, userId)
    : new Set<string>();

  const views: MessageView[] = page.map(({ message, senderName, senderUsername, senderAvatar, senderPhone, senderHidePhoneFromNonContacts }) => {
    const reply = message.replyToId ? replyMap.get(message.replyToId) : undefined;
    const emojiMap = reactionMap.get(message.id);
    return {
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      senderName: senderNameForViewer({ id: message.senderId, name: senderName, username: senderUsername, phone: senderPhone, hidePhoneFromNonContacts: senderHidePhoneFromNonContacts }, userId, directContactIds),
      senderAvatar,
      kind: message.kind,
      body: message.kind === "system" ? redactSystemPhone(message.body, hiddenSystemPhones) : message.body,
      poll: pollByMessage.get(message.id) ?? null,
      attachmentName: message.attachmentName,
      attachmentMime: message.attachmentMime,
      attachmentSize: message.attachmentSize,
      fileToken:
        message.attachmentKey && !message.deletedAt
          ? signFileToken(message.id, userId)
          : null,
      durationSec: message.durationSec,
      topicId: message.topicId ?? null,
      replyTo: reply
        ? {
            id: reply.message.id,
            body: messagePreview({ ...reply.message, body: reply.message.kind === "system" ? redactSystemPhone(reply.message.body, hiddenSystemPhones) : reply.message.body }).slice(0, 140),
            senderName: senderNameForViewer({ id: reply.message.senderId, name: reply.senderName, username: reply.senderUsername, phone: reply.senderPhone, hidePhoneFromNonContacts: reply.senderHidePhoneFromNonContacts }, userId, directContactIds),
          }
        : null,
      forwardedFromTitle: message.forwardedFromTitle,
      pinned: Boolean(message.pinnedAt),
      edited: Boolean(message.editedAt),
      deleted: Boolean(message.deletedAt),
      createdAt: new Date(message.createdAt).toISOString(),
      expiresAt: message.expiresAt ? new Date(message.expiresAt).toISOString() : null,
      reactions: emojiMap
        ? Array.from(emojiMap.entries()).map(([emoji, value]) => ({ emoji, ...value }))
        : [],
      mine: message.senderId === userId,
      readByPeer: membership.conversation.kind === "direct"
        ? message.senderId === userId && message.id <= peerReadMessageId
        : null,
    };
  });

  return { messages: views, hasMore };
}

export async function createPoll(
  userId: number,
  input: { conversationId: number; question: string; options: string[] }
): Promise<{ id: number }> {
  const membership = await getMembership(input.conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (membership.conversation.kind === "direct") throw new Error("Enquetes estão disponíveis apenas em grupos e canais");
  if (!canPost(membership.conversation.kind, membership.member.role)) throw new Error("Você não tem permissão para publicar neste canal");
  const question = input.question.trim();
  const options = input.options.map(option => option.trim());
  if (!question || question.length > 280) throw new Error("A pergunta deve ter de 1 a 280 caracteres");
  if (options.length < 2 || options.length > 10 || options.some(option => !option || option.length > 100)) {
    throw new Error("Informe de 2 a 10 opções, com até 100 caracteres cada");
  }
  if (new Set(options.map(option => option.toLocaleLowerCase())).size !== options.length) {
    throw new Error("As opções da enquete não podem se repetir");
  }

  const d = await db();
  const createdAt = new Date();
  const [inserted] = await d.transaction(async tx => {
    const [message] = await tx.insert(messages).values({
      conversationId: input.conversationId,
      senderId: userId,
      kind: "poll",
      body: question,
      createdAt,
      expiresAt: messageExpiresAt(membership.conversation.disappearingTtlSeconds, createdAt),
    });
    const id = Number(message.insertId);
    await tx.insert(polls).values({ messageId: id });
    await tx.insert(pollOptions).values(options.map((label, position) => ({ messageId: id, label, position })));
    await tx.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, input.conversationId));
    await tx.update(conversationMembers).set({ lastReadMessageId: id }).where(and(
      eq(conversationMembers.conversationId, input.conversationId),
      eq(conversationMembers.userId, userId)
    ));
    return [{ id }];
  });
  return inserted;
}

export async function votePoll(userId: number, messageId: number, optionId: number) {
  const d = await db();
  const [row] = await d.select({ message: messages, poll: polls })
    .from(messages)
    .innerJoin(polls, eq(polls.messageId, messages.id))
    .where(and(eq(messages.id, messageId), unexpiredMessages()))
    .limit(1);
  if (!row || row.message.kind !== "poll" || row.message.deletedAt) throw new Error("Enquete não encontrada");
  if (!await getMembership(row.message.conversationId, userId)) throw new Error("Você não participa desta conversa");
  if (row.poll.closedAt) throw new Error("Esta enquete está encerrada");
  const [option] = await d.select({ id: pollOptions.id }).from(pollOptions).where(and(
    eq(pollOptions.id, optionId),
    eq(pollOptions.messageId, messageId)
  )).limit(1);
  if (!option) throw new Error("Opção inválida para esta enquete");
  await d.insert(pollVotes).values({ messageId, optionId, userId }).onDuplicateKeyUpdate({
    set: { optionId, createdAt: new Date() },
  });
  return { ok: true as const };
}

export async function closePoll(userId: number, messageId: number) {
  const d = await db();
  const [row] = await d.select({ message: messages, poll: polls })
    .from(messages)
    .innerJoin(polls, eq(polls.messageId, messages.id))
    .where(and(eq(messages.id, messageId), unexpiredMessages()))
    .limit(1);
  if (!row || row.message.kind !== "poll" || row.message.deletedAt) throw new Error("Enquete não encontrada");
  const membership = await getMembership(row.message.conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (row.message.senderId !== userId && !canModerateMessages(membership.conversation.kind, membership.member.role)) {
    throw new Error("Somente quem criou a enquete ou um administrador pode encerrá-la");
  }
  if (!row.poll.closedAt) await d.update(polls).set({ closedAt: new Date() }).where(eq(polls.messageId, messageId));
  return { ok: true as const };
}

export async function searchMessages(
  conversationId: number,
  userId: number,
  query: string
): Promise<Array<{ id: number; body: string; createdAt: string; mine: boolean }>> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  const term = query.trim().slice(0, 120);
  if (term.length < 2) return [];
  const d = await db();
  const rows = await d
    .select({ id: messages.id, body: messages.body, createdAt: messages.createdAt, senderId: messages.senderId })
    .from(messages)
    .where(and(
      eq(messages.conversationId, conversationId),
      eq(messages.kind, "text"),
      isNull(messages.deletedAt),
      unexpiredMessages(),
      sql`${messages.body} like ${`%${term}%`}`
    ))
    .orderBy(desc(messages.id))
    .limit(50);
  return rows.flatMap(row => row.body ? [{
    id: row.id,
    body: row.body,
    createdAt: new Date(row.createdAt).toISOString(),
    mine: row.senderId === userId,
  }] : []);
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
      phone: users.phone,
      hidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
    })
      .from(conversationMembers)
      .innerJoin(users, eq(users.id, conversationMembers.userId))
      .where(and(eq(conversationMembers.conversationId, conversationId), ne(conversationMembers.userId, userId)))
      .limit(1);
    peer = rows[0] ? toPublicUser(rows[0], displayNameForViewer(rows[0], userId, new Set([rows[0].id]))) : null;
  }
  const memberRows = await d
    .select({ count: sql<number>`count(*)` })
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conversationId));
  const pinnedRows = await d
    .select()
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), unexpiredMessages(), sql`${messages.pinnedAt} is not null`))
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
      disappearingTtlSeconds: membership.conversation.disappearingTtlSeconds,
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
      phone: users.phone,
      hidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
      role: conversationMembers.role,
    })
    .from(conversationMembers)
    .innerJoin(users, eq(users.id, conversationMembers.userId))
    .where(eq(conversationMembers.conversationId, conversationId));
  const directContactIds = await findDirectContactIds(d, userId, rows.map(row => row.id));
  return rows
    .map(row => ({ ...toPublicUser(row, displayNameForViewer(row, userId, directContactIds)), role: row.role }))
    .sort((a, b) => a.name?.localeCompare(b.name ?? "") ?? 0);
}

export async function getTyping(conversationId: number, userId: number): Promise<string[]> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) return [];
  const ids = typingUserIds(conversationId).filter(id => id !== userId);
  if (ids.length === 0) return [];
  const d = await db();
  const rows = await d
    .select({ id: users.id, name: users.name, username: users.username, phone: users.phone, hidePhoneFromNonContacts: users.hidePhoneFromNonContacts })
    .from(users)
    .where(inArray(users.id, ids));
  const directContactIds = await findDirectContactIds(d, userId, rows.map(row => row.id));
  return rows.map(row => displayNameForViewer(row, userId, directContactIds));
}

type SendInput = {
  conversationId: number;
  body?: string | null;
  kind?: "text" | "image" | "video" | "file" | "audio" | "voice" | "sticker" | "animation" | "location" | "contact";
  attachmentKey?: string | null;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentSize?: number | null;
  durationSec?: number | null;
  topicId?: number | null;
  replyToId?: number | null;
};

export async function sendMessage(userId: number, input: SendInput): Promise<{ id: number }> {
  const membership = await getMembership(input.conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (membership.conversation.kind === "direct") {
    const peerRows = await db().then(d => d.select({ userId: conversationMembers.userId }).from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, input.conversationId), ne(conversationMembers.userId, userId))).limit(1));
    if (peerRows[0] && await isBlockedBetween(userId, peerRows[0].userId)) {
      throw new Error("Esta conversa está bloqueada");
    }
  }
  if (!canPost(membership.conversation.kind, membership.member.role)) {
    throw new Error("Só administradores publicam neste canal");
  }

  const body = input.body?.trim() || null;
  const kind = input.kind ?? "text";
  if (membership.conversation.kind === "group") {
    const policy = await getEffectiveGroupPermissions(input.conversationId, userId);
    if (!policy) throw new Error("Permissões do grupo indisponíveis");
    if (!policy.permissions.canSendMessages && !isAdminRole(membership.member.role)) throw new Error("Você não tem permissão para enviar mensagens neste grupo");
    const isMedia = kind !== "text" && kind !== "location" && kind !== "contact";
    if (isMedia && (!policy.permissions.canSendMedia || (policy.settings.mediaApprovalRequired && !isAdminRole(membership.member.role)))) throw new Error("Arquivos e mídias precisam de aprovação de um administrador");
    if (body && /(?:https?:\/\/|www\.)\S+/i.test(body) && (!policy.settings.allowLinks || !policy.permissions.canSendLinks) && !isAdminRole(membership.member.role)) throw new Error("Links estão bloqueados neste grupo");
    if (policy.settings.antiSpamEnabled && !isAdminRole(membership.member.role)) {
      const d = await db();
      const since = new Date(Date.now() - policy.settings.windowSeconds * 1000);
      const [recent] = await d.select({ count: sql<number>`count(*)` }).from(messages).where(and(eq(messages.conversationId, input.conversationId), eq(messages.senderId, userId), gt(messages.createdAt, since)));
      if (Number(recent?.count ?? 0) >= policy.settings.maxMessages) throw new Error("Limite anti-spam atingido; aguarde antes de enviar outra mensagem");
    }
  }
  assertValidAudioDuration(kind, input.durationSec);
  if (input.topicId != null) {
    if (membership.conversation.kind !== "group")
      throw new Error("Tópicos existem apenas em grupos");
    await assertTopicInConversation(input.conversationId, input.topicId);
  }
  if (!body && !input.attachmentKey) throw new Error("Escreva uma mensagem");
  if (body && body.length > 4000) throw new Error("Mensagem muito longa (máx. 4000)");
  if (kind !== "text" && kind !== "location" && kind !== "contact" && !input.attachmentKey) throw new Error("Anexo inválido");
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
  const sentAt = new Date();
  if (input.replyToId) {
    const reply = await d
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, input.replyToId), eq(messages.conversationId, input.conversationId), unexpiredMessages()))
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
    topicId: input.topicId ?? null,
    replyToId: input.replyToId ?? null,
    createdAt: sentAt,
    expiresAt: messageExpiresAt(membership.conversation.disappearingTtlSeconds, sentAt),
  });

  const messageId = Number(inserted.insertId);
  if (body) {
    void import("../bots/service")
      .then(({ processBotMessage }) => processBotMessage({ conversationId: input.conversationId, senderId: userId, messageId, body }))
      .catch(() => undefined);
  }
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
  const [sender] = await d.select({ id: users.id, name: users.name, username: users.username, phone: users.phone, hidePhoneFromNonContacts: users.hidePhoneFromNonContacts }).from(users).where(eq(users.id, senderId)).limit(1);
  const senderLabel = conversation?.kind !== "direct" && sender?.hidePhoneFromNonContacts && sender && hasPhoneFallbackName(sender)
    ? HIDDEN_PHONE_DISPLAY_NAME
    : sender?.name || sender?.username || "Alguém";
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

export async function setDisappearingMessages(
  conversationId: number,
  userId: number,
  ttlSeconds: number | null
): Promise<{ disappearingTtlSeconds: number | null }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (ttlSeconds !== null && !DISAPPEARING_TTL_OPTIONS.includes(ttlSeconds as (typeof DISAPPEARING_TTL_OPTIONS)[number])) {
    throw new Error("Escolha 24 horas, 7 dias, 90 dias ou desative");
  }
  if (membership.conversation.disappearingTtlSeconds === ttlSeconds) {
    return { disappearingTtlSeconds: ttlSeconds };
  }

  const d = await db();
  const changedAt = new Date();
  const durationLabel = ttlSeconds === 86_400 ? "24 horas" : ttlSeconds === 604_800 ? "7 dias" : ttlSeconds === 7_776_000 ? "90 dias" : null;
  const notice = durationLabel
    ? `Mensagens temporárias ativadas: mensagens novas se apagam após ${durationLabel}. Cópias e backups podem sobreviver.`
    : "Mensagens temporárias desativadas para novos envios.";
  await d.transaction(async tx => {
    await tx.update(conversations).set({ disappearingTtlSeconds: ttlSeconds }).where(eq(conversations.id, conversationId));
    const [inserted] = await tx.insert(messages).values({
      conversationId,
      senderId: null,
      kind: "system",
      body: notice,
      createdAt: changedAt,
      expiresAt: messageExpiresAt(ttlSeconds, changedAt),
    });
    const noticeId = Number(inserted.insertId);
    await tx.update(conversations).set({ lastMessageAt: changedAt }).where(eq(conversations.id, conversationId));
    await tx.update(conversationMembers).set({ lastReadMessageId: noticeId }).where(and(
      eq(conversationMembers.conversationId, conversationId),
      eq(conversationMembers.userId, userId),
    ));
  });
  return { disappearingTtlSeconds: ttlSeconds };
}

async function messageForMember(messageId: number, userId: number) {
  const d = await db();
  const rows = await d.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  const message = rows[0];
  if (!message) throw new Error("Mensagem não encontrada");
  if (message.expiresAt && message.expiresAt <= new Date()) throw new Error("Mensagem expirada");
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
      .where(and(eq(messages.conversationId, message.conversationId), sql`${messages.pinnedAt} is not null`, unexpiredMessages()));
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

export async function hideMessageForUser(messageId: number, userId: number): Promise<{ ok: true }> {
  await messageForMember(messageId, userId);
  const d = await db();
  await d.insert(hiddenMessages).values({ messageId, userId }).onDuplicateKeyUpdate({ set: { messageId } });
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
    const createdAt = new Date();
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
      createdAt,
      expiresAt: messageExpiresAt(target.conversation.disappearingTtlSeconds, createdAt),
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
  if (await isBlockedBetween(userId, peerId)) throw new Error("Não é possível iniciar esta conversa");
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

export async function joinByInvite(userId: number, code: string): Promise<{ conversationId: number; status?: "pending" | "joined" | "already_member" }> {
  const clean = code.trim();
  if (!clean) throw new Error("Informe o código de convite");
  const d = await db();
  const rows = await d.select().from(conversations).where(eq(conversations.inviteCode, clean)).limit(1);
  const conversation = rows[0];
  if (!conversation) throw new Error("Convite não encontrado");
  const existing = await getMembership(conversation.id, userId);
  if (existing) return { conversationId: conversation.id, status: "already_member" };
  const [settings] = await d.select().from(groupSettings).where(eq(groupSettings.conversationId, conversation.id)).limit(1);
  if (settings?.approvalRequired && conversation.kind === "group") {
    const [pending] = await d.select({ id: groupJoinRequests.id }).from(groupJoinRequests).where(and(eq(groupJoinRequests.conversationId, conversation.id), eq(groupJoinRequests.userId, userId), eq(groupJoinRequests.status, "pending"))).limit(1);
    if (!pending) await d.insert(groupJoinRequests).values({ conversationId: conversation.id, userId, inviteId: null });
    return { conversationId: conversation.id, status: "pending" };
  }
  await d.insert(conversationMembers).values({ conversationId: conversation.id, userId, role: "member" });
  const [me] = await d.select({ name: users.name, username: users.username, phone: users.phone, hidePhoneFromNonContacts: users.hidePhoneFromNonContacts }).from(users).where(eq(users.id, userId)).limit(1);
  const joinLabel = me?.hidePhoneFromNonContacts && hasPhoneFallbackName({ name: me.name, username: me.username ?? "", phone: me.phone })
    ? HIDDEN_PHONE_DISPLAY_NAME
    : me?.name || me?.username || "Alguém";
  const joinedAt = new Date();
  await d.insert(messages).values({
    conversationId: conversation.id,
    senderId: null,
    kind: "system",
    body: `${joinLabel} entrou no ${conversation.kind === "channel" ? "canal" : "grupo"}.`,
    createdAt: joinedAt,
    expiresAt: messageExpiresAt(conversation.disappearingTtlSeconds, joinedAt),
  });
  return { conversationId: conversation.id, status: "joined" };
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
  role: "admin" | "moderator" | "member" | "guest"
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
  const phone = query.trim().startsWith("@") ? null : normalizePhoneSearch(query);
  if (!username && !phone) return [];
  const d = await db();
  const conditions = [
    ...(username ? [eq(users.username, username)] : []),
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
    phone: users.phone,
    hidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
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
  const directContactIds = await findDirectContactIds(d, userId, rows.map(row => row.id));
  const phoneSearch = Boolean(phone) && !query.trim().startsWith("@");
  return rows
    .filter(row => !(phoneSearch && row.hidePhoneFromNonContacts && !directContactIds.has(row.id)))
    .map(row => toPublicUser(row, displayNameForViewer(row, userId, directContactIds)));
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
      conversationKind: conversations.kind,
      senderId: messages.senderId,
      senderName: users.name,
      senderUsername: users.username,
      senderPhone: users.phone,
      senderHidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
    })
    .from(notifications)
    .leftJoin(conversations, eq(conversations.id, notifications.conversationId))
    .leftJoin(messages, eq(messages.id, notifications.messageId))
    .leftJoin(users, eq(users.id, messages.senderId))
    .where(and(
      eq(notifications.userId, userId),
      or(
        isNull(notifications.messageId),
        and(isNotNull(messages.id), isNull(messages.deletedAt), unexpiredMessages()),
      ),
    ))
    .orderBy(desc(notifications.id))
    .limit(30);
  const directContactIds = await findDirectContactIds(d, userId, rows.map(row => row.senderId).filter((id): id is number => id !== null));
  const unread = rows.filter(row => !row.readAt).length;
  return {
    unread,
    items: rows.map(row => ({
      id: row.id,
      type: row.type,
      title: row.conversationKind === "channel"
        ? row.title
        : row.senderId !== null && row.senderUsername
          ? senderNameForViewer({ id: row.senderId, name: row.senderName, username: row.senderUsername, phone: row.senderPhone, hidePhoneFromNonContacts: row.senderHidePhoneFromNonContacts }, userId, directContactIds) ?? row.title
          : row.title.replace(/\+?\d[\d\s().-]{7,}\d/g, HIDDEN_PHONE_DISPLAY_NAME),
      body: row.body,
      conversationId: row.conversationId,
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
        unexpiredMessages(),
        sql`(${messages.senderId} is null or ${messages.senderId} <> ${userId})`
      )
    );
  return Number(rows[0]?.unread ?? 0);
}


function senderNameForViewer(
  user: { id: number | null; name: string | null; username: string | null; phone: string | null; hidePhoneFromNonContacts: boolean | null },
  viewerId: number,
  directContactIds: ReadonlySet<number>
): string | null {
  if (user.id === null || !user.username) return user.name || user.username || null;
  return displayNameForViewer({
    id: user.id,
    name: user.name,
    username: user.username,
    phone: user.phone,
    hidePhoneFromNonContacts: Boolean(user.hidePhoneFromNonContacts),
  }, viewerId, directContactIds);
}

async function hiddenPhonesInGroupForViewer(
  d: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  conversationId: number,
  viewerId: number
): Promise<Set<string>> {
  const members = await d.select({ id: users.id, phone: users.phone, hidePhoneFromNonContacts: users.hidePhoneFromNonContacts })
    .from(conversationMembers)
    .innerJoin(users, eq(users.id, conversationMembers.userId))
    .where(eq(conversationMembers.conversationId, conversationId));
  const directContactIds = await findDirectContactIds(d, viewerId, members.map(member => member.id));
  return new Set(members
    .filter(member => member.hidePhoneFromNonContacts && !directContactIds.has(member.id) && member.phone)
    .map(member => member.phone!));
}

function redactSystemPhone(body: string | null, hiddenPhones: ReadonlySet<string>): string | null {
  if (!body) return body;
  let redacted = body;
  for (const phone of hiddenPhones) redacted = redacted.replaceAll(phone, HIDDEN_PHONE_DISPLAY_NAME);
  return redacted;
}
