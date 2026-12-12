import { randomBytes } from "node:crypto";
import { ENV } from "../_core/env";

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

const ALLOWED_MIME_PREFIXES = ["image/", "video/", "audio/"];
const ALLOWED_MIME_EXACT = new Set([
  "application/pdf",
  "application/zip",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/plain",
  "text/csv",
]);

function apiBase(): string {
  if (!ENV.forgeApiUrl.trim()) throw new Error("Armazenamento não configurado");
  return ENV.forgeApiUrl.replace(/\/+$/, "");
}

export function isAllowedMime(mime: string): boolean {
  const value = mime.toLowerCase();
  if (ALLOWED_MIME_PREFIXES.some(prefix => value.startsWith(prefix))) return true;
  return ALLOWED_MIME_EXACT.has(value);
}

export function safeExtension(fileName: string, mime: string): string {
  const fromName = /\.([a-z0-9]{1,8})$/i.exec(fileName)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const map: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "audio/webm": "webm",
    "audio/mpeg": "mp3",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "application/pdf": "pdf",
  };
  return map[mime.toLowerCase()] ?? "bin";
}

async function presign(path: "put" | "get", key: string, expires?: number): Promise<string> {
  if (!ENV.forgeApiKey) throw new Error("Armazenamento não configurado");
  const url = new URL(`${apiBase()}/v1/storage/presign/${path}`);
  url.searchParams.set("path", key);
  if (expires) url.searchParams.set("expires", String(expires));
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${ENV.forgeApiKey}` },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Falha no armazenamento (${response.status}): ${body.slice(0, 160)}`);
  }
  const payload = (await response.json()) as { url?: string; error?: string };
  if (!payload.url) throw new Error(payload.error || "Falha no armazenamento");
  return payload.url;
}

export function chatAttachmentKey(conversationId: number, fileName: string, mime: string): string {
  const suffix = randomBytes(8).toString("hex");
  return `private/chat/${conversationId}/${Date.now()}-${suffix}.${safeExtension(fileName, mime)}`;
}

export function avatarKey(userId: number, fileName: string, mime: string): string {
  const suffix = randomBytes(6).toString("hex");
  return `public/avatars/${userId}-${Date.now()}-${suffix}.${safeExtension(fileName, mime)}`;
}

export function presignUpload(key: string): Promise<string> {
  return presign("put", key);
}

export function presignDownload(key: string, expires = 300): Promise<string> {
  return presign("get", key, expires);
}
