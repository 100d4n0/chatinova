import { afterEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { conversationMembers, conversations, groupCallSessions, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { endGroupCall, getActiveGroupCall, joinGroupCall, startGroupCall } from "./group-calls";

const runIntegration = process.env.NEXO_GROUP_CALLS_INTEGRATION === "1";
const created = { userIds: [] as number[], conversationIds: [] as number[] };
const liveKitEnvKeys = ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"] as const;

describe.skipIf(!runIntegration)("group calls integration (isolated DB only)", () => {
  afterEach(async () => {
    const d = await getDb();
    if (!d) return;
    if (created.conversationIds.length) {
      await d.delete(groupCallSessions).where(inArray(groupCallSessions.conversationId, created.conversationIds));
      await d.delete(conversationMembers).where(inArray(conversationMembers.conversationId, created.conversationIds));
      await d.delete(conversations).where(inArray(conversations.id, created.conversationIds));
    }
    if (created.userIds.length) await d.delete(users).where(inArray(users.id, created.userIds));
    created.userIds = [];
    created.conversationIds = [];
  });

  it("allows only group members, rejects direct chats, and never falls back to development keys", async () => {
    const d = await getDb();
    if (!d) throw new Error("Database unavailable");
    const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

    const addUser = async (label: string) => {
      const [inserted] = await d.insert(users).values({
        openId: `group-call-${label}-${nonce}`,
        username: `gc-${label}-${nonce}`.slice(0, 32),
        name: `${label} Test`,
        email: `gc-${label}-${nonce}@example.test`,
        passwordHash: "unused",
      });
      const id = Number(inserted.insertId);
      created.userIds.push(id);
      return id;
    };

    const ownerId = await addUser("owner");
    const memberId = await addUser("member");
    const outsiderId = await addUser("outsider");

    const [groupRow] = await d.insert(conversations).values({ kind: "group", ownerId, title: "Grupo de teste" });
    const groupId = Number(groupRow.insertId);
    const [directRow] = await d.insert(conversations).values({
      kind: "direct",
      ownerId,
      directKey: `${ownerId}:${memberId}`,
    });
    const directId = Number(directRow.insertId);
    created.conversationIds.push(groupId, directId);

    await d.insert(conversationMembers).values([
      { conversationId: groupId, userId: ownerId, role: "owner" },
      { conversationId: groupId, userId: memberId, role: "member" },
      { conversationId: directId, userId: ownerId, role: "owner" },
      { conversationId: directId, userId: memberId, role: "member" },
    ]);

    const saved = new Map(liveKitEnvKeys.map(key => [key, process.env[key]]));
    liveKitEnvKeys.forEach(key => delete process.env[key]);
    try {
      await expect(getActiveGroupCall(outsiderId, groupId)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(joinGroupCall(outsiderId, groupId)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(startGroupCall(outsiderId, groupId, "audio")).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(getActiveGroupCall(ownerId, directId)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(startGroupCall(ownerId, groupId, "audio")).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      await expect(getActiveGroupCall(ownerId, groupId)).resolves.toEqual({ configured: false, call: null });

      const callId = `test-${nonce}`.slice(0, 32);
      await d.insert(groupCallSessions).values({
        conversationId: groupId,
        callId,
        roomName: `nxg_${nonce}`.slice(0, 64),
        mode: "audio",
        status: "active",
        startedBy: ownerId,
        startedAt: new Date(),
      });
      await expect(endGroupCall(memberId, callId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    } finally {
      for (const key of liveKitEnvKeys) {
        const value = saved.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
