import { beforeEach, describe, expect, it, vi } from "vitest";

const { exportAccountDataMock, registerAttemptMock } = vi.hoisted(() => ({
  exportAccountDataMock: vi.fn(),
  registerAttemptMock: vi.fn(),
}));

vi.mock("../chat/data-export", () => ({
  exportAccountData: exportAccountDataMock,
}));
vi.mock("./rate-limit", () => ({
  registerAttempt: registerAttemptMock,
}));

import { authRouter } from "./router";

describe("auth.exportData", () => {
  beforeEach(() => {
    exportAccountDataMock.mockReset().mockResolvedValue({
      format: "chatinova-account-export",
    });
    registerAttemptMock.mockReset().mockResolvedValue({
      allowed: true,
      retryAfterSec: 0,
    });
  });

  it("requires an authenticated account", async () => {
    const caller = authRouter.createCaller({
      req: {} as never,
      res: {} as never,
      user: null,
    } as never);

    await expect(caller.exportData()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(exportAccountDataMock).not.toHaveBeenCalled();
  });

  it("exports only the signed-in user's data and marks the response no-store", async () => {
    const response = { setHeader: vi.fn() };
    const caller = authRouter.createCaller({
      req: {} as never,
      res: response as never,
      user: { id: 713, role: "user" },
    } as never);

    await expect(caller.exportData()).resolves.toEqual({
      format: "chatinova-account-export",
    });
    expect(exportAccountDataMock).toHaveBeenCalledOnce();
    expect(exportAccountDataMock).toHaveBeenCalledWith(713);
    expect(response.setHeader).toHaveBeenCalledWith(
      "Cache-Control",
      "private, no-store, max-age=0"
    );
    expect(response.setHeader).toHaveBeenCalledWith("Pragma", "no-cache");
  });

  it("blocks repeated exports when the account rate limit is exhausted", async () => {
    registerAttemptMock.mockResolvedValueOnce({
      allowed: false,
      retryAfterSec: 73,
    });
    const caller = authRouter.createCaller({
      req: {} as never,
      res: { setHeader: vi.fn() } as never,
      user: { id: 714, role: "user" },
    } as never);

    await expect(caller.exportData()).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Muitas exportações. Tente novamente em 73s.",
    });
    expect(exportAccountDataMock).not.toHaveBeenCalled();
  });
});
