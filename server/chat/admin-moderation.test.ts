import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb }));

import { adminRevokeUserSession, adminSetSuspension } from "./admin-moderation";

describe("admin account and session controls", () => {
  beforeEach(() => getDb.mockReset());

  it("does not suspend an administrator", async () => {
    const query = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ id: 5, role: "admin" }]),
    };
    const update = vi.fn();
    getDb.mockResolvedValue({ select: vi.fn(() => query), update });
    await expect(adminSetSuspension(1, 5, 24, "test")).rejects.toThrow("Contas administrativas não podem ser suspensas");
    expect(update).not.toHaveBeenCalled();
  });

  it("cannot revoke an unknown or other account's session by identifier", async () => {
    const query = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    getDb.mockResolvedValue({ select: vi.fn(() => query), delete: vi.fn(), insert: vi.fn() });
    await expect(adminRevokeUserSession(1, 8, "0123456789abcdef01234567")).rejects.toThrow("Sessão não encontrada ou já revogada");
  });
});
