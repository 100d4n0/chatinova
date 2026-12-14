import type { CookieOptions } from "express";

export function getSessionCookieOptions(): CookieOptions {
  const insecureLocalHttp = process.env.ALLOW_INSECURE_LOCAL_HTTP === "true";
  return {
    httpOnly: true,
    path: "/",
    sameSite: insecureLocalHttp ? "lax" : "none",
    secure: !insecureLocalHttp,
  };
}
