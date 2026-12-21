import {
  boolean,
  double,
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
 * Users authenticate with a verified phone number and one-time SMS code.
 * Legacy e-mail/password columns remain nullable to preserve existing account data.
 * `openId` is kept as the stable internal handle required by the starter schema.
 */
export const users = mysqlTable(
  "users",
  {
    id: int("id").autoincrement().primaryKey(),
    openId: varchar("openId", { length: 64 }).notNull().unique(),
    username: varchar("username", { length: 32 }).notNull().unique(),
    phone: varchar("phone", { length: 16 }).unique(),
    phoneVerifiedAt: timestamp("phoneVerifiedAt"),
    name: text("name"),
    email: varchar("email", { length: 320 }).unique(),
    passwordHash: varchar("passwordHash", { length: 255 }),
    recoveryCodeHash: varchar("recoveryCodeHash", { length: 255 }),
    avatarUrl: text("avatarUrl"),
    bio: varchar("bio", { length: 160 }),
    hidePhoneFromNonContacts: boolean("hidePhoneFromNonContacts")
      .notNull()
      .default(false),
    loginMethod: varchar("loginMethod", { length: 64 }).default("password"),
    role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
    suspendedUntil: timestamp("suspendedUntil"),
    suspensionPermanent: boolean("suspensionPermanent").default(false).notNull(),
    suspensionReason: varchar("suspensionReason", { length: 500 }),
    lastSeenAt: timestamp("lastSeenAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
    lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
  },
  table => [index("users_last_seen_idx").on(table.lastSeenAt)]
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const suspensionHistory = mysqlTable(
  "suspension_history",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    actorId: int("actorId").notNull(),
    action: mysqlEnum("action", ["suspended", "reactivated"]).notNull(),
    permanent: boolean("permanent").notNull().default(false),
    suspendedUntil: timestamp("suspendedUntil"),
    reason: varchar("reason", { length: 500 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("suspension_history_user_idx").on(table.userId, table.createdAt)]
);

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
    disappearingTtlSeconds: int("disappearingTtlSeconds"),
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
    role: mysqlEnum("role", ["owner", "admin", "moderator", "member", "guest"])
      .default("member")
      .notNull(),
    lastReadMessageId: int("lastReadMessageId").default(0).notNull(),
    archived: boolean("archived").default(false).notNull(),
    muted: boolean("muted").default(false).notNull(),
    joinedAt: timestamp("joinedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("members_conversation_user_idx").on(
      table.conversationId,
      table.userId
    ),
    index("members_user_idx").on(table.userId),
  ]
);

export const groupSettings = mysqlTable(
  "group_settings",
  {
    conversationId: int("conversationId").primaryKey(),
    approvalRequired: boolean("approvalRequired").default(false).notNull(),
    allowLinks: boolean("allowLinks").default(true).notNull(),
    antiSpamEnabled: boolean("antiSpamEnabled").default(false).notNull(),
    maxMessages: int("maxMessages").default(20).notNull(),
    windowSeconds: int("windowSeconds").default(60).notNull(),
    mediaApprovalRequired: boolean("mediaApprovalRequired").default(false).notNull(),
    updatedBy: int("updatedBy"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
);

export const groupMemberPermissions = mysqlTable(
  "group_member_permissions",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    userId: int("userId").notNull(),
    canSendMessages: boolean("canSendMessages").default(true).notNull(),
    canSendMedia: boolean("canSendMedia").default(true).notNull(),
    canSendLinks: boolean("canSendLinks").default(true).notNull(),
    canModerate: boolean("canModerate").default(false).notNull(),
    updatedBy: int("updatedBy"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("group_member_permissions_unique").on(table.conversationId, table.userId)],
);

export const groupInvites = mysqlTable(
  "group_invites",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    code: varchar("code", { length: 64 }).notNull().unique(),
    createdBy: int("createdBy").notNull(),
    expiresAt: timestamp("expiresAt"),
    maxUses: int("maxUses"),
    uses: int("uses").default(0).notNull(),
    revokedAt: timestamp("revokedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("group_invites_conversation_idx").on(table.conversationId, table.createdAt)],
);

export const groupJoinRequests = mysqlTable(
  "group_join_requests",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    userId: int("userId").notNull(),
    inviteId: int("inviteId"),
    status: mysqlEnum("status", ["pending", "approved", "rejected", "cancelled"]).default("pending").notNull(),
    reviewedBy: int("reviewedBy"),
    reviewedAt: timestamp("reviewedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("group_join_requests_queue_idx").on(table.conversationId, table.status, table.createdAt)],
);

export const groupPermissionAudit = mysqlTable(
  "group_permission_audit",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    actorId: int("actorId").notNull(),
    targetUserId: int("targetUserId"),
    action: varchar("action", { length: 80 }).notNull(),
    detailsJson: text("detailsJson"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("group_permission_audit_scope_idx").on(table.conversationId, table.createdAt)],
);

export const userBlocks = mysqlTable(
  "user_blocks",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    blockedUserId: int("blockedUserId").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("user_blocks_pair_idx").on(table.userId, table.blockedUserId),
    index("user_blocks_blocked_idx").on(table.blockedUserId, table.userId),
  ]
);

export const abuseReports = mysqlTable(
  "abuse_reports",
  {
    id: int("id").autoincrement().primaryKey(),
    reporterId: int("reporterId").notNull(),
    targetUserId: int("targetUserId").notNull(),
    conversationId: int("conversationId"),
    messageId: int("messageId"),
    storyId: int("storyId"),
    reason: mysqlEnum("reason", ["spam", "harassment", "inappropriate", "impersonation", "other"]).notNull(),
    details: text("details"),
    status: mysqlEnum("status", ["open", "reviewing", "snoozed", "resolved", "dismissed"]).default("open").notNull(),
    reviewedBy: int("reviewedBy"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index("abuse_reports_status_idx").on(table.status, table.createdAt),
    index("abuse_reports_target_idx").on(table.targetUserId, table.createdAt),
  ]
);

export const pushDevices = mysqlTable(
  "push_devices",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    token: varchar("token", { length: 255 }).notNull(),
    platform: mysqlEnum("platform", ["android", "ios"]).notNull(),
    deviceId: varchar("deviceId", { length: 255 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("push_devices_token_idx").on(table.token),
    index("push_devices_user_idx").on(table.userId),
  ]
);

export const messages = mysqlTable(
  "messages",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    senderId: int("senderId"),
    kind: mysqlEnum("kind", [
      "text",
      "image",
      "video",
      "file",
      "audio",
      "voice",
      "sticker",
      "animation",
      "location",
      "contact",
      "system",
      "poll",
    ])
      .default("text")
      .notNull(),
    body: text("body"),
    attachmentKey: varchar("attachmentKey", { length: 512 }),
    attachmentName: varchar("attachmentName", { length: 255 }),
    attachmentMime: varchar("attachmentMime", { length: 128 }),
    attachmentSize: int("attachmentSize"),
    durationSec: int("durationSec"),
    /** Group topic. NULL keeps the message in "Geral" (legacy history too). */
    topicId: int("topicId"),
    replyToId: int("replyToId"),
    forwardedFromId: int("forwardedFromId"),
    forwardedFromTitle: varchar("forwardedFromTitle", { length: 120 }),
    pinnedAt: timestamp("pinnedAt"),
    expiresAt: timestamp("expiresAt"),
    editedAt: timestamp("editedAt"),
    deletedAt: timestamp("deletedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("messages_conversation_idx").on(table.conversationId, table.id),
    index("messages_expiry_idx").on(table.expiresAt),
    index("messages_sender_idx").on(table.senderId),
    index("messages_created_idx").on(table.createdAt),
    index("messages_reply_idx").on(table.replyToId),
  ]
);

export const scheduledMessages = mysqlTable(
  "scheduled_messages",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    senderId: int("senderId").notNull(),
    body: text("body").notNull(),
    scheduledAt: timestamp("scheduledAt").notNull(),
    status: mysqlEnum("status", ["scheduled", "sent", "canceled", "failed"]).default("scheduled").notNull(),
    messageId: int("messageId"),
    lastError: varchar("lastError", { length: 240 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    sentAt: timestamp("sentAt"),
    canceledAt: timestamp("canceledAt"),
  },
  table => [
    index("scheduled_due_idx").on(table.status, table.scheduledAt, table.id),
    index("scheduled_sender_idx").on(table.senderId, table.conversationId, table.status, table.scheduledAt),
  ]
);

export const hiddenMessages = mysqlTable(
  "hidden_messages",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("messageId").notNull(),
    userId: int("userId").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("hidden_messages_message_user_idx").on(table.messageId, table.userId),
    index("hidden_messages_user_idx").on(table.userId, table.messageId),
  ]
);

export const polls = mysqlTable(
  "polls",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("messageId").notNull(),
    closedAt: timestamp("closedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("polls_message_idx").on(table.messageId),
  ]
);

export const pollOptions = mysqlTable(
  "poll_options",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("messageId").notNull(),
    label: varchar("label", { length: 100 }).notNull(),
    position: int("position").notNull(),
  },
  table => [
    uniqueIndex("poll_options_message_position_idx").on(table.messageId, table.position),
    index("poll_options_message_idx").on(table.messageId),
  ]
);

export const pollVotes = mysqlTable(
  "poll_votes",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("messageId").notNull(),
    optionId: int("optionId").notNull(),
    userId: int("userId").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("poll_votes_message_user_idx").on(table.messageId, table.userId),
    index("poll_votes_option_idx").on(table.optionId),
  ]
);

export const stories = mysqlTable(
  "stories",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    kind: mysqlEnum("kind", ["text", "image", "video"]).notNull(),
    body: varchar("body", { length: 500 }),
    attachmentKey: varchar("attachmentKey", { length: 512 }),
    attachmentMime: varchar("attachmentMime", { length: 128 }),
    expiresAt: timestamp("expiresAt").notNull(),
    deletedAt: timestamp("deletedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("stories_user_expiry_idx").on(table.userId, table.expiresAt),
    index("stories_expiry_idx").on(table.expiresAt),
  ]
);

export const storyViews = mysqlTable(
  "story_views",
  {
    id: int("id").autoincrement().primaryKey(),
    storyId: int("storyId").notNull(),
    viewerId: int("viewerId").notNull(),
    viewedAt: timestamp("viewedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("story_views_story_viewer_idx").on(
      table.storyId,
      table.viewerId
    ),
    index("story_views_story_idx").on(table.storyId),
    index("story_views_viewer_idx").on(table.viewerId),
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
    uniqueIndex("reactions_message_user_emoji_idx").on(
      table.messageId,
      table.userId,
      table.emoji
    ),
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
    type: mysqlEnum("type", ["message", "mention", "channel", "system"])
      .default("message")
      .notNull(),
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

/** Topics are a group-only way to split conversations; old messages stay in Geral. */
export const conversationTopics = mysqlTable(
  "conversation_topics",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    name: varchar("name", { length: 40 }).notNull(),
    createdBy: int("createdBy"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("topics_conversation_name_idx").on(
      table.conversationId,
      table.name
    ),
    index("topics_conversation_idx").on(table.conversationId),
  ]
);

/** Personal folders: each person organizes their own list of conversations. */
export const chatFolders = mysqlTable(
  "chat_folders",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    name: varchar("name", { length: 40 }).notNull(),
    position: int("position").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("folders_user_name_idx").on(table.userId, table.name),
    index("folders_user_idx").on(table.userId, table.position),
  ]
);

/**
 * A conversation lives in at most one folder per person. The unique key on
 * (userId, conversationId) is what enforces "no folder" vs "one folder"
 * without touching the conversation for other members.
 */
export const folderConversations = mysqlTable(
  "folder_conversations",
  {
    id: int("id").autoincrement().primaryKey(),
    folderId: int("folderId").notNull(),
    userId: int("userId").notNull(),
    conversationId: int("conversationId").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("folder_conversations_user_conversation_idx").on(
      table.userId,
      table.conversationId
    ),
    index("folder_conversations_folder_idx").on(table.folderId),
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

/** Low-cardinality daily counters; never stores phones, message text, or user IDs. */
export const adminOperationMetrics = mysqlTable(
  "admin_operation_metrics",
  {
    id: int("id").autoincrement().primaryKey(),
    bucketDay: varchar("bucketDay", { length: 10 }).notNull(),
    operation: varchar("operation", { length: 40 }).notNull(),
    platform: mysqlEnum("platform", ["web", "mobile", "unknown"]).notNull(),
    outcome: mysqlEnum("outcome", ["success", "failure", "rate_limited"]).notNull(),
    reason: varchar("reason", { length: 32 }).notNull(),
    count: int("count").default(0).notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("admin_operation_metric_key_idx").on(
      table.bucketDay,
      table.operation,
      table.platform,
      table.outcome,
      table.reason
    ),
    index("admin_operation_metric_day_idx").on(table.bucketDay),
  ]
);

export const calls = mysqlTable(
  "calls",
  {
    id: varchar("id", { length: 32 }).primaryKey(),
    conversationId: int("conversationId").notNull(),
    callerId: int("callerId").notNull(),
    calleeId: int("calleeId").notNull(),
    mode: mysqlEnum("mode", ["audio", "video"]).notNull(),
    status: mysqlEnum("status", [
      "ringing",
      "accepted",
      "declined",
      "ended",
      "missed",
    ])
      .default("ringing")
      .notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index("calls_caller_idx").on(table.callerId, table.status),
    index("calls_callee_idx").on(table.calleeId, table.status),
  ]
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

export const liveLocationSessions = mysqlTable(
  "live_location_sessions",
  {
    id: int("id").autoincrement().primaryKey(),
    conversationId: int("conversationId").notNull(),
    userId: int("userId").notNull(),
    sessionKey: varchar("sessionKey", { length: 64 }).notNull().unique(),
    latitude: double("latitude").notNull(),
    longitude: double("longitude").notNull(),
    accuracyMeters: double("accuracyMeters"),
    startedAt: timestamp("startedAt").notNull(),
    updatedAt: timestamp("updatedAt").notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
  },
  table => [
    uniqueIndex("live_location_owner_conversation_idx").on(table.conversationId, table.userId),
    index("live_location_expiry_idx").on(table.expiresAt),
    index("live_location_freshness_idx").on(table.conversationId, table.expiresAt, table.updatedAt),
  ]
);

export type Conversation = typeof conversations.$inferSelect;
export type ConversationMember = typeof conversationMembers.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Reaction = typeof reactions.$inferSelect;
export type Notification = typeof notifications.$inferSelect;

export const otpChallenges = mysqlTable(
  "otp_challenges",
  {
    phone: varchar("phone", { length: 16 }).primaryKey(),
    codeHash: varchar("codeHash", { length: 64 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    attempts: int("attempts").default(0).notNull(),
    consumedAt: timestamp("consumedAt"),
    status: mysqlEnum("status", ["pending", "used", "expired"]).default("pending").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("otp_challenges_expiry_idx").on(table.expiresAt)]
);

/** Configuração operacional global; segredos SMS são cifrados no servidor antes de persistir. */
export const appSettings = mysqlTable("app_settings", {
  id: int("id").primaryKey().default(1),
  mobileApiUrl: varchar("mobileApiUrl", { length: 2048 }),
  smsGatewayUrl: varchar("smsGatewayUrl", { length: 2048 }),
  smsGatewayApiKeyEncrypted: text("smsGatewayApiKeyEncrypted"),
  smsMessageTemplate: varchar("smsMessageTemplate", { length: 320 }),
  updatedBy: int("updatedBy"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const botAccounts = mysqlTable(
  "bot_accounts",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerId: int("ownerId").notNull(),
    userId: int("userId").notNull().unique(),
    name: varchar("name", { length: 80 }).notNull(),
    tokenHash: varchar("tokenHash", { length: 64 }).notNull().unique(),
    tokenPrefix: varchar("tokenPrefix", { length: 24 }).notNull(),
    apiScopesJson: text("apiScopesJson").notNull().default('["bot:read","messages:read","messages:write","groups:manage","webhooks:write"]'),
    webhookUrl: varchar("webhookUrl", { length: 2048 }),
    enabled: boolean("enabled").notNull().default(true),
    groupPrivacy: boolean("groupPrivacy").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("bot_accounts_owner_idx").on(table.ownerId)]
);

export const botRules = mysqlTable(
  "bot_rules",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    triggerType: mysqlEnum("triggerType", ["keyword", "contains", "any"]).notNull(),
    triggerText: varchar("triggerText", { length: 160 }),
    responseText: varchar("responseText", { length: 4000 }).notNull(),
    priority: int("priority").notNull().default(100),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("bot_rules_bot_idx").on(table.botId, table.enabled, table.priority)]
);

export const botCommands = mysqlTable(
  "bot_commands",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    command: varchar("command", { length: 32 }).notNull(),
    description: varchar("description", { length: 160 }).notNull(),
    responseText: varchar("responseText", { length: 4000 }),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("bot_commands_bot_command_idx").on(table.botId, table.command), index("bot_commands_bot_idx").on(table.botId, table.enabled)]
);

export const botMenus = mysqlTable(
  "bot_menus",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    title: varchar("title", { length: 120 }).notNull(),
    body: varchar("body", { length: 4000 }),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("bot_menus_bot_idx").on(table.botId, table.enabled)]
);

export const botMenuButtons = mysqlTable(
  "bot_menu_buttons",
  {
    id: int("id").autoincrement().primaryKey(),
    menuId: int("menuId").notNull(),
    label: varchar("label", { length: 80 }).notNull(),
    actionType: mysqlEnum("actionType", ["callback", "url", "reply", "phone", "location"]).notNull(),
    actionValue: varchar("actionValue", { length: 2048 }).notNull(),
    position: int("position").notNull().default(0),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("bot_menu_buttons_menu_idx").on(table.menuId, table.position)]
);

export const botFlows = mysqlTable(
  "bot_flows",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    triggerType: mysqlEnum("triggerType", ["command", "keyword", "contains", "any", "callback"]).notNull(),
    triggerText: varchar("triggerText", { length: 160 }),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("bot_flows_bot_idx").on(table.botId, table.enabled, table.triggerType)]
);

export const botFlowSteps = mysqlTable(
  "bot_flow_steps",
  {
    id: int("id").autoincrement().primaryKey(),
    flowId: int("flowId").notNull(),
    position: int("position").notNull(),
    kind: mysqlEnum("kind", ["message", "condition", "delay", "handoff", "end"]).notNull(),
    payloadJson: text("payloadJson").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("bot_flow_steps_position_idx").on(table.flowId, table.position)]
);

export const botTemplates = mysqlTable(
  "bot_templates",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    category: mysqlEnum("category", ["authentication", "utility", "marketing", "custom"]).notNull().default("custom"),
    language: varchar("language", { length: 16 }).notNull().default("pt_BR"),
    body: varchar("body", { length: 4000 }).notNull(),
    variablesJson: text("variablesJson"),
    status: mysqlEnum("status", ["draft", "pending", "approved", "rejected"]).notNull().default("draft"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("bot_templates_bot_name_language_idx").on(table.botId, table.name, table.language), index("bot_templates_bot_status_idx").on(table.botId, table.status)]
);

export const botCallbacks = mysqlTable(
  "bot_callbacks",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    messageId: int("messageId").notNull(),
    userId: int("userId").notNull(),
    data: varchar("data", { length: 2048 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    usedAt: timestamp("usedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("bot_callbacks_lookup_idx").on(table.botId, table.messageId, table.userId), index("bot_callbacks_expiry_idx").on(table.expiresAt)]
);

export const botWebhookDeliveries = mysqlTable(
  "bot_webhook_deliveries",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    event: varchar("event", { length: 64 }).notNull(),
    payloadJson: text("payloadJson").notNull(),
    status: mysqlEnum("status", ["pending", "delivered", "failed"]).notNull().default("pending"),
    attempts: int("attempts").notNull().default(0),
    lastError: varchar("lastError", { length: 500 }),
    nextAttemptAt: timestamp("nextAttemptAt"),
    deliveredAt: timestamp("deliveredAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("bot_webhook_delivery_queue_idx").on(table.status, table.nextAttemptAt, table.id), index("bot_webhook_delivery_bot_idx").on(table.botId, table.createdAt)]
);

export const botAutomationStates = mysqlTable(
  "bot_automation_states",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    conversationId: int("conversationId").notNull(),
    userId: int("userId").notNull(),
    flowId: int("flowId"),
    stepPosition: int("stepPosition").notNull().default(0),
    variablesJson: text("variablesJson").notNull(),
    attemptCount: int("attemptCount").notNull().default(0),
    status: mysqlEnum("status", ["active", "waiting", "handoff", "closed"]).notNull().default("active"),
    nextAttemptAt: timestamp("nextAttemptAt"),
    lastInteractionAt: timestamp("lastInteractionAt").defaultNow().notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("bot_automation_state_key_idx").on(table.botId, table.conversationId, table.userId), index("bot_automation_state_due_idx").on(table.status, table.nextAttemptAt)]
);

export const botSchedules = mysqlTable(
  "bot_schedules",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull().default("America/Sao_Paulo"),
    daysJson: varchar("daysJson", { length: 64 }).notNull().default("[1,2,3,4,5]"),
    startTime: varchar("startTime", { length: 5 }).notNull().default("08:00"),
    endTime: varchar("endTime", { length: 5 }).notNull().default("18:00"),
    awayText: varchar("awayText", { length: 4000 }),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("bot_schedule_bot_idx").on(table.botId)]
);

export const botModerationPolicies = mysqlTable(
  "bot_moderation_policies",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    conversationId: int("conversationId"),
    antiLink: boolean("antiLink").notNull().default(false),
    maxMessages: int("maxMessages").notNull().default(8),
    windowSeconds: int("windowSeconds").notNull().default(10),
    bannedWordsJson: text("bannedWordsJson").notNull(),
    autoBan: boolean("autoBan").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("bot_moderation_policy_scope_idx").on(table.botId, table.conversationId), index("bot_moderation_policy_bot_idx").on(table.botId, table.enabled)]
);

export const botModerationEvents = mysqlTable(
  "bot_moderation_events",
  {
    id: int("id").autoincrement().primaryKey(),
    botId: int("botId").notNull(),
    conversationId: int("conversationId").notNull(),
    userId: int("userId").notNull(),
    messageId: int("messageId").notNull(),
    reason: varchar("reason", { length: 32 }).notNull(),
    action: varchar("action", { length: 32 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("bot_moderation_events_scope_idx").on(table.botId, table.conversationId, table.createdAt)]
);

/** Jobs duráveis solicitados pelo painel; a execução ocorre somente no agente do host. */
export const adminUpdateJobs = mysqlTable(
  "admin_update_jobs",
  {
    id: varchar("id", { length: 32 }).primaryKey(),
    type: mysqlEnum("type", ["database", "web", "full"]).notNull(),
    requestedVersion: varchar("requestedVersion", { length: 128 }).notNull(),
    status: mysqlEnum("status", ["queued", "running", "succeeded", "failed", "rolled_back"]).notNull().default("queued"),
    summary: varchar("summary", { length: 1000 }),
    logs: text("logs"),
    requestedBy: int("requestedBy").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    startedAt: timestamp("startedAt"),
    finishedAt: timestamp("finishedAt"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("admin_update_jobs_status_idx").on(table.status, table.createdAt), index("admin_update_jobs_requested_by_idx").on(table.requestedBy)]
);
