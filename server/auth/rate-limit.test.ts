import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clearAttempts, registerAttempt } from "./rate-limit";

describe("authentication rate limiter", () => {
  it("allows eight attempts and blocks the ninth during the window", async () => {
    const key = `rate-limit-test:${randomUUID()}`;
    for (let attempt = 0; attempt < 8; attempt++) {
      await expect(registerAttempt(key)).resolves.toEqual({ allowed: true, retryAfterSec: 0 });
    }

    const blocked = await registerAttempt(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    await clearAttempts(key);
  });

  it("clears attempts after successful authentication", async () => {
    const key = `rate-limit-test:${randomUUID()}`;
    await registerAttempt(key);
    await registerAttempt(key);
    await clearAttempts(key);
    await expect(registerAttempt(key)).resolves.toEqual({ allowed: true, retryAfterSec: 0 });
    await clearAttempts(key);
  });
});
