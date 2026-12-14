import { and, asc, eq } from "drizzle-orm";
import {
  conversationMembers,
  personalConversationFolders,
  personalFolders,
} from "../../drizzle/schema";
import { getDb } from "../db";

export const MAX_PERSONAL_FOLDER_NAME_LENGTH = 48;

export function normalizePersonalFolderName(value: string): string {
  const name = value.trim();
  if (!name) throw new Error("Informe um nome para a pasta");
  if (name.length > MAX_PERSONAL_FOLDER_NAME_LENGTH) {
    throw new Error(
      `O nome da pasta deve ter até ${MAX_PERSONAL_FOLDER_NAME_LENGTH} caracteres`
    );
  }
  return name;
}

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

export async function listPersonalFolders(userId: number) {
  const d = await db();
  return d
    .select({ id: personalFolders.id, name: personalFolders.name })
    .from(personalFolders)
    .where(eq(personalFolders.userId, userId))
    .orderBy(asc(personalFolders.name), asc(personalFolders.id));
}

export async function createPersonalFolder(userId: number, rawName: string) {
  const name = normalizePersonalFolderName(rawName);
  const d = await db();
  const [existing] = await d
    .select({ id: personalFolders.id })
    .from(personalFolders)
    .where(
      and(eq(personalFolders.userId, userId), eq(personalFolders.name, name))
    )
    .limit(1);
  if (existing) throw new Error("Você já tem uma pasta com esse nome");
  const [result] = await d.insert(personalFolders).values({ userId, name });
  return { id: Number(result.insertId), name };
}

export async function renamePersonalFolder(
  userId: number,
  folderId: number,
  rawName: string
) {
  const name = normalizePersonalFolderName(rawName);
  const d = await db();
  const [folder] = await d
    .select({ id: personalFolders.id })
    .from(personalFolders)
    .where(
      and(eq(personalFolders.id, folderId), eq(personalFolders.userId, userId))
    )
    .limit(1);
  if (!folder) throw new Error("Pasta não encontrada");
  const [duplicate] = await d
    .select({ id: personalFolders.id })
    .from(personalFolders)
    .where(
      and(eq(personalFolders.userId, userId), eq(personalFolders.name, name))
    )
    .limit(1);
  if (duplicate && duplicate.id !== folderId)
    throw new Error("Você já tem uma pasta com esse nome");
  await d
    .update(personalFolders)
    .set({ name })
    .where(
      and(eq(personalFolders.id, folderId), eq(personalFolders.userId, userId))
    );
  return { id: folderId, name };
}

export async function deletePersonalFolder(userId: number, folderId: number) {
  const d = await db();
  await d.transaction(async tx => {
    const [folder] = await tx
      .select({ id: personalFolders.id })
      .from(personalFolders)
      .where(
        and(
          eq(personalFolders.id, folderId),
          eq(personalFolders.userId, userId)
        )
      )
      .limit(1);
    if (!folder) throw new Error("Pasta não encontrada");
    await tx
      .delete(personalConversationFolders)
      .where(
        and(
          eq(personalConversationFolders.userId, userId),
          eq(personalConversationFolders.folderId, folderId)
        )
      );
    await tx
      .delete(personalFolders)
      .where(
        and(
          eq(personalFolders.id, folderId),
          eq(personalFolders.userId, userId)
        )
      );
  });
  return { success: true };
}

export async function setConversationPersonalFolder(
  userId: number,
  conversationId: number,
  folderId: number | null
) {
  const d = await db();
  const [membership] = await d
    .select({ id: conversationMembers.id })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.userId, userId),
        eq(conversationMembers.conversationId, conversationId)
      )
    )
    .limit(1);
  if (!membership) throw new Error("Você não participa desta conversa");

  if (folderId === null) {
    await d
      .delete(personalConversationFolders)
      .where(
        and(
          eq(personalConversationFolders.userId, userId),
          eq(personalConversationFolders.conversationId, conversationId)
        )
      );
    return { conversationId, folderId: null };
  }

  const [folder] = await d
    .select({ id: personalFolders.id })
    .from(personalFolders)
    .where(
      and(eq(personalFolders.id, folderId), eq(personalFolders.userId, userId))
    )
    .limit(1);
  if (!folder) throw new Error("Pasta não encontrada");

  await d
    .insert(personalConversationFolders)
    .values({ userId, conversationId, folderId })
    .onDuplicateKeyUpdate({ set: { folderId } });
  return { conversationId, folderId };
}
