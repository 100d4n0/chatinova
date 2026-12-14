import type { CookieOptions, Request } from "express";
import { getSessionCookieOptions as getCookiePolicy } from "../auth/cookie-options";

export function getSessionCookieOptions(_req: Request): CookieOptions {
  return getCookiePolicy();
}
