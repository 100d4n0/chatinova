import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb }));

import { AccountSuspendedError, createSession } from "./session";

describe("session suspension enforcement", () => {
  beforeEach(() => getDb.mockReset());

  it("refuses to create a session for an account with a future suspension", async () => {
    const insert = vi.fn();
    const query = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      for: vi.fn().mockResolvedValue([{ suspendedUntil: new Date(Date.now() + 60_000) }]),
    };
    const tx = { select: vi.fn(() => query), insert };
    getDb.mockResolvedValue({ transaction: vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx)) });

    await expect(createSession(7)).rejects.toBeInstanceOf(AccountSuspendedError);
    expect(insert).not.toHaveBeenCalled();
  });
});
