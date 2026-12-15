import { randomBytes } from "node:crypto";
import { and, eq, gt, lt, ne, or } from "drizzle-orm";
import { conversationMembers, conversations, liveLocationSessions, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { getMembership } from "./permissions";
import { isBlockedBetween } from "./safety";

const MAX_LIVE_LOCATION_MS = 60 * 60 * 1000;
const LOCATION_FRESH_MS = 45 * 1000;
const LOCATION_PURGE_STALE_MS = 60 * 1000;
const MIN_HEARTBEAT_INTERVAL_MS = 8 * 1000;

export type Coordinates = {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
};

async function database() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db;
}

function validateCoordinates(coords: Coordinates): void {
  if (!Number.isFinite(coords.latitude) || coords.latitude < -90 || coords.latitude > 90) {
    throw new Error("Latitude inválida");
  }
  if (!Number.isFinite(coords.longitude) || coords.longitude < -180 || coords.longitude > 180) {
    throw new Error("Longitude inválida");
  }
  if (coords.accuracyMeters != null && (!Number.isFinite(coords.accuracyMeters) || coords.accuracyMeters < 0 || coords.accuracyMeters > 100_000)) {
    throw new Error("Precisão da localização inválida");
  }
}

async function requireDirectConversation(conversationId: number, userId: number, rejectBlocked = true) {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (membership.conversation.kind !== "direct") {
    throw new Error("A localização ao vivo só está disponível em conversas diretas");
  }
  const db = await database();
  const peers = await db.select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .where(and(
      eq(conversationMembers.conversationId, conversationId),
      ne(conversationMembers.userId, userId),
    ))
    .limit(2);
  if (peers.length !== 1) throw new Error("Esta conversa direta não está disponível");
  if (rejectBlocked && await isBlockedBetween(userId, peers[0].userId)) {
    throw new Error("A localização ao vivo não está disponível nesta conversa");
  }
  return { membership, peerId: peers[0].userId, db };
}

export async function startLiveLocation(
  userId: number,
  conversationId: number,
  coords: Coordinates,
): Promise<{ sessionKey: string; expiresAt: string }> {
  validateCoordinates(coords);
  const { db } = await requireDirectConversation(conversationId, userId);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + MAX_LIVE_LOCATION_MS);
  const sessionKey = randomBytes(32).toString("hex");

  await db.transaction(async tx => {
    // Serialize concurrent starts for this direct conversation before rotating the owner's session key.
    const [conversation] = await tx.select({ id: conversations.id }).from(conversations)
      .where(eq(conversations.id, conversationId)).for("update").limit(1);
    if (!conversation) throw new Error("Esta conversa não está disponível");
    await tx.delete(liveLocationSessions).where(and(
      eq(liveLocationSessions.conversationId, conversationId),
      eq(liveLocationSessions.userId, userId),
    ));
    await tx.insert(liveLocationSessions).values({
      conversationId,
      userId,
      sessionKey,
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracyMeters: coords.accuracyMeters ?? null,
      startedAt: now,
      updatedAt: now,
      expiresAt,
    });
  });
  return { sessionKey, expiresAt: expiresAt.toISOString() };
}

