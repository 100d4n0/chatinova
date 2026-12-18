import { randomBytes } from "node:crypto";
import { readFile, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { audioFileExtension, normalizeAudioMimeType } from "../../shared/audio";
import { isSupportedStoryMediaMimeType, normalizeStoryMediaMimeType } from "../../shared/story-media";
import { getAppOrigin } from "../_core/appOrigin";

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const PREVIEW_AVATAR_DIR = join(tmpdir(), "chatinova-preview-avatars");
const PREVIEW_STORY_DIR = join(tmpdir(), "chatinova-preview-stories");
const PREVIEW_CHAT_DIR = join(tmpdir(), "chatinova-preview-chat");

export function isAllowedMime(mime: string): boolean {
  const value = mime.toLowerCase();
  // Conversas aceitam qualquer tipo de arquivo. O MIME pode ser desconhecido
  // no navegador (application/octet-stream); autenticação e limite de tamanho
  // continuam sendo aplicados pela rota de upload.
  return value.length > 0 && value.length <= 120 && !/[\r\n]/.test(value);
}

export function safeExtension(fileName: string, mime: string): string {
  const fromName = /\.([a-z0-9][a-z0-9._-]{0,31})$/i.exec(fileName)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const normalizedMime = normalizeAudioMimeType(mime);
  const map: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
    "video/mp4": "mp4", "video/webm": "webm", "application/pdf": "pdf",
  };
  return map[normalizedMime] ?? (normalizedMime.startsWith("audio/") ? audioFileExtension(normalizedMime) : "bin");
}

