import { and, eq, inArray } from "drizzle-orm";
import {
  chatFolders,
  conversationMembers,
  folderConversations,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { getMembership } from "./permissions";

export const MAX_FOLDERS = 50;
export const FOLDER_NAME_MAX = 40;

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

/**
 * Folder names are personal labels: trim, collapse inner whitespace and cap
 * the length. Empty names are rejected instead of silently becoming "Pasta".
 */
export function normalizeFolderName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Dê um nome para a pasta");
  if (name.length > FOLDER_NAME_MAX)
    throw new Error(`O nome da pasta pode ter até ${FOLDER_NAME_MAX} caracteres`);
  return name;
}

function isDuplicateEntry(error: unknown): boolean {
  const code =
    (error as { code?: string; cause?: { code?: string } })?.code ??
    (error as { cause?: { code?: string } })?.cause?.code;
  return code === "ER_DUP_ENTRY" || code === "1062";
}

export type FolderView = {
  id: number;
  name: string;
  position: number;
  conversationIds: number[];
};

/** Folders of one person, already limited to conversations they still belong to. */
export async function listFolders(userId: number): Promise<FolderView[]> {
  const d = await db();
  const folders = await d
    .select({
      id: chatFolders.id,
      name: chatFolders.name,
      position: chatFolders.position,
    })
    .from(chatFolders)
    .where(eq(chatFolders.userId, userId))
    .orderBy(chatFolders.position, chatFolders.id);

  if (folders.length === 0) return [];

  const rows = await d
    .select({
      folderId: folderConversations.folderId,
      conversationId: folderConversations.conversationId,
    })
    .from(folderConversations)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, folderConversations.conversationId),
        eq(conversationMembers.userId, userId)
      )
    )
    .where(
      and(
        eq(folderConversations.userId, userId),
        inArray(
          folderConversations.folderId,
          folders.map(folder => folder.id)
        )
      )
    );

  const byFolder = new Map<number, number[]>();
  for (const row of rows) {
    const list = byFolder.get(row.folderId) ?? [];
    list.push(row.conversationId);
    byFolder.set(row.folderId, list);
  }

  return folders.map(folder => ({
    ...folder,
    conversationIds: byFolder.get(folder.id) ?? [],
  }));
}

export async function createFolder(
  userId: number,
  rawName: string
): Promise<FolderView> {
  const name = normalizeFolderName(rawName);
  const d = await db();
  const existing = await d
    .select({ id: chatFolders.id })
    .from(chatFolders)
    .where(eq(chatFolders.userId, userId));
  if (existing.length >= MAX_FOLDERS)
    throw new Error(`Você pode ter no máximo ${MAX_FOLDERS} pastas`);
  try {
    const [created] = await d.insert(chatFolders).values({
      userId,
      name,
      position: existing.length,
    });
    return {
      id: Number(created.insertId),
      name,
      position: existing.length,
      conversationIds: [],
    };
  } catch (error) {
    if (isDuplicateEntry(error))
      throw new Error("Já existe uma pasta com esse nome");
    throw error;
  }
}

async function folderForUser(userId: number, folderId: number) {
  const d = await db();
  const [folder] = await d
    .select({ id: chatFolders.id, name: chatFolders.name })
    .from(chatFolders)
    .where(and(eq(chatFolders.id, folderId), eq(chatFolders.userId, userId)))
    .limit(1);
  if (!folder) throw new Error("Pasta não encontrada");
  return folder;
}

export async function renameFolder(
  userId: number,
  folderId: number,
  rawName: string
): Promise<{ id: number; name: string }> {
  const name = normalizeFolderName(rawName);
  await folderForUser(userId, folderId);
  const d = await db();
  try {
    await d
      .update(chatFolders)
      .set({ name })
      .where(and(eq(chatFolders.id, folderId), eq(chatFolders.userId, userId)));
  } catch (error) {
    if (isDuplicateEntry(error))
      throw new Error("Já existe uma pasta com esse nome");
    throw error;
  }
  return { id: folderId, name };
}

export async function deleteFolder(
  userId: number,
  folderId: number
): Promise<{ ok: true }> {
  await folderForUser(userId, folderId);
  const d = await db();
  await d
    .delete(folderConversations)
    .where(
      and(
        eq(folderConversations.folderId, folderId),
        eq(folderConversations.userId, userId)
      )
    );
  await d
    .delete(chatFolders)
    .where(and(eq(chatFolders.id, folderId), eq(chatFolders.userId, userId)));
  return { ok: true };
}

/**
 * Moves a conversation to a folder (or removes it from any folder when
 * `folderId` is null). Other members' folders are never touched.
 */
export async function moveConversationToFolder(
  userId: number,
  conversationId: number,
  folderId: number | null
): Promise<{ conversationId: number; folderId: number | null }> {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa desta conversa");
  const d = await db();
  if (folderId === null) {
    await d
      .delete(folderConversations)
      .where(
        and(
          eq(folderConversations.userId, userId),
          eq(folderConversations.conversationId, conversationId)
        )
      );
    return { conversationId, folderId: null };
  }
  await folderForUser(userId, folderId);
  await d
    .insert(folderConversations)
    .values({ folderId, userId, conversationId })
    .onDuplicateKeyUpdate({ set: { folderId } });
  return { conversationId, folderId };
}
