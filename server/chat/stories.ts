import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { isSupportedStoryMediaMimeType, normalizeStoryMediaMimeType } from "../../shared/story-media";
import { stories, storyViews, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { fail } from "../_core/errors";
import { displayNameForViewer, findDirectContactIds } from "./privacy";
import { isBlockedBetween, listBlockedUserIds } from "./safety";
import { deletePrivateObject, presignDownload } from "./storage";

const STORY_MEDIA_PREFIX = "private/stories/";
const STORY_URL_GRACE_MS = 5 * 60 * 1000;
const STORY_PURGE_BATCH_SIZE = 200;

export const DEFAULT_STORY_DURATION_HOURS = 24;
export const MIN_STORY_DURATION_HOURS = 1;
export const MAX_STORY_DURATION_HOURS = 30 * 24;

export function resolveStoryDurationHours(value?: number): number {
  const hours = value ?? DEFAULT_STORY_DURATION_HOURS;
  if (
    !Number.isSafeInteger(hours) ||
    hours < MIN_STORY_DURATION_HOURS ||
    hours > MAX_STORY_DURATION_HOURS
  ) {
    throw new Error("Escolha uma validade entre 1 hora e 30 dias para o Story");
  }
  return hours;
}

export function storyExpiresAt(createdAt: Date, durationHours: number): Date {
  return new Date(createdAt.getTime() + durationHours * 60 * 60 * 1000);
}

function storyDurationHours(createdAt: Date, expiresAt: Date): number {
  return Math.max(
    MIN_STORY_DURATION_HOURS,
    Math.round((expiresAt.getTime() - createdAt.getTime()) / (60 * 60 * 1000))
  );
}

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
  const blocked = await listBlockedUserIds(viewerId);
  const allowed = rows.filter(
    row => row.userId === viewerId || (contacts.has(row.userId) && !blocked.has(row.userId))
  );
  const ownStoryIds = allowed.filter(row => row.userId === viewerId).map(row => row.id);
  const viewCountRows = ownStoryIds.length
    ? await d
        .select({ storyId: storyViews.storyId, count: sql<number>`count(*)` })
        .from(storyViews)
        .where(inArray(storyViews.storyId, ownStoryIds))
        .groupBy(storyViews.storyId)
    : [];
  const viewCountByStory = new Map(
    viewCountRows.map(row => [row.storyId, Number(row.count)])
  );
  const grouped = new Map<number, {
    user: { id: number; name: string; username: string; avatarUrl: string | null; isOwn: boolean };
    stories: Array<{ id: number; kind: StoryKind; body: string | null; createdAt: Date; expiresAt: Date; durationHours: number; viewCount: number | null }>;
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
      durationHours: storyDurationHours(row.createdAt, row.expiresAt),
      viewCount: row.userId === viewerId ? (viewCountByStory.get(row.id) ?? 0) : null,
    });
  }
  return Array.from(grouped.values());
}

export async function createStory(
  userId: number,
  input: { body?: string; attachmentKey?: string; attachmentMime?: string; durationHours?: number }
) {
  const body = input.body?.trim() || null;
  const key = input.attachmentKey || null;
  const mime = input.attachmentMime ? normalizeStoryMediaMimeType(input.attachmentMime) : null;
  const durationHours = resolveStoryDurationHours(input.durationHours);
  if (!body && !key) throw new Error("Escreva um texto ou escolha uma foto/vídeo");
  if (body && body.length > 500) throw new Error("O texto do Story pode ter até 500 caracteres");

  let kind: StoryKind = "text";
  if (key) {
    if (key.length > 512 || !key.startsWith(`${STORY_MEDIA_PREFIX}${userId}/`)) {
      throw new Error("Arquivo de Story inválido");
    }
    if (!mime || !isSupportedStoryMediaMimeType(mime)) {
      throw new Error("Formato não suportado. Use JPG, PNG, WebP, GIF, MP4 ou WebM.");
    }
    kind = mime.startsWith("video/") ? "video" : "image";
  }

  const d = await db();
  const createdAt = new Date();
  const expiresAt = storyExpiresAt(createdAt, durationHours);
  const [result] = await d.insert(stories).values({
    userId,
    kind,
    body,
    attachmentKey: key,
    attachmentMime: mime,
    createdAt,
    expiresAt,
  });
  return { id: Number(result.insertId), createdAt, expiresAt, durationHours };
}

