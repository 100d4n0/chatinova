import { beforeEach, describe, expect, it, vi } from "vitest";
import { users } from "../../drizzle/schema";

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb }));

import { listBlockedUserIds, submitAbuseReport } from "./safety";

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

  it("rejects self-reports before accessing the database", async () => {
    await expect(submitAbuseReport({ reporterId: 3, targetUserId: 3, storyId: 42, reason: "other" })).rejects.toThrow("Você não pode denunciar a si mesmo");
    expect(getDb).not.toHaveBeenCalled();
  });

  it("rejects a Story whose owner does not match the reported account", async () => {
    const query: any = {
      table: undefined,
      from(table: unknown) { this.table = table; return this; },
      where() { return this; },
      limit() { return Promise.resolve(this.table === users ? [{ id: 9 }] : []); },
    };
    getDb.mockResolvedValue({ select: vi.fn(() => query) });
    await expect(submitAbuseReport({ reporterId: 1, targetUserId: 9, storyId: 88, reason: "other" })).rejects.toThrow("Story não encontrado para denúncia");
  });
});
