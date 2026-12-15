import { describe, expect, it } from "vitest";
import { buildUnverifiedPurgePlan, summarizeUnverifiedPurgePlan, type Snapshot } from "./unverified-purge-plan";
import { PURGE_CONFIRMATION_FLAG, parsePurgeArgs, validatePurgeOptions } from "./purge-guards";

const verifiedAt = new Date("2026-01-01T00:00:00Z");
function base(): Snapshot {
  return {
    users: [
      { id: 10, phone: "+15550000010", phoneVerifiedAt: null, avatarUrl: "/bucket/public/avatars/10/avatar.png" },
      { id: 20, phone: "+15550000020", phoneVerifiedAt: verifiedAt, avatarUrl: null },
      { id: 30, phone: "+15550000030", phoneVerifiedAt: verifiedAt, avatarUrl: null },
    ],
    sessions: [{ id: "session-token-like-id", userId: 10 }],
    conversations: [
      { id: 100, ownerId: 10, avatarUrl: null },
      { id: 200, ownerId: 10, avatarUrl: null },
    ],
    conversation_members: [
      { id: 1, conversationId: 100, userId: 10, role: "owner", lastReadMessageId: 0 },
      { id: 2, conversationId: 100, userId: 30, role: "member", lastReadMessageId: 1001 },
      { id: 3, conversationId: 100, userId: 20, role: "admin", lastReadMessageId: 0 },
      { id: 4, conversationId: 200, userId: 10, role: "owner", lastReadMessageId: 0 },
    ],
    messages: [
      { id: 1001, conversationId: 100, senderId: 10, attachmentKey: "private/chat/shared.dat", replyToId: null, forwardedFromId: null },
      { id: 1002, conversationId: 100, senderId: 20, attachmentKey: "private/chat/shared.dat", replyToId: 1001, forwardedFromId: 200 },
      { id: 1003, conversationId: 100, senderId: 10, attachmentKey: "private/chat/unique.dat", replyToId: null, forwardedFromId: null },
      { id: 1004, conversationId: 100, senderId: 20, attachmentKey: null, replyToId: null, forwardedFromId: 100 },
      { id: 2001, conversationId: 200, senderId: 10, attachmentKey: null, replyToId: null, forwardedFromId: null },
    ],
    scheduled_messages: [{ id: 1, senderId: 10, conversationId: 100, messageId: null }],
    hidden_messages: [{ id: 1, userId: 20, messageId: 1001 }],
    polls: [{ id: 1, messageId: 1001 }],
    poll_options: [{ id: 1, messageId: 1001 }],
    poll_votes: [{ id: 1, messageId: 1001, optionId: 1, userId: 20 }],
    stories: [{ id: 1, userId: 10, attachmentKey: "private/stories/10/story.jpg" }],
    story_views: [{ id: 1, storyId: 1, viewerId: 20 }],
    reactions: [{ id: 1, messageId: 1001, userId: 20 }],
    notifications: [{ id: 1, userId: 20, conversationId: 100, messageId: 1001 }],
    conversation_topics: [{ id: 1, conversationId: 100, createdBy: 10 }],
    chat_folders: [{ id: 1, userId: 10 }],
    folder_conversations: [{ id: 1, folderId: 1, userId: 10, conversationId: 100 }],
    admin_audit_log: [{ id: 1, actorId: 20, targetUserId: 10 }],
    calls: [{ id: "call-1", conversationId: 100, callerId: 10, calleeId: 20 }],
    call_signals: [{ id: 1, callId: "call-1", senderId: 20 }],
    group_call_sessions: [
      { conversationId: 100, startedBy: 10 },
      { conversationId: 200, startedBy: 10 },
    ],
    live_location_sessions: [{ id: 1, conversationId: 100, userId: 10 }],
    user_blocks: [], abuse_reports: [], push_devices: [], otp_challenges: [],
  };
}

