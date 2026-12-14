import { randomBytes } from "node:crypto";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getAppOrigin } from "../_core/appOrigin";
import { audioFileExtension, normalizeAudioMimeType } from "../../shared/audio";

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

export async function getAttachmentObject(key: string, range?: string) {
  assertStorageKey(key);
  const { client, bucket } = s3();
  return client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range }));
}

export async function putAttachmentObject(key: string, body: Uint8Array, mimeType: string): Promise<void> {
  assertStorageKey(key);
  const { client, bucket } = s3();
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: mimeType }));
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
  if (!key.startsWith("private/chat/") && !key.startsWith("public/avatars/")) {
    throw new Error("Prefixo de armazenamento não autorizado");
  }
}
