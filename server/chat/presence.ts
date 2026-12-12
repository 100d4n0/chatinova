import { eq } from "drizzle-orm";
import { users } from "../../drizzle/schema";
import { getDb } from "../db";

const TYPING_TTL_MS = 6000;
const PRESENCE_WRITE_INTERVAL_MS = 30_000;
const ONLINE_WINDOW_MS = 70_000;

const typingByConversation = new Map<number, Map<number, number>>();
const lastPresenceWrite = new Map<number, number>();

export function markTyping(conversationId: number, userId: number): void {
  const now = Date.now();
  const map = typingByConversation.get(conversationId) ?? new Map<number, number>();
  map.set(userId, now);
  typingByConversation.set(conversationId, map);
}

export function typingUserIds(conversationId: number): number[] {
  const map = typingByConversation.get(conversationId);
  if (!map) return [];
  const now = Date.now();
  const active: number[] = [];
  for (const [userId, at] of map) {
    if (now - at > TYPING_TTL_MS) map.delete(userId);
    else active.push(userId);
  }
  if (map.size === 0) typingByConversation.delete(conversationId);
  return active;
}

export function clearTyping(conversationId: number, userId: number): void {
  typingByConversation.get(conversationId)?.delete(userId);
}

export async function touchPresence(userId: number): Promise<void> {
  const now = Date.now();
  const last = lastPresenceWrite.get(userId) ?? 0;
  if (now - last < PRESENCE_WRITE_INTERVAL_MS) return;
  lastPresenceWrite.set(userId, now);
  try {
    const db = await getDb();
    if (!db) return;
    await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userId));
  } catch {
    // Presence is best-effort; never fail a request because of it.
  }
}

export function isOnline(lastSeenAt: Date | string | null | undefined): boolean {
  if (!lastSeenAt) return false;
  const value = lastSeenAt instanceof Date ? lastSeenAt.getTime() : new Date(lastSeenAt).getTime();
  return Date.now() - value < ONLINE_WINDOW_MS;
}

export function formatLastSeen(lastSeenAt: Date | string | null | undefined): string {
  if (!lastSeenAt) return "offline";
  if (isOnline(lastSeenAt)) return "online";
  const value = lastSeenAt instanceof Date ? lastSeenAt : new Date(lastSeenAt);
  const diffMin = Math.floor((Date.now() - value.getTime()) / 60000);
  if (diffMin < 60) return `visto há ${Math.max(1, diffMin)} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `visto há ${diffH} h`;
  return `visto em ${value.toLocaleDateString("pt-BR")}`;
}
