import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Short-lived, per-user tokens for attachment downloads.
 *
 * The session token must never travel in a URL: it would land in browser
 * history, proxy logs and any link the user shares. Instead, every rendered
 * message carries a file token scoped to (messageId, userId) that expires in
 * minutes and cannot be used to call the API.
 *
 * Format: `<userId>.<expiresAt>.<hmac base64url>`
 */
export const FILE_TOKEN_TTL_MS = 10 * 60 * 1000;

let cachedSecret: string | null = null;

function secret(): string {
  if (cachedSecret) return cachedSecret;
  const configured = process.env.SESSION_SECRET?.trim() || process.env.FILE_TOKEN_SECRET?.trim();
  if (configured) {
    cachedSecret = configured;
    return cachedSecret;
  }
  // Ephemeral fallback keeps the app working before SESSION_SECRET is set;
  // previously issued file links stop working after a restart, sessions do not.
  cachedSecret = randomBytes(32).toString("hex");
  console.warn("[security] SESSION_SECRET não definido: usando segredo efêmero para tokens de arquivo.");
  return cachedSecret;
}

function signature(messageId: number, userId: number, expiresAt: number): string {
  return createHmac("sha256", secret())
    .update(`file:${messageId}:${userId}:${expiresAt}`)
    .digest("base64url");
}

export function signFileToken(messageId: number, userId: number, ttlMs = FILE_TOKEN_TTL_MS): string {
  const expiresAt = Date.now() + ttlMs;
  return `${userId}.${expiresAt}.${signature(messageId, userId, expiresAt)}`;
}

export function verifyFileToken(token: string | undefined, messageId: number): { userId: number } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const userId = Number(parts[0]);
  const expiresAt = Number(parts[1]);
  const provided = parts[2];
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() || !provided) return null;

  const expected = signature(messageId, userId, expiresAt);
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length) return null;
  if (!timingSafeEqual(providedBuffer, expectedBuffer)) return null;
  return { userId };
}
