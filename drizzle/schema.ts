import {
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

/**
 * Users authenticate with e-mail + password (customers of the SaaS, not Manus accounts).
 * `openId` is kept as the stable internal handle required by the starter schema.
 */
export const users = mysqlTable(
  "users",
  {
    id: int("id").autoincrement().primaryKey(),
    openId: varchar("openId", { length: 64 }).notNull().unique(),
    username: varchar("username", { length: 32 }).notNull().unique(),
    phone: varchar("phone", { length: 16 }).unique(),
    name: text("name"),
    email: varchar("email", { length: 320 }).notNull().unique(),
    passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
    recoveryCodeHash: varchar("recoveryCodeHash", { length: 255 }),
    avatarUrl: text("avatarUrl"),
    bio: varchar("bio", { length: 160 }),
    loginMethod: varchar("loginMethod", { length: 64 }).default("password"),
    role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
    lastSeenAt: timestamp("lastSeenAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
    lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
  },
  table => [index("users_last_seen_idx").on(table.lastSeenAt)]
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const sessions = mysqlTable(
  "sessions",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    userId: int("userId").notNull(),
    tokenHash: varchar("tokenHash", { length: 128 }).notNull().unique(),
    expiresAt: timestamp("expiresAt").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("sessions_user_idx").on(table.userId), index("sessions_expires_idx").on(table.expiresAt)]
);

export const conversations = mysqlTable(
  "conversations",
  {
    id: int("id").autoincrement().primaryKey(),
    kind: mysqlEnum("kind", ["direct", "group", "channel"]).notNull(),
    title: varchar("title", { length: 120 }),
    description: text("description"),
    avatarUrl: text("avatarUrl"),
    ownerId: int("ownerId").notNull(),
    inviteCode: varchar("inviteCode", { length: 24 }).unique(),
    directKey: varchar("directKey", { length: 64 }).unique(),
    lastMessageAt: timestamp("lastMessageAt").defaultNow().notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("conversations_kind_idx").on(table.kind)]
);

export const conversationMembers = mysqlTable(
  "conversation_members",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    userId: int("userId").notNull(),
    role: mysqlEnum("role", ["owner", "admin", "member"]).default("member").notNull(),
    lastReadMessageId: int("lastReadMessageId").default(0).notNull(),
    archived: boolean("archived").default(false).notNull(),
    muted: boolean("muted").default(false).notNull(),
    joinedAt: timestamp("joinedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("members_conversation_user_idx").on(table.conversationId, table.userId),
    index("members_user_idx").on(table.userId),
  ]
);

export const messages = mysqlTable(
  "messages",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    senderId: int("senderId"),
    kind: mysqlEnum("kind", ["text", "image", "video", "file", "audio", "system"])
      .default("text")
      .notNull(),
    body: text("body"),
    attachmentKey: varchar("attachmentKey", { length: 512 }),
    attachmentName: varchar("attachmentName", { length: 255 }),
    attachmentMime: varchar("attachmentMime", { length: 128 }),
    attachmentSize: int("attachmentSize"),
    durationSec: int("durationSec"),
    replyToId: int("replyToId"),
    forwardedFromId: int("forwardedFromId"),
    forwardedFromTitle: varchar("forwardedFromTitle", { length: 120 }),
    pinnedAt: timestamp("pinnedAt"),
    editedAt: timestamp("editedAt"),
    deletedAt: timestamp("deletedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("messages_conversation_idx").on(table.conversationId, table.id),
    index("messages_sender_idx").on(table.senderId),
    index("messages_created_idx").on(table.createdAt),
    index("messages_reply_idx").on(table.replyToId),
  ]
);

export const reactions = mysqlTable(
  "reactions",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("messageId").notNull(),
    userId: int("userId").notNull(),
    emoji: varchar("emoji", { length: 16 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("reactions_message_user_emoji_idx").on(table.messageId, table.userId, table.emoji),
    index("reactions_message_idx").on(table.messageId),
  ]
);

export const notifications = mysqlTable(
  "notifications",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    conversationId: int("conversationId"),
    messageId: int("messageId"),
    type: mysqlEnum("type", ["message", "mention", "channel", "system"]).default("message").notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    body: varchar("body", { length: 320 }),
    readAt: timestamp("readAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("notifications_user_idx").on(table.userId, table.createdAt),
    index("notifications_unread_idx").on(table.userId, table.readAt),
  ]
);

/** Audit trail for privileged actions (role changes, demo data, channel ops). */
export const adminAuditLog = mysqlTable(
  "admin_audit_log",
  {
    id: int("id").autoincrement().primaryKey(),
    actorId: int("actorId").notNull(),
    action: varchar("action", { length: 64 }).notNull(),
    targetUserId: int("targetUserId"),
    detail: varchar("detail", { length: 500 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("admin_audit_actor_idx").on(table.actorId, table.createdAt)]
);



export const calls = mysqlTable(
  "calls",
  {
    id: varchar("id", { length: 32 }).primaryKey(),
    conversationId: int("conversationId").notNull(),
    callerId: int("callerId").notNull(),
    calleeId: int("calleeId").notNull(),
    mode: mysqlEnum("mode", ["audio", "video"]).notNull(),
    status: mysqlEnum("status", ["ringing", "accepted", "declined", "ended", "missed"]).default("ringing").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("calls_caller_idx").on(table.callerId, table.status), index("calls_callee_idx").on(table.calleeId, table.status)]
);

export const callSignals = mysqlTable(
  "call_signals",
  {
    id: int("id").autoincrement().primaryKey(),
    callId: varchar("callId", { length: 32 }).notNull(),
    senderId: int("senderId").notNull(),
    kind: mysqlEnum("kind", ["offer", "answer", "ice"]).notNull(),
    payload: text("payload").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("call_signals_call_idx").on(table.callId, table.id)]
);

export const groupCallSessions = mysqlTable(
  "group_call_sessions",
  {
    conversationId: int("conversationId").primaryKey(),
    callId: varchar("callId", { length: 32 }),
    roomName: varchar("roomName", { length: 64 }),
    mode: mysqlEnum("mode", ["audio", "video"]).default("audio").notNull(),
    status: mysqlEnum("status", ["active", "ended"]).default("ended").notNull(),
    startedBy: int("startedBy"),
    startedAt: timestamp("startedAt"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("group_call_call_id_idx").on(table.callId)]
);

export type Conversation = typeof conversations.$inferSelect;
export type ConversationMember = typeof conversationMembers.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Reaction = typeof reactions.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
