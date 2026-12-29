import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, isNotNull, lte, or, sql } from "drizzle-orm";
import { otpChallenges } from "../../drizzle/schema";
import { getDb } from "../db";
import { getSmsMessageTemplate, renderSmsMessage } from "../admin/settings";
import { sendSms } from "./sms-gateway";

export const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
export const OTP_RETRY_AFTER_SECONDS = 60;

export class OtpAlreadyActiveError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super(`Já existe um código válido. Aguarde ${retryAfterSeconds}s antes de solicitar outro.`);
    this.name = "OtpAlreadyActiveError";
  }
}

export function otpRetryAfterSeconds(expiresAt: Date, now = new Date()): number {
  return Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
}

function codeSecret(): string {
  const secret = process.env.OTP_CODE_SECRET?.trim();
  if (!secret || secret.length < 32)
    throw new Error(
      "OTP_CODE_SECRET ausente ou fraco; configure um segredo server-only com pelo menos 32 caracteres."
    );
  return secret;
}
export function otpDigest(
  phone: string,
  code: string,
  secret = codeSecret()
): string {
  return createHmac("sha256", secret).update(`${phone}:${code}`).digest("hex");
}
export function constantTimeDigestMatch(a: string, b: string): boolean {
  const aa = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

export function mysqlAffectedRows(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  if (!header || typeof header !== "object") return 0;
  const metadata = header as { affectedRows?: unknown; rowsAffected?: unknown };
  return Number(metadata.affectedRows ?? metadata.rowsAffected ?? 0);
}

export async function purgeExpiredOtps(): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const result = await db.delete(otpChallenges).where(
    or(
      lte(otpChallenges.expiresAt, new Date()),
      isNotNull(otpChallenges.consumedAt),
      eq(otpChallenges.status, "used"),
      eq(otpChallenges.status, "expired"),
    ),
  );
  return mysqlAffectedRows(result);
}

export async function issueOtp(
  phone: string
): Promise<{ sent: true; retryAfterSeconds: number }> {
  const db = await getDb();
  if (!db)
    throw new Error("Banco de dados indisponível para autenticação OTP.");
  await purgeExpiredOtps();
  const [active] = await db
    .select({
      expiresAt: otpChallenges.expiresAt,
      consumedAt: otpChallenges.consumedAt,
      status: otpChallenges.status,
      attempts: otpChallenges.attempts,
    })
    .from(otpChallenges)
    .where(eq(otpChallenges.phone, phone))
    .limit(1);
  if (
    active &&
    !active.consumedAt &&
    active.status === "pending" &&
    active.expiresAt > new Date()
  ) {
    throw new OtpAlreadyActiveError(otpRetryAfterSeconds(active.expiresAt));
  }
  // Validate configuration before persisting a challenge; never expose or log code.
  codeSecret();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const now = new Date();
  const digest = otpDigest(phone, code);
  await db
    .insert(otpChallenges)
    .values({
      phone,
      codeHash: digest,
      expiresAt: new Date(now.getTime() + OTP_TTL_MS),
      attempts: 0,
      consumedAt: null,
      status: "pending",
      createdAt: now,
    })
    .onDuplicateKeyUpdate({
      set: {
        codeHash: digest,
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        attempts: 0,
        consumedAt: null,
        status: "pending",
        createdAt: now,
      },
    });
  try {
    await sendSms(phone, renderSmsMessage(await getSmsMessageTemplate(), code));
  } catch (error) {
    await db
      .delete(otpChallenges)
      .where(
        and(eq(otpChallenges.phone, phone), eq(otpChallenges.codeHash, digest))
      );
    throw error;
  }
  return { sent: true, retryAfterSeconds: OTP_RETRY_AFTER_SECONDS };
}

export async function verifyOtp(phone: string, code: string): Promise<boolean> {
  const db = await getDb();
  if (!db)
    throw new Error("Banco de dados indisponível para autenticação OTP.");
  const candidate = otpDigest(phone, code);
  // One conditional write atomically consumes a correct, live challenge. A bad
  // code atomically increments the attempt counter and locks it at the limit.
  const consumed = await db
    .update(otpChallenges)
    .set({ consumedAt: new Date(), status: "used" })
    .where(
      sql`${otpChallenges.phone} = ${phone} AND ${otpChallenges.codeHash} = ${candidate} AND ${otpChallenges.expiresAt} > NOW() AND ${otpChallenges.consumedAt} IS NULL AND ${otpChallenges.attempts} < ${MAX_OTP_ATTEMPTS}`
    );
  if (mysqlAffectedRows(consumed) > 0) return true;
  await db
    .update(otpChallenges)
    .set({ attempts: sql`${otpChallenges.attempts} + 1` })
    .where(
      sql`${otpChallenges.phone} = ${phone} AND ${otpChallenges.expiresAt} > NOW() AND ${otpChallenges.consumedAt} IS NULL AND ${otpChallenges.attempts} < ${MAX_OTP_ATTEMPTS}`
    );
  return false;
}
