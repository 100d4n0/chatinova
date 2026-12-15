import type { Row, Snapshot, PurgePlan, PurgeTargetIdentity } from "./unverified-purge-plan.js";
import { buildUnverifiedPurgePlan } from "./unverified-purge-plan.js";
import type { PoolConnection } from "mysql2/promise";

// Explicit column allowlist: message bodies, report details, tokens, names and
// phone values are neither selected for display nor written to logs.
const SNAPSHOT_COLUMNS: Record<string, string[]> = {
  users: ["id", "phone", "phoneVerifiedAt", "avatarUrl"],
  sessions: ["id", "userId"],
  conversations: ["id", "ownerId", "avatarUrl"],
  conversation_members: ["id", "conversationId", "userId", "role", "lastReadMessageId"],
  user_blocks: ["id", "userId", "blockedUserId"],
  abuse_reports: ["id", "reporterId", "targetUserId", "reviewedBy", "conversationId", "messageId"],
  push_devices: ["id", "userId"],
  messages: ["id", "conversationId", "senderId", "attachmentKey", "replyToId", "forwardedFromId"],
  scheduled_messages: ["id", "conversationId", "senderId", "messageId"],
  hidden_messages: ["id", "messageId", "userId"],
  polls: ["id", "messageId"],
  poll_options: ["id", "messageId"],
  poll_votes: ["id", "messageId", "optionId", "userId"],
  stories: ["id", "userId", "attachmentKey"],
  story_views: ["id", "storyId", "viewerId"],
  reactions: ["id", "messageId", "userId"],
  notifications: ["id", "userId", "conversationId", "messageId"],
  conversation_topics: ["id", "conversationId", "createdBy"],
  chat_folders: ["id", "userId"],
  folder_conversations: ["id", "folderId", "userId", "conversationId"],
  admin_audit_log: ["id", "actorId", "targetUserId"],
  calls: ["id", "conversationId", "callerId", "calleeId"],
  call_signals: ["id", "callId", "senderId"],
  group_call_sessions: ["conversationId", "startedBy"],
  live_location_sessions: ["id", "conversationId", "userId"],
  otp_challenges: ["phone"],
};

const DELETE_KEY: Record<string, string> = {
  otp_challenges: "phone",
  calls: "id",
  group_call_sessions: "conversationId",
};

export async function loadPurgeSnapshot(connection: PoolConnection, lockRows = false): Promise<Snapshot> {
  const snapshot: Snapshot = {};
  for (const [table, columns] of Object.entries(SNAPSHOT_COLUMNS)) {
    const select = `SELECT ${columns.map(column => `\`${column}\``).join(", ")} FROM \`${table}\`${lockRows ? " FOR UPDATE" : ""}`;
    const [rows] = await connection.query(select);
    snapshot[table] = rows as Row[];
  }
  return snapshot;
}

export async function applyPurgePlanToConnection(connection: PoolConnection, plan: PurgePlan): Promise<void> {
  const allowedTables = new Set(Object.keys(SNAPSHOT_COLUMNS));
  for (const update of plan.updates) {
    if (!allowedTables.has(update.table) || !["ownerId", "role", "replyToId", "forwardedFromId", "lastReadMessageId", "messageId", "createdBy", "startedBy"].includes(update.column)) {
      throw new Error("Plano contém operação não permitida");
    }
    const [result] = await connection.execute(
      `UPDATE \`${update.table}\` SET \`${update.column}\` = ? WHERE \`${update.table === "group_call_sessions" ? "conversationId" : "id"}\` = ?`,
      [update.value, update.id],
    );
    if ((result as { affectedRows: number }).affectedRows !== 1) throw new Error("Escopo de atualização mudou");
  }

  // Children are deleted before their parent rows. The schema intentionally
  // has no FK cascades, so every child set is explicit and hash-covered.
  const order = [
    "call_signals", "scheduled_messages", "hidden_messages", "poll_votes", "poll_options", "polls",
    "story_views", "reactions", "notifications", "folder_conversations", "conversation_topics",
    "conversation_members", "user_blocks", "abuse_reports", "push_devices", "sessions", "chat_folders",
    "admin_audit_log", "live_location_sessions", "group_call_sessions", "calls", "messages", "stories",
    "conversations", "users", "otp_challenges",
  ];
  for (const table of order) {
    const values = plan.deletes[table] ?? [];
    if (!values.length) continue;
    const key = DELETE_KEY[table] ?? "id";
    for (let offset = 0; offset < values.length; offset += 500) {
      const batch = values.slice(offset, offset + 500);
      const placeholders = batch.map(() => "?").join(", ");
      const [result] = await connection.execute(
        `DELETE FROM \`${table}\` WHERE \`${key}\` IN (${placeholders})`, batch,
      );
      if ((result as { affectedRows: number }).affectedRows !== batch.length) throw new Error("Escopo de exclusão mudou");
    }
  }
}

export function makePurgePlan(snapshot: Snapshot, bucketName?: string, targetIdentity?: PurgeTargetIdentity) {
  return buildUnverifiedPurgePlan(snapshot, bucketName, targetIdentity);
}
