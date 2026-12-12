import { afterEach, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { callSignals, calls, conversationMembers, conversations, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { acceptCall, addCallSignal, finishCall, getActiveCall, getCallState, startCall } from "./calls";

const runIntegration = process.env.NEXO_CALLS_INTEGRATION === "1";
const created = { userIds: [] as number[], conversationId: 0, callIds: [] as string[] };

describe.skipIf(!runIntegration)("call signaling integration (isolated DB only)", () => {
  afterEach(async () => {
    const d = await getDb();
    if (!d) return;
    for (const callId of created.callIds) {
      await d.delete(callSignals).where(eq(callSignals.callId, callId));
      await d.delete(calls).where(eq(calls.id, callId));
    }
    if (created.conversationId) {
      await d.delete(conversationMembers).where(eq(conversationMembers.conversationId, created.conversationId));
      await d.delete(conversations).where(eq(conversations.id, created.conversationId));
    }
    if (created.userIds.length) await d.delete(users).where(inArray(users.id, created.userIds));
    created.userIds = [];
    created.conversationId = 0;
    created.callIds = [];
  });

  it("rings, exchanges signaling only between members, then ends cleanly", async () => {
    const d = await getDb();
    if (!d) throw new Error("Database unavailable");
    const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const [caller] = await d.insert(users).values({
      openId: `test-call-a-${nonce}`, username: `call-a-${nonce}`.slice(0, 32),
      name: "Caller Test", email: `call-a-${nonce}@example.test`, passwordHash: "unused",
    });
    const callerId = Number(caller.insertId);
    const [callee] = await d.insert(users).values({
      openId: `test-call-b-${nonce}`, username: `call-b-${nonce}`.slice(0, 32),
      name: "Callee Test", email: `call-b-${nonce}@example.test`, passwordHash: "unused",
    });
    const calleeId = Number(callee.insertId);
    created.userIds.push(callerId, calleeId);

    const [conversation] = await d.insert(conversations).values({ kind: "direct", ownerId: callerId, directKey: `${callerId}:${calleeId}` });
    const conversationId = Number(conversation.insertId);
    created.conversationId = conversationId;
    await d.insert(conversationMembers).values([
      { conversationId, userId: callerId, role: "owner" },
      { conversationId, userId: calleeId, role: "member" },
    ]);

    const { id } = await startCall(callerId, conversationId, "video");
    created.callIds.push(id);
    expect((await getActiveCall(calleeId))?.id).toBe(id);
    expect((await getActiveCall(calleeId))?.status).toBe("ringing");

    const offer = { type: "offer", sdp: "dummy-offer" };
    await addCallSignal(callerId, id, "offer", offer);
    await expect(getCallState(999_999, id, 0)).rejects.toThrow("Você não participa desta chamada");
    const state = await getCallState(calleeId, id, 0);
    expect(state.signals).toHaveLength(1);
    expect(state.signals[0].payload).toEqual(offer);

    await acceptCall(calleeId, id);
    expect((await getActiveCall(callerId))?.status).toBe("accepted");
    await addCallSignal(calleeId, id, "answer", { type: "answer", sdp: "dummy-answer" });
    expect((await getCallState(callerId, id, state.signals[0].id)).signals[0].kind).toBe("answer");

    await finishCall(calleeId, id, "ended");
    expect(await getActiveCall(callerId)).toBeNull();
  });
});
