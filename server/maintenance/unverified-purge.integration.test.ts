import { afterEach, describe, expect, it } from "vitest";
import mysql from "mysql2/promise";
import type { Connection } from "mysql2/promise";
import { loadPurgeSnapshot, applyPurgePlanToConnection } from "./unverified-purge-db";
import { buildUnverifiedPurgePlan } from "./unverified-purge-plan";

const enabled = process.env.NEXO_PURGE_INTEGRATION === "1";
const BUCKET = "purge-test-bucket";
let connection: Connection | null = null;
let transactionOpen = false;

async function countRows(sql: string, params: unknown[] = []): Promise<number> {
  if (!connection) throw new Error("Conexão de teste ausente");
  const [rows] = await connection.execute(sql, params);
  return Number((rows as Array<{ count: number }>)[0]?.count ?? 0);
}

describe.skipIf(!enabled)("unverified account purge integration (isolated DB only)", () => {
  afterEach(async () => {
    if (connection) {
      if (transactionOpen) await connection.rollback();
      transactionOpen = false;
      await connection.end();
      connection = null;
    }
  });

  it("removes personal dependencies, preserves shared records, transfers ownership, and rolls back", async () => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL ausente");
    const databaseName = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).at(-1) ?? "").toLowerCase();
    if (!/(^|[_-])(test|testing|integration)([_-]|$)/.test(databaseName)) {
      throw new Error("Teste exige schema descartável com sufixo/segmento test ou integration");
    }
    connection = await mysql.createConnection(url);
    await connection.beginTransaction();
    transactionOpen = true;

    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const phone = `+199${unique.replace(/\D/g, "").slice(-10)}`;
    const survivorPhone = `+188${unique.replace(/\D/g, "").slice(-10)}`;
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const avatarKey = `/${BUCKET}/public/avatars/${unique}/candidate.png`;
    const sharedAttachment = `private/chat/shared-${unique}.bin`;
    const uniqueAttachment = `private/chat/unique-${unique}.bin`;
    const privateAttachment = `private/chat/private-${unique}.bin`;
    const storyAttachment = `private/stories/${unique}/story.jpg`;
    const callId = `purge-${unique}`.slice(0, 32);
    const [candidateInsert] = await connection.execute(
      "INSERT INTO users (openId, username, phone, phoneVerifiedAt, avatarUrl) VALUES (?, ?, ?, NULL, ?)",
      [`purge-test-${unique}`, `purge-${unique}`.slice(0, 32), phone, avatarKey],
    );
    const candidateId = Number((candidateInsert as { insertId: number }).insertId);
    const [survivorInsert] = await connection.execute(
      "INSERT INTO users (openId, username, phone, phoneVerifiedAt) VALUES (?, ?, ?, NOW())",
      [`purge-survivor-${unique}`, `safe-${unique}`.slice(0, 32), survivorPhone],
    );
    const survivorId = Number((survivorInsert as { insertId: number }).insertId);
    const [conversationInsert] = await connection.execute(
      "INSERT INTO conversations (kind, ownerId, title, avatarUrl) VALUES ('group', ?, 'synthetic shared fixture', NULL)",
      [candidateId],
    );
    const conversationId = Number((conversationInsert as { insertId: number }).insertId);
    const [privateConversationInsert] = await connection.execute(
      "INSERT INTO conversations (kind, ownerId, title, avatarUrl) VALUES ('group', ?, 'synthetic private fixture', ?)",
      [candidateId, `/${BUCKET}/public/avatars/${unique}/conversation.png`],
    );
    const privateConversationId = Number((privateConversationInsert as { insertId: number }).insertId);
    await connection.execute(
      "INSERT INTO conversation_members (conversationId, userId, role) VALUES (?, ?, 'owner'), (?, ?, 'member'), (?, ?, 'owner')",
      [conversationId, candidateId, conversationId, survivorId, privateConversationId, candidateId],
    );
    const [candidateMessageInsert] = await connection.execute(
      "INSERT INTO messages (conversationId, senderId, kind, body, attachmentKey) VALUES (?, ?, 'file', NULL, ?)",
      [conversationId, candidateId, sharedAttachment],
    );
    const candidateMessageId = Number((candidateMessageInsert as { insertId: number }).insertId);
    const [survivorReplyInsert] = await connection.execute(
      "INSERT INTO messages (conversationId, senderId, body, attachmentKey, replyToId, forwardedFromId) VALUES (?, ?, NULL, ?, ?, ?)",
      [conversationId, survivorId, sharedAttachment, candidateMessageId, privateConversationId],
    );
    const survivorReplyId = Number((survivorReplyInsert as { insertId: number }).insertId);
    const [uniqueCandidateMessageInsert] = await connection.execute(
      "INSERT INTO messages (conversationId, senderId, kind, body, attachmentKey) VALUES (?, ?, 'file', NULL, ?)",
      [conversationId, candidateId, uniqueAttachment],
    );
    const uniqueCandidateMessageId = Number((uniqueCandidateMessageInsert as { insertId: number }).insertId);
    const [privateMessageInsert] = await connection.execute(
      "INSERT INTO messages (conversationId, senderId, kind, body, attachmentKey) VALUES (?, ?, 'file', NULL, ?)",
      [privateConversationId, candidateId, privateAttachment],
    );
    const privateMessageId = Number((privateMessageInsert as { insertId: number }).insertId);
    const [survivorForwardInsert] = await connection.execute(
      "INSERT INTO messages (conversationId, senderId, body, forwardedFromId) VALUES (?, ?, NULL, ?)",
      [conversationId, survivorId, conversationId],
    );
    const survivorForwardId = Number((survivorForwardInsert as { insertId: number }).insertId);
    await connection.execute(
      "UPDATE conversation_members SET lastReadMessageId = ? WHERE conversationId = ? AND userId = ?",
      [candidateMessageId, conversationId, survivorId],
    );

    await connection.execute(
      "INSERT INTO sessions (id, userId, tokenHash, expiresAt) VALUES (?, ?, ?, ?)",
      [`purge-session-${unique}`, candidateId, "a".repeat(64), expiresAt],
    );
    await connection.execute("INSERT INTO user_blocks (userId, blockedUserId) VALUES (?, ?)", [candidateId, survivorId]);
    await connection.execute(
      "INSERT INTO abuse_reports (reporterId, targetUserId, conversationId, messageId, reason, details) VALUES (?, ?, ?, ?, 'spam', 'synthetic fixture only')",
      [candidateId, survivorId, conversationId, candidateMessageId],
    );
    await connection.execute(
      "INSERT INTO push_devices (userId, token, platform) VALUES (?, ?, 'android')",
      [candidateId, `synthetic-push-${unique}`],
    );
    await connection.execute(
      "INSERT INTO scheduled_messages (conversationId, senderId, body, scheduledAt, messageId) VALUES (?, ?, 'synthetic fixture only', ?, ?)",
      [conversationId, candidateId, expiresAt, uniqueCandidateMessageId],
    );
    await connection.execute("INSERT INTO hidden_messages (messageId, userId) VALUES (?, ?)", [candidateMessageId, survivorId]);
    const [pollInsert] = await connection.execute("INSERT INTO polls (messageId) VALUES (?)", [candidateMessageId]);
    const pollId = Number((pollInsert as { insertId: number }).insertId);
    const [optionInsert] = await connection.execute(
      "INSERT INTO poll_options (messageId, label, position) VALUES (?, 'synthetic option', 0)",
      [candidateMessageId],
    );
    const optionId = Number((optionInsert as { insertId: number }).insertId);
    await connection.execute("INSERT INTO poll_votes (messageId, optionId, userId) VALUES (?, ?, ?)", [candidateMessageId, optionId, survivorId]);
    await connection.execute(
      "INSERT INTO stories (userId, kind, body, attachmentKey, expiresAt) VALUES (?, 'image', 'synthetic fixture only', ?, ?)",
      [candidateId, storyAttachment, expiresAt],
    );
    const [storyRows] = await connection.execute("SELECT id FROM stories WHERE userId = ?", [candidateId]);
    const storyId = Number((storyRows as Array<{ id: number }>)[0]?.id);
    await connection.execute("INSERT INTO story_views (storyId, viewerId) VALUES (?, ?)", [storyId, survivorId]);
    await connection.execute("INSERT INTO reactions (messageId, userId, emoji) VALUES (?, ?, '👍')", [candidateMessageId, survivorId]);
    await connection.execute(
      "INSERT INTO notifications (userId, conversationId, messageId, type, title) VALUES (?, ?, ?, 'message', 'synthetic fixture'), (?, ?, ?, 'message', 'synthetic fixture')",
      [candidateId, conversationId, candidateMessageId, survivorId, conversationId, candidateMessageId],
    );
    await connection.execute(
      "INSERT INTO conversation_topics (conversationId, name, createdBy) VALUES (?, 'synthetic topic', ?)",
      [conversationId, candidateId],
    );
    const [folderInsert] = await connection.execute("INSERT INTO chat_folders (userId, name) VALUES (?, 'synthetic folder')", [candidateId]);
    const folderId = Number((folderInsert as { insertId: number }).insertId);
    await connection.execute(
      "INSERT INTO folder_conversations (folderId, userId, conversationId) VALUES (?, ?, ?)",
      [folderId, candidateId, conversationId],
    );
    await connection.execute(
      "INSERT INTO admin_audit_log (actorId, action, targetUserId, detail) VALUES (?, 'synthetic_fixture', ?, 'synthetic fixture only')",
      [candidateId, survivorId],
    );
    await connection.execute(
      "INSERT INTO calls (id, conversationId, callerId, calleeId, mode, status) VALUES (?, ?, ?, ?, 'audio', 'ended')",
      [callId, conversationId, candidateId, survivorId],
    );
    await connection.execute(
      "INSERT INTO call_signals (callId, senderId, kind, payload) VALUES (?, ?, 'offer', '{}')",
      [callId, survivorId],
    );
    await connection.execute("INSERT INTO group_call_sessions (conversationId, startedBy) VALUES (?, ?), (?, ?)", [
      conversationId, candidateId, privateConversationId, candidateId,
    ]);
    await connection.execute(
      "INSERT INTO live_location_sessions (conversationId, userId, sessionKey, latitude, longitude, startedAt, updatedAt, expiresAt) VALUES (?, ?, ?, 0, 0, ?, ?, ?)",
      [conversationId, candidateId, `location-${unique}`.slice(0, 64), new Date(), new Date(), expiresAt],
    );
    await connection.execute("INSERT INTO otp_challenges (phone, codeHash, expiresAt) VALUES (?, ?, ?)", [phone, "b".repeat(64), expiresAt]);

    const plan = buildUnverifiedPurgePlan(await loadPurgeSnapshot(connection, true), BUCKET);
    expect(plan.candidates).toContain(candidateId);
    expect(plan.deletes.messages).toEqual(expect.arrayContaining([candidateMessageId, uniqueCandidateMessageId, privateMessageId]));
    expect(plan.deletes.conversations).toContain(privateConversationId);
    expect(plan.deletes.sessions).toContain(`purge-session-${unique}`);
    expect(plan.deletes.group_call_sessions).toContain(privateConversationId);
    expect(plan.deletes.otp_challenges).toContain(phone);
    expect(plan.objects).toEqual(expect.arrayContaining([
      { kind: "message", key: uniqueAttachment, refCount: 1 },
      { kind: "message", key: privateAttachment, refCount: 1 },
      { kind: "story", key: storyAttachment, refCount: 1 },
      { kind: "avatar", key: `public/avatars/${unique}/candidate.png`, refCount: 1 },
      { kind: "avatar", key: `public/avatars/${unique}/conversation.png`, refCount: 1 },
    ]));
    expect(plan.objects.some(object => object.key === sharedAttachment)).toBe(false);
    await applyPurgePlanToConnection(connection, plan);

    const [userRows] = await connection.execute("SELECT id FROM users WHERE id = ?", [candidateId]);
    const [sharedConversationRows] = await connection.execute("SELECT ownerId FROM conversations WHERE id = ?", [conversationId]);
    const [privateConversationRows] = await connection.execute("SELECT id FROM conversations WHERE id = ?", [privateConversationId]);
    const [messageRows] = await connection.execute(
      "SELECT id, replyToId, forwardedFromId FROM messages WHERE conversationId = ? ORDER BY id",
      [conversationId],
    );
    const remainingMessages = messageRows as Array<{ id: number; replyToId: number | null; forwardedFromId: number | null }>;
    expect((userRows as unknown[]).length).toBe(0);
    expect((sharedConversationRows as Array<{ ownerId: number }>)[0]?.ownerId).toBe(survivorId);
    expect((privateConversationRows as unknown[]).length).toBe(0);
    expect(remainingMessages).toHaveLength(2);
    expect(remainingMessages.find(row => row.id === survivorReplyId)).toMatchObject({ replyToId: null, forwardedFromId: null });
    expect(remainingMessages.find(row => row.id === survivorForwardId)?.forwardedFromId).toBe(conversationId);

    const candidateReferenceChecks: Array<[string, unknown[]]> = [
      ["SELECT COUNT(*) AS count FROM sessions WHERE userId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM conversation_members WHERE userId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM user_blocks WHERE userId = ? OR blockedUserId = ?", [candidateId, candidateId]],
      ["SELECT COUNT(*) AS count FROM abuse_reports WHERE reporterId = ? OR targetUserId = ? OR reviewedBy = ?", [candidateId, candidateId, candidateId]],
      ["SELECT COUNT(*) AS count FROM push_devices WHERE userId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM messages WHERE senderId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM scheduled_messages WHERE senderId = ? OR messageId IN (?, ?, ?)", [candidateId, candidateMessageId, uniqueCandidateMessageId, privateMessageId]],
      ["SELECT COUNT(*) AS count FROM hidden_messages WHERE messageId IN (?, ?, ?)", [candidateMessageId, uniqueCandidateMessageId, privateMessageId]],
      ["SELECT COUNT(*) AS count FROM polls WHERE messageId IN (?, ?, ?)", [candidateMessageId, uniqueCandidateMessageId, privateMessageId]],
      ["SELECT COUNT(*) AS count FROM poll_options WHERE messageId IN (?, ?, ?)", [candidateMessageId, uniqueCandidateMessageId, privateMessageId]],
      ["SELECT COUNT(*) AS count FROM poll_votes WHERE userId = ? OR messageId IN (?, ?, ?)", [candidateId, candidateMessageId, uniqueCandidateMessageId, privateMessageId]],
      ["SELECT COUNT(*) AS count FROM stories WHERE userId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM story_views WHERE viewerId = ? OR storyId = ?", [candidateId, storyId]],
      ["SELECT COUNT(*) AS count FROM reactions WHERE userId = ? OR messageId IN (?, ?, ?)", [candidateId, candidateMessageId, uniqueCandidateMessageId, privateMessageId]],
      ["SELECT COUNT(*) AS count FROM notifications WHERE userId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM conversation_topics WHERE createdBy = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM chat_folders WHERE userId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM folder_conversations WHERE userId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM admin_audit_log WHERE actorId = ? OR targetUserId = ?", [candidateId, candidateId]],
      ["SELECT COUNT(*) AS count FROM calls WHERE callerId = ? OR calleeId = ?", [candidateId, candidateId]],
      ["SELECT COUNT(*) AS count FROM call_signals WHERE senderId = ? OR callId = ?", [candidateId, callId]],
      ["SELECT COUNT(*) AS count FROM group_call_sessions WHERE startedBy = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM live_location_sessions WHERE userId = ?", [candidateId]],
      ["SELECT COUNT(*) AS count FROM otp_challenges WHERE phone = ?", [phone]],
      ["SELECT COUNT(*) AS count FROM conversations WHERE ownerId = ?", [candidateId]],
    ];
    for (const [query, params] of candidateReferenceChecks) expect(await countRows(query, params), query).toBe(0);

    const [survivorNotificationRows] = await connection.execute(
      "SELECT messageId FROM notifications WHERE userId = ? AND conversationId = ?",
      [survivorId, conversationId],
    );
    expect((survivorNotificationRows as Array<{ messageId: number | null }>)[0]?.messageId).toBeNull();
    const [topicRows] = await connection.execute("SELECT createdBy FROM conversation_topics WHERE conversationId = ?", [conversationId]);
    expect((topicRows as Array<{ createdBy: number | null }>)[0]?.createdBy).toBeNull();
    const [groupCallRows] = await connection.execute("SELECT startedBy FROM group_call_sessions WHERE conversationId = ?", [conversationId]);
    expect((groupCallRows as Array<{ startedBy: number | null }>)[0]?.startedBy).toBeNull();
    const [memberRows] = await connection.execute("SELECT userId, role, lastReadMessageId FROM conversation_members WHERE conversationId = ?", [conversationId]);
    expect(memberRows as Array<{ userId: number; role: string; lastReadMessageId: number }>).toEqual([
      expect.objectContaining({ userId: survivorId, role: "owner", lastReadMessageId: 0 }),
    ]);
    expect(pollId).toBeGreaterThan(0);
    // The test deliberately rolls back; no S3 operation is invoked.
  });
});
