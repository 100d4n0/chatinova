import { afterEach, describe, expect, it } from "vitest";
import { getSessionCookieOptions } from "./cookie-options";

const saved = process.env.ALLOW_INSECURE_LOCAL_HTTP;

afterEach(() => {
  if (saved === undefined) delete process.env.ALLOW_INSECURE_LOCAL_HTTP;
  else process.env.ALLOW_INSECURE_LOCAL_HTTP = saved;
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
});
