import { and, eq } from "drizzle-orm";
import { conversationTopics } from "../../drizzle/schema";
import { getDb } from "../db";
import { getMembership } from "./permissions";

export const TOPIC_NAME_MAX = 40;
export const MAX_TOPICS = 30;

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

export function normalizeTopicName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Dê um nome para o tópico");
  if (name.length > TOPIC_NAME_MAX)
    throw new Error(`O nome do tópico pode ter até ${TOPIC_NAME_MAX} caracteres`);
  return name;
}

function isDuplicateEntry(error: unknown): boolean {
  const code =
    (error as { code?: string })?.code ??
    (error as { cause?: { code?: string } })?.cause?.code;
  return code === "ER_DUP_ENTRY" || code === "1062";
}

export type TopicView = { id: number; name: string };

/** Topics only exist in groups; direct chats and channels always return []. */
export async function listTopics(
  conversationId: number,
  userId: number
): Promise<TopicView[]> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (membership.conversation.kind !== "group") return [];
  const d = await db();
  return d
    .select({ id: conversationTopics.id, name: conversationTopics.name })
    .from(conversationTopics)
    .where(eq(conversationTopics.conversationId, conversationId))
    .orderBy(conversationTopics.name);
}

/**
 * Only owners/admins open topics; members post in the existing ones. Keeps a
 * group from turning into a topic free-for-all.
 */
export async function createTopic(
  conversationId: number,
  userId: number,
  rawName: string
): Promise<TopicView> {
  const name = normalizeTopicName(rawName);
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  if (membership.conversation.kind !== "group")
    throw new Error("Tópicos existem apenas em grupos");
  if (membership.member.role === "member")
    throw new Error("Só administradores criam tópicos");
  const d = await db();
  const existing = await d
    .select({ id: conversationTopics.id })
    .from(conversationTopics)
    .where(eq(conversationTopics.conversationId, conversationId));
  if (existing.length >= MAX_TOPICS)
    throw new Error(`Este grupo pode ter no máximo ${MAX_TOPICS} tópicos`);
  try {
    const [created] = await d.insert(conversationTopics).values({
      conversationId,
      name,
      createdBy: userId,
    });
    return { id: Number(created.insertId), name };
  } catch (error) {
    if (isDuplicateEntry(error))
      throw new Error("Já existe um tópico com esse nome");
    throw error;
  }
}

/** Used by `chat.send` and `chat.messages` before trusting a topicId. */
export async function assertTopicInConversation(
  conversationId: number,
  topicId: number
): Promise<void> {
  const d = await db();
  const [topic] = await d
    .select({ id: conversationTopics.id })
    .from(conversationTopics)
    .where(
      and(
        eq(conversationTopics.id, topicId),
        eq(conversationTopics.conversationId, conversationId)
      )
    )
    .limit(1);
  if (!topic) throw new Error("Tópico não encontrado neste grupo");
}
