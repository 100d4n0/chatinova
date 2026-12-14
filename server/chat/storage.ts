import { randomBytes } from "node:crypto";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const ALLOWED_MIME_PREFIXES = ["image/", "video/", "audio/"];
const ALLOWED_MIME_EXACT = new Set([
  "application/pdf", "application/zip", "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "text/plain", "text/csv",
]);

export function isAllowedMime(mime: string): boolean {
  const value = mime.toLowerCase();
  return ALLOWED_MIME_PREFIXES.some(prefix => value.startsWith(prefix)) || ALLOWED_MIME_EXACT.has(value);
}

export function safeExtension(fileName: string, mime: string): string {
  const fromName = /\.([a-z0-9]{1,8})$/i.exec(fileName)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const map: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
    "video/mp4": "mp4", "video/webm": "webm", "audio/webm": "webm", "audio/mpeg": "mp3",
    "audio/ogg": "ogg", "audio/wav": "wav", "application/pdf": "pdf",
  };
  return map[mime.toLowerCase()] ?? "bin";
}

function setting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Armazenamento S3 não configurado (${name})`);
  return value;
}

function s3(): { client: S3Client; bucket: string } {
  return {
    client: new S3Client({
      endpoint: setting("S3_ENDPOINT"), region: setting("S3_REGION"), forcePathStyle: true,
      credentials: { accessKeyId: setting("S3_ACCESS_KEY_ID"), secretAccessKey: setting("S3_SECRET_ACCESS_KEY") },
    }),
    bucket: setting("S3_BUCKET"),
  };
}

export function chatAttachmentKey(conversationId: number, fileName: string, mime: string): string {
  return `private/chat/${conversationId}/${Date.now()}-${randomBytes(8).toString("hex")}.${safeExtension(fileName, mime)}`;
}

const CHAT_ATTACHMENT_KEY = /^private\/chat\/(\d+)\/\d{10,}-[a-f0-9]{16}\.[a-z0-9]{1,8}$/;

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

export type AttachmentKind = "text" | "image" | "video" | "file" | "audio" | "system";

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
    case "file":
      return Boolean(value) && !value.startsWith("image/") && !value.startsWith("video/") && !value.startsWith("audio/");
    case "text":
      return value === "";
    default:
      return false;
  }
}

export function avatarKey(userId: number, fileName: string, mime: string): string {
  return `public/avatars/${userId}-${Date.now()}-${randomBytes(6).toString("hex")}.${safeExtension(fileName, mime)}`;
}

export async function presignUpload(key: string, mimeType: string): Promise<string> {
  assertStorageKey(key);
  const { client, bucket } = s3();
  return getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mimeType }), {
    expiresIn: 300, signableHeaders: new Set(["content-type"]),
  });
}

export async function presignDownload(key: string, expires = 300): Promise<string> {
  assertStorageKey(key);
  const { client, bucket } = s3();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: expires });
}

export function publicAvatarUrl(key: string): string {
  if (!key.startsWith("public/avatars/")) throw new Error("Chave de avatar inválida");
  const domain = setting("APP_DOMAIN");
  return `https://${domain}/${setting("S3_BUCKET")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export function assertStorageKey(key: string): void {
  const parts = key.split("/");
  if (!key || key.startsWith("/") || key.includes("\\") || parts.some(part => !part || part === "." || part === "..")) {
    throw new Error("Chave de armazenamento inválida");
  }
  if (!key.startsWith("private/chat/") && !key.startsWith("public/avatars/")) {
    throw new Error("Prefixo de armazenamento não autorizado");
  }
}
