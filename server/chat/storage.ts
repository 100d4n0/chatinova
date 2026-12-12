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

function manusStorageConfig(): { apiUrl: string; apiKey: string } | null {
  const apiUrl = process.env.MANUS_API_URL?.trim().replace(/\/+$/, "");
  const apiKey = process.env.MANUS_API_KEY?.trim();
  return apiUrl && apiKey ? { apiUrl, apiKey } : null;
}

async function manusPresign(
  operation: "put" | "get",
  key: string,
  expires?: number
): Promise<string> {
  const config = manusStorageConfig();
  if (!config) throw new Error("Storage gerenciado do Webdev não configurado");

  const endpoint = new URL(`${config.apiUrl}/v1/storage/presign/${operation}`);
  endpoint.searchParams.set("path", key);
  if (operation === "get" && expires !== undefined) endpoint.searchParams.set("expires", String(expires));

  const response = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${config.apiKey}` },
  });
  const body = (await response.json().catch(() => null)) as { url?: unknown; error?: unknown } | null;
  if (!response.ok || typeof body?.url !== "string" || !body.url) {
    const detail = typeof body?.error === "string" ? body.error : `HTTP ${response.status}`;
    throw new Error(`Não foi possível gerar URL do storage gerenciado (${detail})`);
  }
  return body.url;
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
  if (manusStorageConfig()) return manusPresign("put", key);
  const { client, bucket } = s3();
  return getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mimeType }), {
    expiresIn: 300, signableHeaders: new Set(["content-type"]),
  });
}

export async function presignDownload(key: string, expires = 300): Promise<string> {
  assertStorageKey(key);
  if (manusStorageConfig()) return manusPresign("get", key, expires);
  const { client, bucket } = s3();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: expires });
}

export function publicAvatarUrl(key: string): string {
  if (!key.startsWith("public/avatars/")) throw new Error("Chave de avatar inválida");
  if (manusStorageConfig()) return `/manus-storage/${key}`;
  const domain = setting("APP_DOMAIN");
  return `https://${domain}/${setting("S3_BUCKET")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export function isAllowedAvatarUrl(url: string): boolean {
  if (url.startsWith("/manus-storage/public/")) return Boolean(manusStorageConfig());
  const domain = process.env.APP_DOMAIN?.trim();
  return Boolean(domain && url.startsWith(`https://${domain}/`));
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
