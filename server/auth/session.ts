import { and, eq, gt, ne } from "drizzle-orm";
import type { Request, Response } from "express";
import { parse as parseCookie } from "cookie";
import { randomBytes } from "node:crypto";
import { sessions, users, type User } from "../../drizzle/schema";
import { getDb } from "../db";
import { generateSessionToken, sha256 } from "./password";

export type SessionUser = Omit<
  User,
  "email" | "passwordHash" | "recoveryCodeHash"
>;

export const SESSION_COOKIE = "nexo_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function sessionCookieOptions() {
  // Preview is public HTTPS inside a cross-site frame even when the upstream
  // request is plain HTTP, so the cookie must be SameSite=None; Secure.
  return {
    httpOnly: true,
    sameSite: "none" as const,
    secure: true,
    path: "/",
    maxAge: SESSION_TTL_MS,
  };
}

export async function createSession(userId: number): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const token = generateSessionToken();
  await db.insert(sessions).values({
    id: randomBytes(12).toString("hex"),
    userId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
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
        gt(sessions.expiresAt, new Date())
      )
    )
    .limit(1);
  return rows[0] ? rows[0].user : null;
}

export const SESSION_HEADER = "x-nexo-token";

/**
 * Resolves the session token from, in order: the explicit header used by the
 * SPA, an Authorization bearer token, a `t` query parameter (file downloads
 * opened directly in the browser) and finally the cookie. The header and query
 * fallbacks keep the app usable when the embedded Preview frame blocks
 * third-party cookies.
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

  const queryToken = typeof req.query?.t === "string" ? req.query.t.trim() : "";
  if (queryToken) return queryToken;

  const header = req.headers.cookie;
  if (!header) return undefined;
  try {
    return parseCookie(header)[SESSION_COOKIE];
  } catch {
    return undefined;
  }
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