describe("unverified-account purge plan", () => {
  it("applies the OR candidate rule, preserves shared chat, and transfers ownership deterministically", () => {
    const snapshot = base();
    snapshot.users.push(
      { id: 40, phone: "+15550000040", phoneVerifiedAt: verifiedAt, avatarUrl: null },
      { id: 50, phone: null, phoneVerifiedAt: verifiedAt, avatarUrl: null },
      { id: 60, phone: "", phoneVerifiedAt: verifiedAt, avatarUrl: null },
      { id: 70, phone: "   ", phoneVerifiedAt: verifiedAt, avatarUrl: null },
    );
    const plan = buildUnverifiedPurgePlan(snapshot);
    expect(plan.candidates).toEqual([10, 50, 60, 70]);
    expect(plan.conversationDeletes).toEqual([200]);
    expect(plan.updates).toContainEqual({ table: "conversations", id: 100, column: "ownerId", value: 20 });
    expect(plan.updates).toContainEqual({ table: "conversation_members", id: 3, column: "role", value: "owner" });
    expect(plan.deletes.messages).toEqual([1001, 1003, 2001]);
    expect(plan.deletes.conversations).toEqual([200]);
    expect(plan.deletes.users).toEqual([10, 50, 60, 70]);
  });

  it("clears dangling reply, read marker, notification, topic and live call attribution", () => {
    const plan = buildUnverifiedPurgePlan(base());
    expect(plan.updates).toContainEqual({ table: "messages", id: 1002, column: "replyToId", value: null });
    expect(plan.updates).toContainEqual({ table: "conversation_members", id: 2, column: "lastReadMessageId", value: 0 });
    expect(plan.updates).toContainEqual({ table: "notifications", id: 1, column: "messageId", value: null });
    expect(plan.updates).toContainEqual({ table: "messages", id: 1002, column: "forwardedFromId", value: null });
    expect(plan.updates).not.toContainEqual({ table: "messages", id: 1004, column: "forwardedFromId", value: null });
    expect(plan.updates).toContainEqual({ table: "conversation_topics", id: 1, column: "createdBy", value: null });
    expect(plan.updates).toContainEqual({ table: "group_call_sessions", id: 100, column: "startedBy", value: null });
    expect(plan.deletes.calls).toEqual(["call-1"]);
    expect(plan.deletes.call_signals).toEqual([1]);
    expect(plan.deletes.sessions).toEqual(["session-token-like-id"]);
    expect(plan.deletes.group_call_sessions).toEqual([200]);
  });

  it("does not delete an object referenced by a survivor, and includes only exclusively removed objects", () => {
    const plan = buildUnverifiedPurgePlan(base());
    expect(plan.objects).toEqual([
      { kind: "avatar", key: "public/avatars/10/avatar.png", refCount: 1 },
      { kind: "message", key: "private/chat/unique.dat", refCount: 1 },
      { kind: "story", key: "private/stories/10/story.jpg", refCount: 1 },
    ]);
    expect(plan.objects.some(object => object.key === "private/chat/shared.dat")).toBe(false);
  });

  it("hashes the exact scope, ignores message body, and presents no raw identifiers or object keys", () => {
    const snapshot = base();
    const plan = buildUnverifiedPurgePlan(snapshot);
    const sameScopeDifferentBody = structuredClone(snapshot);
    sameScopeDifferentBody.messages[0].body = "secret message content";
    expect(buildUnverifiedPurgePlan(sameScopeDifferentBody).planHash).toBe(plan.planHash);
    const changedScope = structuredClone(snapshot);
    changedScope.users[1].phoneVerifiedAt = null;
    expect(buildUnverifiedPurgePlan(changedScope).planHash).not.toBe(plan.planHash);
    const output = JSON.stringify(summarizeUnverifiedPurgePlan(plan));
    expect(output).not.toContain("private/chat");
    expect(output).not.toContain("15550000010");
    expect(output).not.toContain('"id"');
    expect(output).not.toContain("secret message");
    expect(plan.planHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("binds approval to the database and S3 destination without exposing target details", () => {
    const snapshot = base();
    const target = {
      databaseHost: "db-a.internal",
      databasePort: "3306",
      databaseName: "chatinova_test",
      s3Endpoint: "http://minio-a:9000",
      s3Region: "test-region",
      s3Bucket: "bucket-a",
    };
    const sameTarget = buildUnverifiedPurgePlan(snapshot, "bucket", target);
    const otherTarget = buildUnverifiedPurgePlan(snapshot, "bucket", { ...target, databaseHost: "db-b.internal" });
    expect(buildUnverifiedPurgePlan(snapshot, "bucket", target).planHash).toBe(sameTarget.planHash);
    expect(otherTarget.planHash).not.toBe(sameTarget.planHash);
    const output = JSON.stringify(summarizeUnverifiedPurgePlan(sameTarget));
    expect(output).not.toContain("db-a.internal");
    expect(output).not.toContain("chatinova_test");
    expect(output).not.toContain("minio-a");
  });

  it("counts affected tables, conversations and unique objects without logging their keys", () => {
    const summary = summarizeUnverifiedPurgePlan(buildUnverifiedPurgePlan(base()));
    expect(summary.byTable.users).toBe(1);
    expect(summary.conversations.map(({ conversation, deleted }) => ({ conversation, deleted }))).toEqual([
      { conversation: 1, deleted: false },
      { conversation: 2, deleted: true },
    ]);
    expect(summary.conversations[0].deletesByTable).toMatchObject({ messages: 2, conversation_members: 1, scheduled_messages: 1 });
    expect(summary.conversations[0].updatesByTable).toMatchObject({ conversations: 1, conversation_members: 2, messages: 2, group_call_sessions: 1 });
    expect(summary.conversations[1].deletesByTable).toMatchObject({ conversations: 1, messages: 1, conversation_members: 1, group_call_sessions: 1 });
    expect(summary.updatesByTable.messages).toBe(2);
    expect(summary.objects.total).toBe(3);
    expect(summary.objects.referencesPerObject).toHaveLength(3);
  });

  it("defaults to preview and requires apply, exact hash, backup reference, and literal confirmation", () => {
    const preview = parsePurgeArgs([]);
    expect(preview.apply).toBe(false);
    expect(parsePurgeArgs(["--", "--help"]).help).toBe(true);
    expect(() => validatePurgeOptions(preview)).not.toThrow();
    expect(() => validatePurgeOptions(parsePurgeArgs(["--expected-plan-hash", "a".repeat(64)]))).toThrow();
    expect(() => validatePurgeOptions(parsePurgeArgs(["--apply"]))).toThrow();
    const apply = parsePurgeArgs([
      "--",
      "--apply", "--expected-plan-hash", "a".repeat(64), "--backup-ref", "verified-backup-reference", PURGE_CONFIRMATION_FLAG,
    ]);
    expect(() => validatePurgeOptions(apply)).not.toThrow();
    expect(() => validatePurgeOptions({ ...apply, confirm: false })).toThrow();
    expect(() => parsePurgeArgs(["--apply", "--unknown"])).toThrow();
  });
});
