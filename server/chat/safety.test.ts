import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb }));

import { listBlockedUserIds } from "./safety";

describe("Story block list", () => {
  beforeEach(() => {
    getDb.mockReset();
  });

  it("combines blocks made by the viewer and blocks made against them", async () => {
    const where = vi.fn().mockResolvedValue([
      { userId: 1, blockedUserId: 8 },
      { userId: 9, blockedUserId: 1 },
      { userId: 1, blockedUserId: 8 },
    ]);
    const from = vi.fn().mockReturnValue({ where });
    getDb.mockResolvedValue({ select: vi.fn().mockReturnValue({ from }) });

    await expect(listBlockedUserIds(1)).resolves.toEqual(new Set([8, 9]));
  });
});
