import { describe, expect, it } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { signFileToken, verifyFileToken } from "../auth/file-token";
import { clearAttempts, consume } from "../auth/rate-limit";
import { csrfGuard } from "../_core/security";
import { attachmentKindMatches, chatAttachmentKey, isChatAttachmentKeyFor } from "./storage";

describe("file tokens", () => {
  it("accepts a token issued for the same message and user", () => {
    const token = signFileToken(42, 7);
    expect(verifyFileToken(token, 42)).toEqual({ userId: 7 });
  });

  it("rejects tokens for another message, tampered or expired", () => {
    const token = signFileToken(42, 7);
    expect(verifyFileToken(token, 43)).toBeNull();
    expect(verifyFileToken(token.replace(/\.[^.]+$/, ".forged"), 42)).toBeNull();
    expect(verifyFileToken(signFileToken(42, 7, -1000), 42)).toBeNull();
    expect(verifyFileToken("", 42)).toBeNull();
    expect(verifyFileToken(undefined, 42)).toBeNull();
  });

  it("does not leak the user id as a usable token", () => {
    expect(verifyFileToken("7", 42)).toBeNull();
    expect(verifyFileToken("7.9999999999999.x", 42)).toBeNull();
  });
});

describe("attachment keys", () => {
  const key = chatAttachmentKey(15, "relatorio.pdf", "application/pdf");

  it("accepts the key generated for the same conversation", () => {
    expect(isChatAttachmentKeyFor(key, 15)).toBe(true);
  });

  it("rejects keys from other conversations or arbitrary paths", () => {
    expect(isChatAttachmentKeyFor(key, 16)).toBe(false);
    expect(isChatAttachmentKeyFor("private/chat/15/../../16/arquivo.png", 15)).toBe(false);
    expect(isChatAttachmentKeyFor("public/avatars/1-2-abcdef.png", 15)).toBe(false);
    expect(isChatAttachmentKeyFor(`private/chat/${15}/not-a-key.pdf`, 15)).toBe(false);
  });

  it("keeps kind and MIME type consistent", () => {
    expect(attachmentKindMatches("image", "image/png")).toBe(true);
    expect(attachmentKindMatches("image", "application/pdf")).toBe(false);
    expect(attachmentKindMatches("video", "video/mp4")).toBe(true);
    expect(attachmentKindMatches("audio", "audio/webm")).toBe(true);
    expect(attachmentKindMatches("file", "application/pdf")).toBe(true);
    expect(attachmentKindMatches("file", "image/png")).toBe(false);
    expect(attachmentKindMatches("text", null)).toBe(true);
    expect(attachmentKindMatches("text", "text/plain")).toBe(false);
  });
});

describe("rate limit", () => {
  it("blocks after the configured number of requests", async () => {
    const key = `test:${Math.random()}`;
    for (let i = 0; i < 3; i += 1) {
      expect((await consume(key, 3, 60_000)).allowed).toBe(true);
    }
    const blocked = await consume(key, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it("starts a fresh window after expiry", async () => {
    const key = `test:${Math.random()}`;
    expect((await consume(key, 1, -1)).allowed).toBe(true);
    expect((await consume(key, 1, 60_000)).allowed).toBe(true);
  });

  it("clears a key on demand", async () => {
    const key = `test:${Math.random()}`;
    expect((await consume(key, 1, 60_000)).allowed).toBe(true);
    expect((await consume(key, 1, 60_000)).allowed).toBe(false);
    await clearAttempts(key);
    expect((await consume(key, 1, 60_000)).allowed).toBe(true);
  });
});

describe("csrf guard", () => {
  function run(headers: Record<string, string>, method = "POST") {
    let status = 0;
    let nextCalled = false;
    const req = { method, headers: { host: "chat.example.com", ...headers } } as unknown as Request;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;
    const next: NextFunction = () => {
      nextCalled = true;
    };
    csrfGuard(req, res, next);
    return { status, nextCalled };
  }

  it("allows same-origin and non-browser requests", () => {
    expect(run({ origin: "https://chat.example.com" }).nextCalled).toBe(true);
    expect(run({}).nextCalled).toBe(true);
    expect(run({}, "GET").nextCalled).toBe(true);
  });

  it("blocks cross-site browser requests", () => {
    expect(run({ origin: "https://evil.example" }).status).toBe(403);
    expect(run({ "sec-fetch-site": "cross-site" }).status).toBe(403);
  });
});