function setting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Armazenamento S3 não configurado (${name})`);
  return value;
}

function s3(internal = false): { client: S3Client; bucket: string } {
  const endpoint = internal
    ? process.env.S3_INTERNAL_ENDPOINT?.trim() || setting("S3_ENDPOINT")
    : setting("S3_ENDPOINT");
  return {
    client: new S3Client({
      endpoint, region: setting("S3_REGION"), forcePathStyle: true,
      credentials: { accessKeyId: setting("S3_ACCESS_KEY_ID"), secretAccessKey: setting("S3_SECRET_ACCESS_KEY") },
    }),
    bucket: setting("S3_BUCKET"),
  };
}

export function chatAttachmentKey(conversationId: number, fileName: string, mime: string): string {
  return `private/chat/${conversationId}/${Date.now()}-${randomBytes(8).toString("hex")}.${safeExtension(fileName, mime)}`;
}

const CHAT_ATTACHMENT_KEY = /^private\/chat\/(\d+)\/\d{10,}-[a-f0-9]{16}\.[a-z0-9][a-z0-9._-]{0,31}$/;

/**
 * A message may only reference an attachment key generated for its own
 * conversation. Without this check a client could attach files from another
 * conversation (or arbitrary storage paths) by sending the key directly to
 * `chat.send`.
 */
export function isChatAttachmentKeyFor(key: string, conversationId: number): boolean {
  const match = CHAT_ATTACHMENT_KEY.exec(key);
  if (!match) return false;
  return Number(match[1]) === conversationId;
}

export type AttachmentKind = "text" | "image" | "video" | "file" | "audio" | "voice" | "sticker" | "animation" | "location" | "contact" | "system" | "poll";

/** Keeps `kind` and MIME type consistent so the UI renders the right player. */
export function attachmentKindMatches(kind: AttachmentKind, mime: string | null | undefined): boolean {
  const value = (mime ?? "").toLowerCase();
  switch (kind) {
    case "image":
      return value.startsWith("image/");
    case "video":
      return value.startsWith("video/");
    case "audio":
      return value.startsWith("audio/");
    case "voice":
      return value.startsWith("audio/");
    case "sticker":
      return value.startsWith("image/") || value === "application/x-tgsticker";
    case "animation":
      return value === "image/gif" || value.startsWith("video/");
    case "location":
    case "contact":
      return value === "";
    case "file":
      return Boolean(value) && !value.startsWith("image/") && !value.startsWith("video/") && !value.startsWith("audio/");
    case "text":
      return value === "";
    default:
      return false;
  }
}

/**
 * Trust the bytes, not the Content-Type header: an uploader could otherwise
 * send any payload labelled "image/jpeg" and have it stored as a public photo.
 */
export function looksLikeImageBuffer(
  buffer: Buffer,
  mime: string
): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  const value = mime.toLowerCase();
  if (value === "image/jpeg" || value === "image/jpg")
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (value === "image/png")
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  if (value === "image/gif")
    return buffer.subarray(0, 4).toString("latin1") === "GIF8";
  if (value === "image/webp")
    return (
      buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
      buffer.subarray(8, 12).toString("latin1") === "WEBP"
    );
  return false;
}

export function storyAttachmentKey(userId: number, fileName: string, mime: string): string {
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Usuário inválido para upload de Story");
  return `private/stories/${userId}/${Date.now()}-${randomBytes(8).toString("hex")}.${safeExtension(fileName, mime)}`;
}

export function avatarKey(userId: number, fileName: string, mime: string): string {
  return `public/avatars/${userId}-${Date.now()}-${randomBytes(6).toString("hex")}.${safeExtension(fileName, mime)}`;
}

/**
 * Two-argument calls preserve the original signed PUT contract. New callers
 * pass an explicit byte limit and receive a POST policy enforcing both size
 * and MIME type at object storage.
 */
export function presignUpload(key: string, mimeType: string): Promise<string>;
export function presignUpload(
  key: string,
  mimeType: string,
  maxBytes: number
): Promise<{ url: string; fields: Record<string, string> }>;
export async function presignUpload(
  key: string,
  mimeType: string,
  maxBytes?: number
): Promise<string | { url: string; fields: Record<string, string> }> {
  assertStorageKey(key);
  const { client, bucket } = s3();
  if (maxBytes === undefined) {
    return getSignedUrl(
      client,
      new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mimeType }),
      { expiresIn: 300, signableHeaders: new Set(["content-type"]) },
    );
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error("Limite de upload inválido");
  return createPresignedPost(client, {
    Bucket: bucket,
    Key: key,
    Conditions: [
      ["content-length-range", 1, maxBytes],
      ["eq", "$Content-Type", mimeType],
    ],
    Fields: { "Content-Type": mimeType },
    Expires: 300,
  });
}

/** Main-branch authenticated streaming endpoint storage adapter. */
export async function getAttachmentObject(key: string, range?: string) {
  assertStorageKey(key);
  if (!key.startsWith("private/chat/")) throw new Error("Chave de anexo inválida");
  if (process.env.NODE_ENV === "development") {
    const filePath = localChatPath(key);
    try {
      const [body, contentType] = await Promise.all([readFile(filePath), readFile(`${filePath}.mime`, "utf8")]);
      const ranged = range ? applyByteRange(body, range) : { body, contentRange: undefined };
      return { Body: Readable.from(ranged.body), ContentType: contentType.trim().toLowerCase(), ContentLength: ranged.body.length, ContentRange: ranged.contentRange };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw Object.assign(new Error("Anexo não encontrado"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
      }
      throw error;
    }
  }
  const { client, bucket } = s3(true);
  return client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range }));
}

/** Main-branch authenticated PUT endpoint storage adapter, with a hard cap. */
export async function putAttachmentObject(
  key: string,
  body: Uint8Array,
  mimeType: string
): Promise<void> {
  assertStorageKey(key);
  if (!(body instanceof Uint8Array) || body.length === 0 || body.length > MAX_ATTACHMENT_BYTES) {
    throw new Error("Tamanho de anexo inválido");
  }
  if (!key.startsWith("private/chat/")) throw new Error("Chave de anexo inválida");
  if (process.env.NODE_ENV === "development") {
    const filePath = localChatPath(key);
    await mkdir(join(PREVIEW_CHAT_DIR, key.split("/")[2]), { recursive: true, mode: 0o700 });
    await writeFile(filePath, body, { mode: 0o600 });
    await writeFile(`${filePath}.mime`, mimeType, { mode: 0o600 });
    return;
  }
  const { client, bucket } = s3(true);
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentLength: body.length,
    ContentType: mimeType,
  }));
}

export async function presignDownload(key: string, expires = 300): Promise<string> {
  assertStorageKey(key);
  const { client, bucket } = s3();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: expires });
}

export async function deletePrivateObject(key: string): Promise<void> {
  assertStorageKey(key);
  if (!key.startsWith("private/chat/") && !key.startsWith("private/stories/")) {
    throw new Error("Somente objetos privados podem ser removidos por esta rotina");
  }
  if (process.env.NODE_ENV === "development") {
    const filePath = key.startsWith("private/stories/") ? localStoryPath(key) : localChatPath(key);
    await Promise.all([rm(filePath, { force: true }), rm(`${filePath}.mime`, { force: true })]);
    return;
  }
  const { client, bucket } = s3(true);
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

export async function getPublicAvatarObject(key: string) {
  assertStorageKey(key);
  if (!key.startsWith("public/avatars/")) throw new Error("Chave de avatar inválida");
  if (process.env.NODE_ENV === "development") {
    const filePath = localAvatarPath(key);
    try {
      const [body, contentType] = await Promise.all([
        readFile(filePath),
        readFile(`${filePath}.mime`, "utf8"),
      ]);
      return { Body: Readable.from(body), ContentType: contentType, ContentLength: body.length };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw Object.assign(new Error("Avatar não encontrado"), {
          name: "NoSuchKey",
          $metadata: { httpStatusCode: 404 },
        });
      }
      throw error;
    }
  }
  const { client, bucket } = s3(true);
  const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return {
    Body: object.Body as Readable | undefined,
    ContentType: object.ContentType,
    ContentLength: object.ContentLength,
    $metadata: object.$metadata,
  };
}

export async function putPublicAvatarObject(key: string, body: Buffer, contentType: string): Promise<void> {
  assertStorageKey(key);
  if (!key.startsWith("public/avatars/")) throw new Error("Chave de avatar inválida");
  if (!body.length || body.length > MAX_AVATAR_BYTES) throw new Error("Tamanho de foto inválido");

  if (process.env.NODE_ENV === "development") {
    const filePath = localAvatarPath(key);
    await mkdir(PREVIEW_AVATAR_DIR, { recursive: true });
    await writeFile(filePath, body, { mode: 0o600 });
    await writeFile(`${filePath}.mime`, contentType, { mode: 0o600 });
    return;
  }

  const { client, bucket } = s3(true);
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentLength: body.length,
    ContentType: contentType,
    CacheControl: "public, max-age=31536000, immutable",
  }));
}

export async function getPreviewStoryObject(key: string) {
  assertStorageKey(key);
  if (process.env.NODE_ENV !== "development") throw new Error("Storage local de Stories disponível somente em development");
  if (!key.startsWith("private/stories/")) throw new Error("Chave de Story inválida");
  const filePath = localStoryPath(key);
  try {
    const [body, contentType] = await Promise.all([
      readFile(filePath),
      readFile(`${filePath}.mime`, "utf8"),
    ]);
    const mime = normalizeStoryMediaMimeType(contentType);
    if (!isSupportedStoryMediaMimeType(mime) || body.length > MAX_ATTACHMENT_BYTES) {
      throw new Error("Mídia de Story inválida");
    }
    return { Body: Readable.from(body), ContentType: mime, ContentLength: body.length };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw Object.assign(new Error("Story não encontrado"), {
        name: "NoSuchKey",
        $metadata: { httpStatusCode: 404 },
      });
    }
    throw error;
  }
}

/** Reads private Story media server-side so the browser never needs direct S3 access. */
export async function getStoryMediaObject(key: string, fallbackMimeType?: string) {
  assertStorageKey(key);
  if (!key.startsWith("private/stories/")) throw new Error("Chave de Story inválida");
  if (process.env.NODE_ENV === "development") return getPreviewStoryObject(key);

  const { client, bucket } = s3(true);
  const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const mime = normalizeStoryMediaMimeType(fallbackMimeType || object.ContentType || "");
  return {
    Body: object.Body as Readable | undefined,
    ContentType: mime || undefined,
    ContentLength: object.ContentLength,
    $metadata: object.$metadata,
  };
}

export async function putPreviewStoryObject(key: string, body: Buffer, contentType: string): Promise<void> {
  assertStorageKey(key);
  if (process.env.NODE_ENV !== "development") throw new Error("Storage local de Stories disponível somente em development");
  if (!key.startsWith("private/stories/")) throw new Error("Chave de Story inválida");
  if (!Buffer.isBuffer(body) || body.length === 0 || body.length > MAX_ATTACHMENT_BYTES) {
    throw new Error("Tamanho de mídia de Story inválido");
  }
  const mime = normalizeStoryMediaMimeType(contentType);
  if (!isSupportedStoryMediaMimeType(mime)) throw new Error("Formato de mídia de Story inválido");
  const filePath = localStoryPath(key);
  await mkdir(join(PREVIEW_STORY_DIR, key.split("/")[2]), { recursive: true, mode: 0o700 });
  try {
    await writeFile(filePath, body, { mode: 0o600, flag: "wx" });
    await writeFile(`${filePath}.mime`, mime, { mode: 0o600, flag: "wx" });
  } catch (error) {
    await Promise.all([rm(filePath, { force: true }), rm(`${filePath}.mime`, { force: true })]);
    throw error;
  }
}

export async function putStoryMediaObject(key: string, body: Buffer, contentType: string): Promise<void> {
  assertStorageKey(key);
  if (!key.startsWith("private/stories/")) throw new Error("Chave de Story inválida");
  if (!Buffer.isBuffer(body) || body.length === 0 || body.length > MAX_ATTACHMENT_BYTES) {
    throw new Error("Tamanho de mídia de Story inválido");
  }
  const mime = normalizeStoryMediaMimeType(contentType);
  if (!isSupportedStoryMediaMimeType(mime)) throw new Error("Formato de mídia de Story inválido");
  if (process.env.NODE_ENV === "development") {
    await putPreviewStoryObject(key, body, mime);
    return;
  }
  const { client, bucket } = s3(true);
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentLength: body.length,
    ContentType: mime,
  }));
}

function localStoryPath(key: string): string {
  const parts = key.split("/");
  if (
    parts.length !== 4 ||
    parts[0] !== "private" ||
    parts[1] !== "stories" ||
    !/^\d+$/.test(parts[2]) ||
    !parts[3] ||
    parts[3] !== basename(parts[3])
  ) throw new Error("Chave de Story inválida");
  return join(PREVIEW_STORY_DIR, parts[2], parts[3]);
}

function localChatPath(key: string): string {
  const parts = key.split("/");
  if (parts.length !== 4 || parts[0] !== "private" || parts[1] !== "chat" || !/^\d+$/.test(parts[2]) || !parts[3] || parts[3] !== basename(parts[3])) {
    throw new Error("Chave de anexo inválida");
  }
  return join(PREVIEW_CHAT_DIR, parts[2], parts[3]);
}

function applyByteRange(body: Buffer, range: string): { body: Buffer; contentRange?: string } {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return { body };
  const start = match[1] ? Number(match[1]) : 0;
  const requestedEnd = match[2] ? Number(match[2]) : body.length - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start < 0 || start >= body.length || requestedEnd < start) {
    throw Object.assign(new Error("Faixa inválida"), { $metadata: { httpStatusCode: 416 } });
  }
  const end = Math.min(requestedEnd, body.length - 1);
  return { body: body.subarray(start, end + 1), contentRange: `bytes ${start}-${end}/${body.length}` };
}

function localAvatarPath(key: string): string {
  const parts = key.split("/");
  if (
    parts.length !== 3 ||
    parts[0] !== "public" ||
    parts[1] !== "avatars" ||
    !parts[2] ||
    parts[2] !== basename(parts[2])
  ) throw new Error("Chave de avatar inválida");
  return join(PREVIEW_AVATAR_DIR, parts[2]);
}

export function publicAvatarUrl(key: string): string {
  if (!key.startsWith("public/avatars/")) throw new Error("Chave de avatar inválida");
  return `${getAppOrigin()}/${setting("S3_BUCKET")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export function assertStorageKey(key: string): void {
  const parts = key.split("/");
  if (!key || key.startsWith("/") || key.includes("\\") || parts.some(part => !part || part === "." || part === "..")) {
    throw new Error("Chave de armazenamento inválida");
  }
  if (!key.startsWith("private/chat/") && !key.startsWith("private/stories/") && !key.startsWith("public/avatars/")) {
    throw new Error("Prefixo de armazenamento não autorizado");
  }
}
