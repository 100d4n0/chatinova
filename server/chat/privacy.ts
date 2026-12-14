import { and, eq, inArray } from "drizzle-orm";
import {
  conversationMembers,
  conversations,
  type User,
} from "../../drizzle/schema";
import { getDb } from "../db";

export const HIDDEN_PHONE_DISPLAY_NAME = "Pessoa do Chatinova";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export type DisplayIdentity = Pick<
  User,
  "id" | "name" | "username" | "phone" | "hidePhoneFromNonContacts"
>;

export function hasPhoneFallbackName(
  user: Pick<DisplayIdentity, "name" | "username" | "phone">
): boolean {
  if (!user.phone) return false;
  return (
    !user.name?.trim() ||
    user.name === user.phone ||
    user.name === `Usuário ${user.username.slice(1, 7)}`
  );
}

export function displayNameForViewer(
  user: DisplayIdentity,
  viewerId: number,
  directContactIds: ReadonlySet<number>
): string {
  const isContact = user.id === viewerId || directContactIds.has(user.id);
  if (
    user.hidePhoneFromNonContacts &&
    !isContact &&
    hasPhoneFallbackName(user)
  ) {
    return HIDDEN_PHONE_DISPLAY_NAME;
  }
  return user.name?.trim() || user.username;
}

/** Contacts are only users sharing an existing direct conversation with viewerId. */
export async function findDirectContactIds(
  d: Database,
  viewerId: number,
  candidates: readonly number[]
): Promise<Set<number>> {
  const targetIds = Array.from(new Set(candidates)).filter(
    id => id !== viewerId
  );
  if (!targetIds.length) return new Set();

  const participantIds = [viewerId, ...targetIds];
  const rows = await d
    .select({
      conversationId: conversationMembers.conversationId,
      userId: conversationMembers.userId,
    })
    .from(conversationMembers)
    .innerJoin(
      conversations,
      eq(conversations.id, conversationMembers.conversationId)
    )
    .where(
      and(
        eq(conversations.kind, "direct"),
        inArray(conversationMembers.userId, participantIds)
      )
    );

  const participantsByConversation = new Map<number, Set<number>>();
  for (const row of rows) {
    const participants =
      participantsByConversation.get(row.conversationId) ?? new Set<number>();
    participants.add(row.userId);
    participantsByConversation.set(row.conversationId, participants);
  }

  const contacts = new Set<number>();
  for (const participants of participantsByConversation.values()) {
    if (!participants.has(viewerId)) continue;
    for (const id of participants) {
      if (targetIds.includes(id)) contacts.add(id);
    }
  }
  return contacts;
}
