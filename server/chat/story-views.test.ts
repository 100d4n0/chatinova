import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  findDirectContactIds: vi.fn(),
  isBlockedBetween: vi.fn(),
  listBlockedUserIds: vi.fn(),
  deletePrivateObject: vi.fn(),
  presignDownload: vi.fn(),
}));

vi.mock("../db", () => ({ getDb: mocks.getDb }));
vi.mock("./privacy", () => ({
  displayNameForViewer: vi.fn(),
  findDirectContactIds: mocks.findDirectContactIds,
}));
vi.mock("./safety", () => ({
  isBlockedBetween: mocks.isBlockedBetween,
  listBlockedUserIds: mocks.listBlockedUserIds,
}));
vi.mock("./storage", () => ({
  deletePrivateObject: mocks.deletePrivateObject,
  presignDownload: mocks.presignDownload,
}));

import { viewStory } from "./stories";

const future = new Date(Date.now() + 60 * 60 * 1000);

function fakeStoryDatabase(row: Record<string, unknown> | null) {
  const limit = vi.fn().mockResolvedValue(row ? [row] : []);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  const select = vi.fn().mockReturnValue({ from });
  const onDuplicateKeyUpdate = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn().mockReturnValue({ onDuplicateKeyUpdate });
  const insert = vi.fn().mockReturnValue({ values });
  mocks.getDb.mockResolvedValue({ select, insert });
  return { select, insert, values, onDuplicateKeyUpdate };
}

describe("Story views and block enforcement", () => {
  beforeEach(() => {
    mocks.getDb.mockReset();
    mocks.findDirectContactIds.mockReset().mockResolvedValue(new Set());
    mocks.isBlockedBetween.mockReset().mockResolvedValue(false);
  });

  it("does not count the author viewing their own Story", async () => {
    const db = fakeStoryDatabase({
      id: 1,
      userId: 5,
      expiresAt: future,
      deletedAt: null,
      attachmentKey: null,
    });

    await expect(viewStory(5, 1)).resolves.toEqual({ viewed: false });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("records a unique view for a direct contact", async () => {
    mocks.findDirectContactIds.mockResolvedValue(new Set([8]));
    const db = fakeStoryDatabase({
      id: 1,
      userId: 8,
      expiresAt: future,
      deletedAt: null,
      attachmentKey: null,
    });

    await expect(viewStory(5, 1)).resolves.toEqual({ viewed: true });
    expect(db.insert).toHaveBeenCalledOnce();
    expect(db.values).toHaveBeenCalledWith({ storyId: 1, viewerId: 5 });
    expect(db.onDuplicateKeyUpdate).toHaveBeenCalledOnce();
  });

  it("refuses a Story from a blocked account even when a direct conversation exists", async () => {
    mocks.findDirectContactIds.mockResolvedValue(new Set([8]));
    mocks.isBlockedBetween.mockResolvedValue(true);
    const db = fakeStoryDatabase({
      id: 1,
      userId: 8,
      expiresAt: future,
      deletedAt: null,
      attachmentKey: null,
    });

    await expect(viewStory(5, 1)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Sem acesso a este Story",
    });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("refuses a Story when there is no existing direct conversation", async () => {
    const db = fakeStoryDatabase({
      id: 1,
      userId: 8,
      expiresAt: future,
      deletedAt: null,
      attachmentKey: null,
    });

    await expect(viewStory(5, 1)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Sem acesso a este Story",
    });
    expect(db.insert).not.toHaveBeenCalled();
  });
});
