import { and, inArray, isNotNull, lte } from "drizzle-orm";
import {
  hiddenMessages,
  messages,
  notifications,
  pollOptions,
  polls,
  pollVotes,
  reactions,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { deletePrivateObject } from "./storage";

// The API filters expiresAt on every read; this sweeper physically purges old rows
// and attachment objects after a five-minute grace window for already-issued URLs.
const URL_GRACE_MS = 5 * 60 * 1000;
const BATCH_SIZE = 200;

export async function purgeExpiredMessages(): Promise<number> {
  const d = await getDb();
  if (!d) return 0;
  const cutoff = new Date(Date.now() - URL_GRACE_MS);
  const expired = await d
    .select({ id: messages.id, attachmentKey: messages.attachmentKey })
    .from(messages)
    .where(and(isNotNull(messages.expiresAt), lte(messages.expiresAt, cutoff)))
    .limit(BATCH_SIZE);
  if (!expired.length) return 0;

  const keys = Array.from(new Set(expired.map(row => row.attachmentKey).filter((key): key is string => Boolean(key))));
  const activeKeys = new Set<string>();
  if (keys.length) {
    const references = await d
      .select({ attachmentKey: messages.attachmentKey, expiresAt: messages.expiresAt, deletedAt: messages.deletedAt })
      .from(messages)
      .where(inArray(messages.attachmentKey, keys));
    for (const reference of references) {
      if (
        reference.attachmentKey &&
        !reference.deletedAt &&
        (!reference.expiresAt || reference.expiresAt > new Date())
      ) activeKeys.add(reference.attachmentKey);
    }
  }

  const deletableKeys = keys.filter(key => !activeKeys.has(key));
  const failedKeys = new Set<string>();
  for (const key of deletableKeys) {
    try {
      await deletePrivateObject(key);
    } catch (error) {
      failedKeys.add(key);
      console.error("[Expiry] Could not delete expired attachment", error);
    }
  }

  const purgeIds = expired
    .filter(row => !row.attachmentKey || activeKeys.has(row.attachmentKey) || !failedKeys.has(row.attachmentKey))
    .map(row => row.id);
  if (!purgeIds.length) return 0;

  await d.transaction(async tx => {
    await tx.delete(notifications).where(inArray(notifications.messageId, purgeIds));
    await tx.delete(reactions).where(inArray(reactions.messageId, purgeIds));
    await tx.delete(hiddenMessages).where(inArray(hiddenMessages.messageId, purgeIds));
    await tx.delete(pollVotes).where(inArray(pollVotes.messageId, purgeIds));
    await tx.delete(pollOptions).where(inArray(pollOptions.messageId, purgeIds));
    await tx.delete(polls).where(inArray(polls.messageId, purgeIds));
    await tx.delete(messages).where(inArray(messages.id, purgeIds));
  });
  return purgeIds.length;
}
