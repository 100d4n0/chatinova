import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { stories, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { fail } from "../_core/errors";
import { displayNameForViewer, findDirectContactIds } from "./privacy";
import { presignDownload } from "./storage";

const STORY_TTL_MS = 24 * 60 * 60 * 1000;
const STORY_MEDIA_PREFIX = "private/stories/";

type StoryKind = "text" | "image" | "video";

async function db() {
  const instance = await getDb();
  if (!instance) throw new Error("Banco de dados indisponível");
  return instance;
}

export async function listStories(viewerId: number) {
  const d = await db();
  const now = new Date();
  const rows = await d
    .select({
      id: stories.id,
      userId: stories.userId,
      kind: stories.kind,
      body: stories.body,
      createdAt: stories.createdAt,
      expiresAt: stories.expiresAt,
      name: users.name,
      username: users.username,
      avatarUrl: users.avatarUrl,
      hidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
      phone: users.phone,
    })
    .from(stories)
    .innerJoin(users, eq(users.id, stories.userId))
    .where(and(gt(stories.expiresAt, now), isNull(stories.deletedAt)))
    .orderBy(desc(stories.createdAt))
    .limit(500);

  const authorIds = Array.from(new Set(rows.map(row => row.userId).filter(id => id !== viewerId)));
  const contacts = await findDirectContactIds(d, viewerId, authorIds);
  const allowed = rows.filter(row => row.userId === viewerId || contacts.has(row.userId));
  const grouped = new Map<number, {
    user: { id: number; name: string; username: string; avatarUrl: string | null; isOwn: boolean };
    stories: Array<{ id: number; kind: StoryKind; body: string | null; createdAt: Date; expiresAt: Date }>;
  }>();

  for (const row of allowed) {
    let group = grouped.get(row.userId);
    if (!group) {
      group = {
        user: {
          id: row.userId,
          name: displayNameForViewer({
            id: row.userId,
            name: row.name,
            username: row.username,
            phone: row.phone,
            hidePhoneFromNonContacts: row.hidePhoneFromNonContacts,
          }, viewerId, contacts),
          username: row.username,
          avatarUrl: row.avatarUrl,
          isOwn: row.userId === viewerId,
        },
        stories: [],
      };
      grouped.set(row.userId, group);
    }
    group.stories.push({
      id: row.id,
      kind: row.kind,
      body: row.body,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    });
  }
  return Array.from(grouped.values());
}

export async function createStory(
  userId: number,
  input: { body?: string; attachmentKey?: string; attachmentMime?: string }
) {
  const body = input.body?.trim() || null;
  const key = input.attachmentKey || null;
  const mime = input.attachmentMime?.toLowerCase() || null;
  if (!body && !key) throw new Error("Escreva um texto ou escolha uma foto/vídeo");
  if (body && body.length > 500) throw new Error("O texto do Story pode ter até 500 caracteres");

  let kind: StoryKind = "text";
  if (key) {
    if (key.length > 512 || !key.startsWith(`${STORY_MEDIA_PREFIX}${userId}/`)) {
      throw new Error("Arquivo de Story inválido");
    }
    if (!mime || (!mime.startsWith("image/") && !mime.startsWith("video/"))) {
      throw new Error("Stories aceitam apenas fotos e vídeos");
    }
    if (mime === "image/svg+xml") throw new Error("Esse formato de imagem não é permitido");
    kind = mime.startsWith("video/") ? "video" : "image";
  }

  const d = await db();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + STORY_TTL_MS);
  const [result] = await d.insert(stories).values({
    userId,
    kind,
    body,
    attachmentKey: key,
    attachmentMime: mime,
    createdAt,
    expiresAt,
  });
  return { id: Number(result.insertId), createdAt, expiresAt };
}

export async function getStoryMediaForUser(viewerId: number, storyId: number) {
  const d = await db();
  const [row] = await d.select({
    id: stories.id,
    userId: stories.userId,
    expiresAt: stories.expiresAt,
    attachmentKey: stories.attachmentKey,
    attachmentMime: stories.attachmentMime,
  }).from(stories).where(and(
    eq(stories.id, storyId),
    gt(stories.expiresAt, new Date()),
    isNull(stories.deletedAt),
  )).limit(1);
  if (!row?.attachmentKey) fail("Story não encontrado ou expirado", "NOT_FOUND");
  if (row.userId !== viewerId) {
    const contacts = await findDirectContactIds(d, viewerId, [row.userId]);
    if (!contacts.has(row.userId)) fail("Sem acesso a este Story", "FORBIDDEN");
  }
  if (!row.attachmentKey.startsWith(`${STORY_MEDIA_PREFIX}${row.userId}/`)) {
    throw new Error("Arquivo de Story inválido");
  }
  return { key: row.attachmentKey, mimeType: row.attachmentMime, expiresAt: row.expiresAt };
}

export async function storyMediaUrl(viewerId: number, storyId: number) {
  const media = await getStoryMediaForUser(viewerId, storyId);
  const remainingSeconds = Math.floor((media.expiresAt.getTime() - Date.now()) / 1000);
  if (remainingSeconds < 1) fail("Story expirado", "NOT_FOUND");
  if (process.env.NODE_ENV === "development") {
    return { url: `/api/stories/${storyId}/media`, mimeType: media.mimeType, requiresAuth: true };
  }
  return {
    url: await presignDownload(media.key, Math.min(300, remainingSeconds)),
    mimeType: media.mimeType,
    requiresAuth: false,
  };
}

export async function deleteStory(userId: number, storyId: number) {
  const d = await db();
  const [row] = await d.select({ id: stories.id }).from(stories).where(and(
    eq(stories.id, storyId),
    eq(stories.userId, userId),
    isNull(stories.deletedAt),
  )).limit(1);
  if (!row) fail("Story não encontrado", "NOT_FOUND");
  await d.update(stories).set({ deletedAt: new Date() }).where(eq(stories.id, storyId));
  return { success: true };
}

export async function storyUpload(userId: number, fileName: string, mimeType: string, size: number) {
  const { storyAttachmentKey, presignUpload, MAX_ATTACHMENT_BYTES } = await import("./storage");
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_ATTACHMENT_BYTES) {
    throw new Error("Foto ou vídeo pode ter até 25 MB");
  }
  const mime = mimeType.toLowerCase();
  if ((!mime.startsWith("image/") && !mime.startsWith("video/")) || mime === "image/svg+xml") {
    throw new Error("Stories aceitam apenas fotos e vídeos");
  }
  const key = storyAttachmentKey(userId, fileName, mime);
  if (process.env.NODE_ENV === "development") {
    return { key, mimeType: mime, uploadUrl: "/api/stories/upload", uploadFields: {}, uploadMode: "local" as const };
  }
  const upload = await presignUpload(key, mime, MAX_ATTACHMENT_BYTES);
  return { key, mimeType: mime, uploadUrl: upload.url, uploadFields: upload.fields, uploadMode: "s3" as const };
}
