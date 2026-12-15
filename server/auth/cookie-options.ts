import type { CookieOptions } from "express";

export function getSessionCookieOptions(): CookieOptions {
  const insecureLocalHttp = process.env.ALLOW_INSECURE_LOCAL_HTTP === "true";
  const configuredSameSite = process.env.COOKIE_SAME_SITE?.trim().toLowerCase();
  const sameSite = insecureLocalHttp
    ? "lax"
    : configuredSameSite === "lax"
      ? "lax"
      : "none";
  const secure = !insecureLocalHttp;
  return { httpOnly: true, path: "/", sameSite, secure };
}
