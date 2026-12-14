import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const KEY_LENGTH = 64;
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// scrypt is intentionally CPU heavy; the async version runs it on the libuv
// thread pool instead of blocking the event loop that also serves polling.
const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, KEY_LENGTH);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [scheme, salt, expectedHex] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !expectedHex) return false;
  try {
    const candidate = await scryptAsync(password, salt, KEY_LENGTH);
    const expected = Buffer.from(expectedHex, "hex");
    if (candidate.length !== expected.length) return false;
    return timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Human-friendly recovery code: NX4K-9PQR-2M7T */
export function generateRecoveryCode(): string {
  const pick = () => {
    let out = "";
    for (let i = 0; i < 4; i++) {
      out += RECOVERY_ALPHABET[randomBytes(1)[0] % RECOVERY_ALPHABET.length];
    }
    return out;
  };
  return `${pick()}-${pick()}-${pick()}`;
}

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

export function hashRecoveryCode(code: string): string {
  return sha256(`nexo-recovery:${normalizeRecoveryCode(code)}`);
}

export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
  if (password.length > 128) return "A senha pode ter no máximo 128 caracteres.";
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Use pelo menos uma letra e um número na senha.";
  }
  return null;
}
