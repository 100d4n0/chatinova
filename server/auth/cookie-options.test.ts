import { afterEach, describe, expect, it } from "vitest";
import { getSessionCookieOptions } from "./cookie-options";

const envNames = ["ALLOW_INSECURE_LOCAL_HTTP", "COOKIE_SAME_SITE", "COOKIE_INSECURE"] as const;
const saved = Object.fromEntries(envNames.map(name => [name, process.env[name]]));

afterEach(() => {
  for (const name of envNames) {
    const value = saved[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("getSessionCookieOptions", () => {
  it("keeps secure cross-site cookies by default", () => {
    delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
    delete process.env.COOKIE_SAME_SITE;
    expect(getSessionCookieOptions()).toMatchObject({ secure: true, sameSite: "none", httpOnly: true });
  });

  it("uses non-secure same-site cookies only for explicit local HTTP mode", () => {
    process.env.ALLOW_INSECURE_LOCAL_HTTP = "true";
    expect(getSessionCookieOptions()).toMatchObject({ secure: false, sameSite: "lax", httpOnly: true });
  });

  it("allows an explicit restrictive SameSite policy without disabling Secure", () => {
    delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
    process.env.COOKIE_SAME_SITE = "lax";
    expect(getSessionCookieOptions()).toMatchObject({ secure: true, sameSite: "lax", httpOnly: true });
  });

  it("does not let COOKIE_INSECURE disable Secure outside local HTTP mode", () => {
    delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
    process.env.COOKIE_INSECURE = "true";
    expect(getSessionCookieOptions().secure).toBe(true);
  });
});