async function findVisibleStory(viewerId: number, storyId: number) {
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
  if (!row) fail("Story não encontrado ou expirado", "NOT_FOUND");
  if (row.userId !== viewerId) {
    if (await isBlockedBetween(viewerId, row.userId)) {
      fail("Sem acesso a este Story", "FORBIDDEN");
    }
    const contacts = await findDirectContactIds(d, viewerId, [row.userId]);
    if (!contacts.has(row.userId)) fail("Sem acesso a este Story", "FORBIDDEN");
  }
  return { d, row };
}

export async function getStoryMediaForUser(viewerId: number, storyId: number) {
  const { row } = await findVisibleStory(viewerId, storyId);
  if (!row.attachmentKey) fail("Story não encontrado ou expirado", "NOT_FOUND");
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
  };
}

export async function viewStory(viewerId: number, storyId: number) {
  const { d, row } = await findVisibleStory(viewerId, storyId);
  if (row.userId === viewerId) return { viewed: false } as const;
  await d
    .insert(storyViews)
    .values({ storyId, viewerId })
    .onDuplicateKeyUpdate({ set: { viewedAt: new Date() } });
  return { viewed: true } as const;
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

export async function purgeExpiredStories(): Promise<number> {
  const d = await db();
  const cutoff = new Date(Date.now() - STORY_URL_GRACE_MS);
  const expired = await d
    .select({ id: stories.id, attachmentKey: stories.attachmentKey })
    .from(stories)
    .where(
      or(
        lte(stories.expiresAt, cutoff),
        and(isNotNull(stories.deletedAt), lte(stories.deletedAt, cutoff))
      )
    )
    .limit(STORY_PURGE_BATCH_SIZE);
  if (!expired.length) return 0;

  const deletableIds: number[] = [];
  for (const story of expired) {
    if (story.attachmentKey) {
      try {
        await deletePrivateObject(story.attachmentKey);
      } catch (error) {
        console.error("[Stories] Could not delete expired Story media", error);
        continue;
      }
    }
    deletableIds.push(story.id);
  }
  if (!deletableIds.length) return 0;

  await d.transaction(async tx => {
    await tx.delete(storyViews).where(inArray(storyViews.storyId, deletableIds));
    await tx.delete(stories).where(inArray(stories.id, deletableIds));
  });
  return deletableIds.length;
}

export async function storyUpload(userId: number, fileName: string, mimeType: string, size: number, serverUpload = false) {
  const { storyAttachmentKey, presignUpload, MAX_ATTACHMENT_BYTES } = await import("./storage");
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_ATTACHMENT_BYTES) {
    throw new Error("Foto ou vídeo pode ter até 25 MB");
  }
  const mime = normalizeStoryMediaMimeType(mimeType);
  if (!isSupportedStoryMediaMimeType(mime)) {
    throw new Error("Formato não suportado. Use JPG, PNG, WebP, GIF, MP4 ou WebM.");
  }
  const key = storyAttachmentKey(userId, fileName, mime);
  if (serverUpload) {
    return { key, mimeType: mime, uploadUrl: "/api/stories/upload", uploadFields: {}, uploadMode: "server" as const };
  }
  if (process.env.NODE_ENV === "development") {
    return { key, mimeType: mime, uploadUrl: "/api/stories/upload", uploadFields: {}, uploadMode: "local" as const };
  }
  const upload = await presignUpload(key, mime, MAX_ATTACHMENT_BYTES);
  return { key, mimeType: mime, uploadUrl: upload.url, uploadFields: upload.fields, uploadMode: "s3" as const };
}