export async function updateLiveLocation(
  userId: number,
  sessionKey: string,
  coords: Coordinates,
): Promise<{ updatedAt: string }> {
  validateCoordinates(coords);
  const db = await database();
  const [session] = await db.select({ conversationId: liveLocationSessions.conversationId })
    .from(liveLocationSessions)
    .where(and(eq(liveLocationSessions.userId, userId), eq(liveLocationSessions.sessionKey, sessionKey)))
    .limit(1);
  if (!session) throw new Error("Esta sessão de localização não está mais ativa");
  await requireDirectConversation(session.conversationId, userId);
  const now = new Date();
  await db.transaction(async tx => {
    const [current] = await tx.select({
      updatedAt: liveLocationSessions.updatedAt,
      expiresAt: liveLocationSessions.expiresAt,
    }).from(liveLocationSessions).where(and(
      eq(liveLocationSessions.userId, userId),
      eq(liveLocationSessions.sessionKey, sessionKey),
      gt(liveLocationSessions.expiresAt, now),
    )).for("update").limit(1);
    if (!current) throw new Error("Esta sessão de localização expirou ou foi encerrada");
    if (now.getTime() - new Date(current.updatedAt).getTime() < MIN_HEARTBEAT_INTERVAL_MS) {
      throw new Error("Aguarde antes de atualizar a localização novamente");
    }
    await tx.update(liveLocationSessions).set({
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracyMeters: coords.accuracyMeters ?? null,
      updatedAt: now,
    }).where(and(
      eq(liveLocationSessions.userId, userId),
      eq(liveLocationSessions.sessionKey, sessionKey),
    ));
  });
  return { updatedAt: now.toISOString() };
}

export type LiveLocationView = {
  userId: number;
  name: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  updatedAt: string;
  expiresAt: string;
  mine: boolean;
};

export async function listLiveLocations(conversationId: number, viewerId: number): Promise<LiveLocationView[]> {
  const { db } = await requireDirectConversation(conversationId, viewerId);
  const now = new Date();
  const freshAfter = new Date(now.getTime() - LOCATION_FRESH_MS);
  const rows = await db.select({
    userId: liveLocationSessions.userId,
    name: users.name,
    username: users.username,
    latitude: liveLocationSessions.latitude,
    longitude: liveLocationSessions.longitude,
    accuracyMeters: liveLocationSessions.accuracyMeters,
    updatedAt: liveLocationSessions.updatedAt,
    expiresAt: liveLocationSessions.expiresAt,
  }).from(liveLocationSessions)
    .innerJoin(conversationMembers, and(
      eq(conversationMembers.conversationId, liveLocationSessions.conversationId),
      eq(conversationMembers.userId, liveLocationSessions.userId),
    ))
    .innerJoin(users, eq(users.id, liveLocationSessions.userId))
    .where(and(
      eq(liveLocationSessions.conversationId, conversationId),
      gt(liveLocationSessions.expiresAt, now),
      gt(liveLocationSessions.updatedAt, freshAfter),
    ));
  return rows.map(row => ({
    userId: row.userId,
    name: row.userId === viewerId ? "Você" : row.name || "Pessoa do Chatinova",
    latitude: row.latitude,
    longitude: row.longitude,
    accuracyMeters: row.accuracyMeters,
    updatedAt: new Date(row.updatedAt).toISOString(),
    expiresAt: new Date(row.expiresAt).toISOString(),
    mine: row.userId === viewerId,
  }));
}

export async function stopLiveLocation(userId: number, conversationId: number): Promise<{ stopped: true }> {
  const { db } = await requireDirectConversation(conversationId, userId, false);
  await db.delete(liveLocationSessions).where(and(
    eq(liveLocationSessions.conversationId, conversationId),
    eq(liveLocationSessions.userId, userId),
  ));
  return { stopped: true };
}

export async function purgeInactiveLiveLocations(): Promise<number> {
  const db = await database();
  const now = new Date();
  const staleBefore = new Date(now.getTime() - LOCATION_PURGE_STALE_MS);
  const result = await db.delete(liveLocationSessions).where(or(
    lt(liveLocationSessions.expiresAt, now),
    lt(liveLocationSessions.updatedAt, staleBefore),
  ));
  return Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0);
}

let purgeRunning = false;
export function startLiveLocationCleanup(): void {
  const purge = async () => {
    if (purgeRunning) return;
    purgeRunning = true;
    try {
      const count = await purgeInactiveLiveLocations();
      if (count) console.info(`[LiveLocation] Purged ${count} expired/stale session(s)`);
    } catch (error) {
      console.error("[LiveLocation] Cleanup failed:", error);
    } finally {
      purgeRunning = false;
    }
  };
  void purge();
  const timer = setInterval(() => void purge(), 60_000);
  timer.unref();
}
