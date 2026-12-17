import { and, desc, eq, gt, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { callSignals, calls, conversationMembers, conversations, users } from "../../drizzle/schema";
import { getDb } from "../db";

const ACTIVE = ["ringing", "accepted"] as const;
const RING_TIMEOUT_MS = 90_000;
const ACTIVE_TIMEOUT_MS = 75_000;
const MAX_SIGNAL_BYTES = 24_000;

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

function assertParticipant(call: typeof calls.$inferSelect, userId: number) {
  if (call.callerId !== userId && call.calleeId !== userId) throw new Error("Você não participa desta chamada");
}

function liveCallCondition(now = Date.now()) {
  return or(
    and(eq(calls.status, "ringing"), gt(calls.createdAt, new Date(now - RING_TIMEOUT_MS))),
    and(eq(calls.status, "accepted"), gt(calls.updatedAt, new Date(now - ACTIVE_TIMEOUT_MS)))
  );
}

export async function startCall(userId: number, conversationId: number, mode: "audio" | "video") {
  const d = await db();
  const [conversation] = await d.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  if (!conversation || conversation.kind !== "direct") throw new Error("Chamadas estão disponíveis apenas em conversas diretas");
  const members = await d.select({ userId: conversationMembers.userId }).from(conversationMembers).where(eq(conversationMembers.conversationId, conversationId));
  if (members.length !== 2 || !members.some(m => m.userId === userId)) throw new Error("Você não participa desta conversa");
  const peerId = members.find(m => m.userId !== userId)?.userId;
  if (!peerId) throw new Error("Participante não encontrado");

  const active = await d.select({ id: calls.id }).from(calls).where(
    and(or(eq(calls.callerId, userId), eq(calls.calleeId, userId)), liveCallCondition())
  ).limit(1);
  if (active.length) throw new Error("Você já tem uma chamada em andamento");

  const id = nanoid(20);
  await d.insert(calls).values({ id, conversationId, callerId: userId, calleeId: peerId, mode, status: "ringing" });
  return { id };
}

export async function getActiveCall(userId: number) {
  const d = await db();
  const rows = await d.select().from(calls)
    .where(and(or(eq(calls.callerId, userId), eq(calls.calleeId, userId)), liveCallCondition()))
    .orderBy(desc(calls.createdAt)).limit(1);
  if (!rows.length) return null;
  const call = rows[0];
  const peerId = call.callerId === userId ? call.calleeId : call.callerId;
  const [peer] = await d
    .select({ id: users.id, name: users.name, username: users.username, avatarUrl: users.avatarUrl })
    .from(users)
    .where(eq(users.id, peerId))
    .limit(1);
  if (!peer) return null;
  return {
    id: call.id,
    conversationId: call.conversationId,
    callerId: call.callerId,
    calleeId: call.calleeId,
    mode: call.mode,
    status: call.status,
    createdAt: call.createdAt,
    peer: { id: peer.id, name: peer.name, username: peer.username, avatarUrl: peer.avatarUrl },
  };
}

export async function getAllCallHistory(userId: number, limit = 100) {
  const d = await db();
  const rows = await d
    .select()
    .from(calls)
    .where(or(eq(calls.callerId, userId), eq(calls.calleeId, userId)))
    .orderBy(desc(calls.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200));
  const peerIds = [...new Set(rows.map(call => call.callerId === userId ? call.calleeId : call.callerId))];
  const peers = peerIds.length
    ? await d.select({ id: users.id, name: users.name, username: users.username, avatarUrl: users.avatarUrl }).from(users).where(or(...peerIds.map(id => eq(users.id, id))))
    : [];
  const peerById = new Map(peers.map(peer => [peer.id, peer]));
  return rows.map(call => ({
    id: call.id,
    conversationId: call.conversationId,
    mode: call.mode,
    status: call.status,
    direction: call.callerId === userId ? "outgoing" as const : "incoming" as const,
    createdAt: call.createdAt,
    updatedAt: call.updatedAt,
    peer: peerById.get(call.callerId === userId ? call.calleeId : call.callerId) ?? null,
  }));
}

export async function getCallHistory(userId: number, conversationId: number, limit = 30) {
  const d = await db();
  const [membership] = await d
    .select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .limit(1);
  if (!membership) throw new Error("Você não participa desta conversa");

  const rows = await d
    .select()
    .from(calls)
    .where(and(eq(calls.conversationId, conversationId), or(eq(calls.callerId, userId), eq(calls.calleeId, userId))))
    .orderBy(desc(calls.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  const peerIds = [...new Set(rows.map(call => call.callerId === userId ? call.calleeId : call.callerId))];
  const peers = peerIds.length
    ? await d.select({ id: users.id, name: users.name, username: users.username, avatarUrl: users.avatarUrl }).from(users).where(or(...peerIds.map(id => eq(users.id, id))))
    : [];
  const peerById = new Map(peers.map(peer => [peer.id, peer]));
  return rows.map(call => ({
    id: call.id,
    conversationId: call.conversationId,
    mode: call.mode,
    status: call.status,
    direction: call.callerId === userId ? "outgoing" as const : "incoming" as const,
    createdAt: call.createdAt,
    updatedAt: call.updatedAt,
    peer: peerById.get(call.callerId === userId ? call.calleeId : call.callerId) ?? null,
  }));
}

export async function getCallState(userId: number, callId: string, afterSignalId: number) {
  const d = await db();
  const [call] = await d.select().from(calls).where(eq(calls.id, callId)).limit(1);
  if (!call) throw new Error("Chamada não encontrada");
  assertParticipant(call, userId);
  const rows = await d.select({ id: callSignals.id, senderId: callSignals.senderId, kind: callSignals.kind, payload: callSignals.payload })
    .from(callSignals).where(and(eq(callSignals.callId, callId), gt(callSignals.id, afterSignalId))).orderBy(callSignals.id).limit(50);
  return { call: { id: call.id, conversationId: call.conversationId, callerId: call.callerId, calleeId: call.calleeId, mode: call.mode, status: call.status }, signals: rows.map(row => ({ ...row, payload: JSON.parse(row.payload) as unknown })) };
}

export async function acceptCall(userId: number, callId: string) {
  const d = await db();
  const [call] = await d.select().from(calls).where(eq(calls.id, callId)).limit(1);
  if (!call) throw new Error("Chamada não encontrada");
  assertParticipant(call, userId);
  if (call.calleeId !== userId || call.status !== "ringing" || call.createdAt.getTime() < Date.now() - RING_TIMEOUT_MS) throw new Error("Esta chamada não pode ser atendida");
  await d.update(calls).set({ status: "accepted" }).where(eq(calls.id, callId));
  return { ok: true as const };
}

export async function finishCall(userId: number, callId: string, status: "declined" | "ended") {
  const d = await db();
  const [call] = await d.select().from(calls).where(eq(calls.id, callId)).limit(1);
  if (!call) return { ok: true as const };
  assertParticipant(call, userId);
  if (call.status === "ringing" || call.status === "accepted") {
    await d.update(calls).set({ status }).where(eq(calls.id, callId));
  }
  return { ok: true as const };
}

export async function touchCall(userId: number, callId: string) {
  const d = await db();
  const [call] = await d.select().from(calls).where(eq(calls.id, callId)).limit(1);
  if (!call) return { ok: false as const };
  assertParticipant(call, userId);
  if (call.status === "ringing" && call.createdAt.getTime() < Date.now() - RING_TIMEOUT_MS) return { ok: false as const };
  if (call.status === "accepted") await d.update(calls).set({ updatedAt: new Date() }).where(eq(calls.id, callId));
  return { ok: call.status === "ringing" || call.status === "accepted" } as const;
}

export async function addCallSignal(userId: number, callId: string, kind: "offer" | "answer" | "ice", payload: unknown) {
  const d = await db();
  const [call] = await d.select().from(calls).where(eq(calls.id, callId)).limit(1);
  if (!call) throw new Error("Chamada não encontrada");
  assertParticipant(call, userId);
  if (call.status !== "ringing" && call.status !== "accepted") throw new Error("A chamada já terminou");
  const encoded = JSON.stringify(payload);
  if (!encoded || Buffer.byteLength(encoded, "utf8") > MAX_SIGNAL_BYTES) throw new Error("Sinal de chamada inválido");
  const [inserted] = await d.insert(callSignals).values({ callId, senderId: userId, kind, payload: encoded });
  return { id: Number(inserted.insertId) };
}
