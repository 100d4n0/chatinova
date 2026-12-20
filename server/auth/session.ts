import { and, eq, gt, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import type { Request, Response } from "express";
import { parse as parseCookie } from "cookie";
import { randomBytes } from "node:crypto";
import { sessions, users, type User } from "../../drizzle/schema";
import { getDb } from "../db";
import { getSessionCookieOptions } from "./cookie-options";
import { generateSessionToken, sha256 } from "./password";

export type SessionUser = Omit<
  User,
  "email" | "passwordHash" | "recoveryCodeHash"
>;

export const SESSION_COOKIE = "nexo_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class AccountSuspendedError extends Error {
  constructor(public readonly suspendedUntil: Date) {
    super(`Esta conta está suspensa até ${suspendedUntil.toISOString()}.`);
    this.name = "AccountSuspendedError";
  }
}

function sessionCookieOptions() {
  return {
    ...getSessionCookieOptions(),
    maxAge: SESSION_TTL_MS,
  };
}

export async function createSession(userId: number): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const token = generateSessionToken();
  await db.transaction(async tx => {
    const [account] = await tx.select({ suspendedUntil: users.suspendedUntil, suspensionPermanent: users.suspensionPermanent })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for("update");
    if (!account) throw new Error("Conta não encontrada");
    if (account.suspensionPermanent || (account.suspendedUntil && account.suspendedUntil.getTime() > Date.now())) {
      throw new AccountSuspendedError(account.suspendedUntil ?? new Date("2099-01-01T00:00:00.000Z"));
    }
    await tx.insert(sessions).values({
      id: randomBytes(12).toString("hex"),
      userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });
  });
  return token;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(), maxAge: -1 });
}

export async function findUserBySessionToken(
  token: string
): Promise<SessionUser | null> {
  const db = await getDb();
  if (!db || !token) return null;
  const rows = await db
    .select({
      user: {
        id: users.id,
        openId: users.openId,
        username: users.username,
        name: users.name,
        phone: users.phone,
        phoneVerifiedAt: users.phoneVerifiedAt,
        avatarUrl: users.avatarUrl,
        bio: users.bio,
        hidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
        loginMethod: users.loginMethod,
        role: users.role,
        suspendedUntil: users.suspendedUntil,
        suspensionPermanent: users.suspensionPermanent,
        suspensionReason: users.suspensionReason,
        lastSeenAt: users.lastSeenAt,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
        lastSignedIn: users.lastSignedIn,
      },
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, sha256(token)),
        gt(sessions.expiresAt, new Date()),
        isNotNull(users.phone),
        isNotNull(users.phoneVerifiedAt),
        and(eq(users.suspensionPermanent, false), or(isNull(users.suspendedUntil), lte(users.suspendedUntil, new Date())))
      )
    )
    .limit(1);
  return rows[0] ? rows[0].user : null;
}

export const SESSION_HEADER = "x-nexo-token";

/**
 * Resolves the session token from, in order: the explicit header used by the
 * SPA, an Authorization bearer token and finally the cookie. Query strings are
 * deliberately ignored: attachment downloads use short-lived file tokens
 * (`server/auth/file-token.ts`), so the session never appears in a URL.
 */
export function getRequestToken(req: Request): string | undefined {
  const headerToken = req.headers[SESSION_HEADER];
  if (typeof headerToken === "string" && headerToken.trim())
    return headerToken.trim();

  const authorization = req.headers.authorization;
  if (authorization?.startsWith("Bearer ")) {
    const bearer = authorization.slice(7).trim();
    if (bearer) return bearer;
  }

  const header = req.headers.cookie;
  if (!header) return undefined;
  try {
    return parseCookie(header)[SESSION_COOKIE];
  } catch {
    return undefined;
  }
}

export async function findUserById(userId: number): Promise<SessionUser | null> {
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return rows[0] ?? null;
}

export async function getUserFromRequest(
  req: Request
): Promise<SessionUser | null> {
  const token = getRequestToken(req);
  if (!token) return null;
  return findUserBySessionToken(token);
}

export async function revokeSession(token: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

export async function revokeAllSessions(
  userId: number,
  keepToken?: string
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const keepHash = keepToken ? sha256(keepToken) : null;
  if (keepHash) {
    await db
      .delete(sessions)
      .where(
        and(eq(sessions.userId, userId), ne(sessions.tokenHash, keepHash))
      );
  } else {
    await db.delete(sessions).where(eq(sessions.userId, userId));
  }
}
