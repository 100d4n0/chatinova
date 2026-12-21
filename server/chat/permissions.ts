import { and, eq } from "drizzle-orm";
import { conversationMembers, conversations, type Conversation, type ConversationMember } from "../../drizzle/schema";
import { getDb } from "../db";

export type MemberRole = "owner" | "admin" | "moderator" | "member" | "guest";

export type Membership = {
  conversation: Conversation;
  member: ConversationMember;
};

export async function getMembership(
  conversationId: number,
  userId: number
): Promise<Membership | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({ conversation: conversations, member: conversationMembers })
    .from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export function isAdminRole(role: MemberRole): boolean {
  return role === "owner" || role === "admin";
}

export function isModeratorRole(role: MemberRole): boolean {
  return isAdminRole(role) || role === "moderator";
}

/** Channels are broadcast-only: regular members cannot publish. */
export function canPost(kind: Conversation["kind"], role: MemberRole): boolean {
  if (kind === "channel") return isAdminRole(role);
  return role !== "guest";
}

export function canManageConversation(role: MemberRole): boolean {
  return isAdminRole(role);
}

export function canModerateMessages(kind: Conversation["kind"], role: MemberRole): boolean {
  if (kind === "direct") return false;
  return isModeratorRole(role);
}

export function directKeyFor(a: number, b: number): string {
  return [a, b].sort((x, y) => x - y).join(":");
}
