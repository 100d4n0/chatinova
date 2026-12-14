import { afterEach, describe, expect, it } from "vitest";
import { getSessionCookieOptions } from "./cookie-options";

const saved = process.env.ALLOW_INSECURE_LOCAL_HTTP;
const savedCookieInsecure = process.env.COOKIE_INSECURE;

afterEach(() => {
  if (saved === undefined) delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
  else process.env.ALLOW_INSECURE_LOCAL_HTTP = saved;
  if (savedCookieInsecure === undefined) delete process.env.COOKIE_INSECURE;
  else process.env.COOKIE_INSECURE = savedCookieInsecure;
});

describe("getSessionCookieOptions", () => {
  it("keeps secure cross-site cookies by default", () => {
    delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
    expect(getSessionCookieOptions()).toMatchObject({ secure: true, sameSite: "none", httpOnly: true });
  });

  it("uses non-secure same-site cookies only for explicit local HTTP mode", () => {
    process.env.ALLOW_INSECURE_LOCAL_HTTP = "true";
    expect(getSessionCookieOptions()).toMatchObject({ secure: false, sameSite: "lax", httpOnly: true });
  });

  it("does not let COOKIE_INSECURE disable Secure outside local HTTP mode", () => {
    delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
    process.env.COOKIE_INSECURE = "true";
    expect(getSessionCookieOptions().secure).toBe(true);
  });
});
